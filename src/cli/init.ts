import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { closePrompts, ask, canPrompt, confirm, select } from './prompt';
import {
  envExampleTemplate,
  nextConfigTemplate,
  providerImportPath,
  providerTemplate,
  routeTemplate,
  type ScaffoldOptions,
} from './templates';
import {
  BOLD,
  color,
  detectAppDir,
  detectPackageManager,
  findNextConfig,
  findProjectRoot,
  info,
  installCommand,
  isNextProject,
  ok,
  readIfExists,
  warn,
} from './util';
import type { CliArgs } from './args';

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function boolFlag(args: CliArgs, name: string): boolean | undefined {
  const raw = args.flags[name];
  if (raw === undefined) return undefined;
  if (typeof raw === 'boolean') return raw;
  return raw !== 'false' && raw !== '0' && raw !== 'no';
}

function writeFileSafe(path: string, contents: string, force: boolean): 'created' | 'skipped' {
  if (existsSync(path) && !force) return 'skipped';
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents, 'utf8');
  return 'created';
}

/** Best-effort patch of a root layout to wrap children with the provider. */
export function patchLayout(
  layoutPath: string,
  importPath: string
): { patched: boolean; reason?: string } {
  const source = readIfExists(layoutPath);
  if (source === null) return { patched: false, reason: 'layout not found' };
  if (source.includes('LanternAnalytics')) return { patched: true };

  // Only match `{children}` in JSX child position (preceded by a tag close
  // `>`), so we never touch the `{ children }` destructuring parameter.
  const jsxChildren = /(>\s*)\{\s*children\s*\}/;
  if (!jsxChildren.test(source)) {
    return { patched: false, reason: 'could not find {children} in JSX' };
  }

  const importLine = `import { LanternAnalytics } from '${importPath}';\n`;
  let next = source;

  const lastImport = next.lastIndexOf('\nimport ');
  if (next.startsWith('import ') || lastImport !== -1) {
    const insertAt = next.indexOf('\n', Math.max(0, lastImport === -1 ? 0 : lastImport + 1));
    const idx = insertAt === -1 ? 0 : insertAt + 1;
    next = next.slice(0, idx) + importLine + next.slice(idx);
  } else {
    next = importLine + next;
  }

  next = next.replace(
    jsxChildren,
    (_full, prefix: string) => `${prefix}<LanternAnalytics>{children}</LanternAnalytics>`
  );

  try {
    writeFileSync(layoutPath, next, 'utf8');
    return { patched: true };
  } catch (err) {
    return { patched: false, reason: String(err) };
  }
}

