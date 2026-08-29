import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

export const RESET = '\u001b[0m';
export const BOLD = '\u001b[1m';
export const DIM = '\u001b[2m';
export const RED = '\u001b[31m';
export const GREEN = '\u001b[32m';
export const YELLOW = '\u001b[33m';
export const CYAN = '\u001b[36m';
/** Dashboard accent — the flame. */
export const AMBER = '\u001b[38;2;245;166;35m';
export const FLAME = '\u001b[38;2;255;210;96m';

export function color(code: string, text: string): string {
  if (process.env.NO_COLOR) return text;
  return `${code}${text}${RESET}`;
}

export function ok(text: string): string {
  return `${color(GREEN, 'PASS')} ${text}`;
}

export function fail(text: string): string {
  return `${color(RED, 'FAIL')} ${text}`;
}

export function warn(text: string): string {
  return `${color(YELLOW, 'WARN')} ${text}`;
}

export function info(text: string): string {
  return `${color(CYAN, '›')} ${text}`;
}

/**
 * The root of the installed lantern package (where `sql/` and `dist/` live).
 * This file compiles to `dist/cli/util.js`, so the package root is two levels up.
 */
export function packageRoot(): string {
  return resolve(__dirname, '..', '..');
}

export function schemaPath(): string {
  return join(packageRoot(), 'sql', 'schema.sql');
}

/** The bundled Next.js dashboard template, scaffolded on first `lantern dashboard --next`. */
export function dashboardAppTemplatePath(): string {
  return join(packageRoot(), 'dashboard-app');
}

/** Walk up from `start` until a directory containing package.json is found. */
export function findProjectRoot(start: string = process.cwd()): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(start);
    dir = parent;
  }
}

/** Returns the app-router directory relative to root, or null if not found. */
export function detectAppDir(root: string): string | null {
  if (existsSync(join(root, 'app'))) return 'app';
  if (existsSync(join(root, 'src', 'app'))) return join('src', 'app');
  return null;
}

export function detectPackageManager(root: string): PackageManager {
  if (existsSync(join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(join(root, 'yarn.lock'))) return 'yarn';
  if (existsSync(join(root, 'bun.lockb')) || existsSync(join(root, 'bun.lock'))) return 'bun';
  return 'npm';
}

export function installCommand(pm: PackageManager, deps: string[]): string {
  const list = deps.join(' ');
  switch (pm) {
    case 'pnpm':
      return `pnpm add ${list}`;
    case 'yarn':
      return `yarn add ${list}`;
    case 'bun':
      return `bun add ${list}`;
    default:
      return `npm install ${list}`;
  }
}

/** Installs everything in an existing package.json (e.g. a freshly scaffolded
 *  app), as opposed to installCommand() which adds specific new packages. */
export function installAllCommand(pm: PackageManager): string {
  switch (pm) {
    case 'pnpm':
      return 'pnpm install';
    case 'yarn':
      return 'yarn install';
    case 'bun':
      return 'bun install';
    default:
      return 'npm install';
  }
}

/** Find the first existing next.config.* file, or null. */
export function findNextConfig(root: string): string | null {
  for (const name of ['next.config.ts', 'next.config.mjs', 'next.config.js', 'next.config.cjs']) {
    const p = join(root, name);
    if (existsSync(p)) return p;
  }
  return null;
}

export function readIfExists(path: string): string | null {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8') : null;
  } catch {
    return null;
  }
}

export function isNextProject(root: string): boolean {
  const pkg = readIfExists(join(root, 'package.json'));
  if (!pkg) return false;
  try {
    const parsed = JSON.parse(pkg) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return Boolean(parsed.dependencies?.next || parsed.devDependencies?.next);
  } catch {
    return false;
  }
}
