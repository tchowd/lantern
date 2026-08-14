import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { closePrompts, ask, confirm } from './prompt';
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

export async function runInit(args: CliArgs): Promise<number> {
  const root = findProjectRoot();
  const nonInteractive = Boolean(args.flags.yes || args.flags.y);
  const force = Boolean(args.flags.force);

  console.log(color(BOLD, '\nlantern init\n'));

  if (!isNextProject(root)) {
    console.log(
      warn(
        `No Next.js dependency found in ${join(root, 'package.json')}. ` +
          'lantern init targets the Next.js App Router. Continuing anyway.'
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
    replay = nonInteractive ? false : await confirm('Enable session replay (rrweb)?', false);
  }
  if (heatmaps === undefined) {
    heatmaps = nonInteractive ? false : await confirm('Enable click + scroll heatmaps?', false);
  }

  closePrompts();

  const opts: ScaffoldOptions = { project, replay, heatmaps };
  const pm = detectPackageManager(root);

  console.log('');
  console.log(info(`project      ${project}`));
  console.log(info(`replay       ${replay}`));
  console.log(info(`heatmaps     ${heatmaps}`));
  console.log(info(`app dir      ${resolvedAppDir}`));
  console.log(info(`pkg manager  ${pm}`));
  console.log('');

  // 1. Dependencies
  const deps = ['lantern', ...(replay ? ['rrweb'] : [])];
  const installCmd = installCommand(pm, deps);
  if (args.flags['skip-install']) {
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