/** Add transpilePackages: ['lantern'] to an existing config, best-effort. */
export function patchNextConfig(configPath: string): { patched: boolean; reason?: string } {
  const source = readIfExists(configPath);
  if (source === null) return { patched: false, reason: 'config not found' };
  if (/transpilePackages/.test(source)) {
    if (/transpilePackages\s*:\s*\[[^\]]*['"]lantern['"]/.test(source)) {
      return { patched: true };
    }
    return { patched: false, reason: 'transpilePackages already set without lantern' };
  }

  const objMatch = source.match(/(nextConfig\s*(?::[^=]*)?=\s*\{)/);
  if (!objMatch || objMatch.index === undefined) {
    return { patched: false, reason: 'could not locate nextConfig object' };
  }
  const insertAt = objMatch.index + objMatch[0].length;
  const next =
    source.slice(0, insertAt) +
    `\n  transpilePackages: ['lantern'],` +
    source.slice(insertAt);
  try {
    writeFileSync(configPath, next, 'utf8');
    return { patched: true };
  } catch (err) {
    return { patched: false, reason: String(err) };
  }
}

export interface CollectedInitOptions extends ScaffoldOptions {
  /** App-router dir the files will be written under ('app' or 'src/app'). */
  resolvedAppDir: string;
  /** True when the app dir lives under `src/`. */
  underSrc: boolean;
}

/**
 * Resolve the project slug and replay/heatmap flags from CLI flags or prompts,
 * and figure out where the app router lives. Shared by `runInit` and the setup
 * wizard so both honor `--project` / `--replay` / `--yes` identically.
 */
export async function collectInitOptions(
  args: CliArgs,
  root: string
): Promise<CollectedInitOptions> {
  const nonInteractive = Boolean(args.flags.yes || args.flags.y);

  if (!isNextProject(root)) {
    console.log(
      warn(
        `No Next.js dependency found in ${join(root, 'package.json')}. ` +
          'lantern targets the Next.js App Router. Continuing anyway.'
      )
    );
  }

  const appDir = detectAppDir(root);
  if (!appDir) {
    console.log(
      warn('Could not find an `app/` or `src/app/` directory. Files will be written to `app/`.')
    );
  }
  const resolvedAppDir = appDir ?? 'app';
  const underSrc = resolvedAppDir.startsWith('src');

  // Resolve options from flags or prompts.
  let project = typeof args.flags.project === 'string' ? args.flags.project : '';
  if (!project) {
    if (nonInteractive) {
      const pkg = readIfExists(join(root, 'package.json'));
      let guessed = 'my-site';
      if (pkg) {
        try {
          guessed = (JSON.parse(pkg) as { name?: string }).name || guessed;
        } catch {
          /* ignore */
        }
      }
      project = slugify(guessed);
    } else {
      project = slugify(await ask('Project slug (tags every row; must be unique per site)', 'my-site'));
    }
  } else {
    project = slugify(project);
  }

  let replay = boolFlag(args, 'replay');
  let heatmaps = boolFlag(args, 'heatmaps');
  if (replay === undefined) {
    if (nonInteractive) {
      replay = false;
    } else if (canPrompt()) {
      replay = await select('Session replay (rrweb)', [
        { value: false, label: 'Off', hint: 'pageviews and events only' },
        { value: true, label: 'On', hint: 'records the DOM; installs rrweb' },
      ]);
    } else {
      replay = await confirm('Enable session replay (rrweb)?', false);
    }
  }
  if (heatmaps === undefined) {
    if (nonInteractive) {
      heatmaps = false;
    } else if (canPrompt()) {
      heatmaps = await select('Click + scroll heatmaps', [
        { value: false, label: 'Off', hint: 'no click or scroll capture' },
        { value: true, label: 'On', hint: 'overlay + scroll-depth events' },
      ]);
    } else {
      heatmaps = await confirm('Enable click + scroll heatmaps?', false);
    }
  }

  return { project, replay, heatmaps, resolvedAppDir, underSrc };
}

export interface ScaffoldResult {
  layoutPatched: boolean;
  /** The import path to use if the caller has to patch the layout by hand. */
  importPath: string;
}

/**
 * Write the route, provider, layout patch, next.config, and .env.example.
 * Logs each step. Pure side-effects on the filesystem — no prompts — so the
 * wizard can call it right after `collectInitOptions`.
 */
export function scaffold(
  root: string,
  opts: ScaffoldOptions,
  resolvedAppDir: string,
  flags: { force?: boolean; skipInstall?: boolean } = {}
): ScaffoldResult {
  const force = Boolean(flags.force);
  const underSrc = resolvedAppDir.startsWith('src');
  const pm = detectPackageManager(root);

  console.log('');
  console.log(info(`project      ${opts.project}`));
  console.log(info(`replay       ${opts.replay}`));
  console.log(info(`heatmaps     ${opts.heatmaps}`));
  console.log(info(`app dir      ${resolvedAppDir}`));
  console.log(info(`pkg manager  ${pm}`));
  console.log('');

  // 1. Dependencies
  const deps = ['lantern', ...(opts.replay ? ['rrweb'] : [])];
  const installCmd = installCommand(pm, deps);
  if (flags.skipInstall) {
    console.log(info(`Skipping install. Run: ${installCmd}`));
  } else {
    try {
      console.log(info(`Installing: ${installCmd}`));
      execSync(installCmd, { cwd: root, stdio: 'inherit' });
      console.log(ok('dependencies installed'));
    } catch {
      console.log(warn(`Install failed. Run it yourself: ${installCmd}`));
    }
  }

  // 2. API route
  const routePath = join(root, resolvedAppDir, 'api', 'analytics', 'route.ts');
  const routeResult = writeFileSafe(routePath, routeTemplate(opts), force);
  console.log(
    routeResult === 'created'
      ? ok(`wrote ${routePath}`)
      : warn(`exists, left as-is: ${routePath} (use --force to overwrite)`)
  );

  // 3. Provider component
  const componentsDir = underSrc ? join('src', 'components') : 'components';
  const providerPath = join(root, componentsDir, 'lantern-analytics.tsx');
  const providerResult = writeFileSafe(providerPath, providerTemplate(opts), force);
  console.log(
    providerResult === 'created'
      ? ok(`wrote ${providerPath}`)
      : warn(`exists, left as-is: ${providerPath} (use --force to overwrite)`)
  );

  // 4. Patch the root layout
  const importPath = providerImportPath(underSrc, underSrc);
  const layoutCandidates = [
    join(root, resolvedAppDir, 'layout.tsx'),
    join(root, resolvedAppDir, 'layout.jsx'),
  ];
  const layoutPath = layoutCandidates.find((p) => existsSync(p));
  let layoutPatched = false;
  if (layoutPath) {
    const res = patchLayout(layoutPath, importPath);
    layoutPatched = res.patched;
    console.log(
      res.patched
        ? ok(`wrapped children in ${layoutPath}`)
        : warn(`could not patch ${layoutPath} (${res.reason})`)
    );
  } else {
    console.log(warn('No root layout found to patch.'));
  }

  // 5. next.config transpilePackages
  const existingConfig = findNextConfig(root);
  if (existingConfig) {
    const res = patchNextConfig(existingConfig);
    console.log(
      res.patched
        ? ok(`transpilePackages set in ${existingConfig}`)
        : warn(`could not patch ${existingConfig} (${res.reason})`)
    );
    if (!res.patched) {
      console.log(info("Add manually:  transpilePackages: ['lantern']"));
    }
  } else {
    const cfgPath = join(root, 'next.config.mjs');
    writeFileSafe(cfgPath, nextConfigTemplate(), force);
    console.log(ok(`wrote ${cfgPath}`));
  }

  // 6. .env.example
  const envExamplePath = join(root, '.env.example');
  const envResult = writeFileSafe(envExamplePath, envExampleTemplate(), force);
  console.log(
    envResult === 'created'
      ? ok(`wrote ${envExamplePath}`)
      : warn(`exists, left as-is: ${envExamplePath}`)
  );

  return { layoutPatched, importPath };
}

export async function runInit(args: CliArgs): Promise<number> {
  const root = findProjectRoot();

  console.log(color(BOLD, '\nlantern init\n'));

  const collected = await collectInitOptions(args, root);
  closePrompts();

  const opts: ScaffoldOptions = {
    project: collected.project,
    replay: collected.replay,
    heatmaps: collected.heatmaps,
  };
  const { layoutPatched, importPath } = scaffold(root, opts, collected.resolvedAppDir, {
    force: Boolean(args.flags.force),
    skipInstall: Boolean(args.flags['skip-install']),
  });

  // Closing guidance
  console.log(color(BOLD, '\nNext steps\n'));
  console.log(`  1. Add your Supabase credentials to .env.local:`);
  console.log(color('\u001b[2m', '       ANALYTICS_SUPABASE_URL=...'));
  console.log(color('\u001b[2m', '       ANALYTICS_SUPABASE_SERVICE_ROLE_KEY=...'));
  console.log(`  2. Create the tables:            npx lantern migrate`);
  console.log(`  3. Verify the wiring:            npx lantern doctor`);
  console.log(`  4. Explore your data locally:    npx lantern dashboard`);
  if (!layoutPatched) {
    console.log(color(BOLD, '\nManual layout step\n'));
    console.log('  Wrap your app in the provider so useAnalytics() works everywhere:');
    console.log(color('\u001b[2m', `       import { LanternAnalytics } from '${importPath}';`));
    console.log(color('\u001b[2m', '       // inside <body>:'));
    console.log(color('\u001b[2m', '       <LanternAnalytics>{children}</LanternAnalytics>'));
  }
  console.log('');

  return 0;
}
