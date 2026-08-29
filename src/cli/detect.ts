import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getSupabaseCreds, loadEnv } from './env';
import {
  detectAppDir,
  findNextConfig,
  isNextProject,
  readIfExists,
} from './util';

export interface SetupState {
  /** Next.js dependency present in package.json. */
  isNext: boolean;
  /** App-router dir relative to root ('app' or 'src/app'), or null. */
  appDir: string | null;
  /** Where an analytics route would live (null when no app dir was found). */
  routePath: string | null;
  /** True when the route exists and calls createAnalyticsHandler. */
  hasRoute: boolean;
  /** Path to the generated provider component, if present. */
  providerPath: string | null;
  /** True when the root layout mounts the provider. */
  layoutMounted: boolean;
  /** True when next.config lists 'lantern' in transpilePackages. */
  transpileOk: boolean;
  /** Supabase server credentials resolved from env / dotenv files. */
  hasUrl: boolean;
  hasServiceRole: boolean;
  hasReadKey: boolean;
  /**
   * True when both the server route and the client provider are in place.
   * This is the "already set up" signal the wizard branches on.
   */
  wired: boolean;
}

/**
 * True when `root` is the lantern package checkout itself (not a consuming
 * app). The wizard must never scaffold analytics into its own source tree.
 */
export function isLanternPackage(root: string): boolean {
  const pkg = readIfExists(join(root, 'package.json'));
  if (!pkg) return false;
  try {
    const name = (JSON.parse(pkg) as { name?: string }).name;
    if (name !== 'lantern') return false;
  } catch {
    return false;
  }
  return existsSync(join(root, 'src', 'cli', 'index.ts'));
}

/**
 * Inspect a consuming project and report what lantern pieces are already in
 * place. Mirrors the individual checks in `lantern doctor`, but returns a
 * plain object so the wizard can branch on it without running the full report.
 */
export function detectSetup(root: string): SetupState {
  const appDir = detectAppDir(root);
  const routePath = appDir ? join(root, appDir, 'api', 'analytics', 'route.ts') : null;
  const routeSource = routePath ? readIfExists(routePath) : null;
  const hasRoute = Boolean(routeSource && /createAnalyticsHandler/.test(routeSource));

  const providerCandidates = [
    join(root, 'components', 'lantern-analytics.tsx'),
    join(root, 'src', 'components', 'lantern-analytics.tsx'),
  ];
  const providerPath = providerCandidates.find((p) => existsSync(p)) ?? null;

  const layoutCandidates = appDir
    ? [join(root, appDir, 'layout.tsx'), join(root, appDir, 'layout.jsx')]
    : [];
  const layoutPath = layoutCandidates.find((p) => existsSync(p));
  const layoutSource = layoutPath ? readIfExists(layoutPath) : null;
  const layoutMounted = Boolean(layoutSource && /AnalyticsProvider|LanternAnalytics/.test(layoutSource));

  const configPath = findNextConfig(root);
  const configSource = configPath ? readIfExists(configPath) : null;
  const transpileOk = Boolean(
    configSource && /transpilePackages\s*:\s*\[[^\]]*['"]lantern['"]/.test(configSource)
  );

  const creds = getSupabaseCreds(loadEnv(root));

  return {
    isNext: isNextProject(root),
    appDir,
    routePath,
    hasRoute,
    providerPath,
    layoutMounted,
    transpileOk,
    hasUrl: Boolean(creds.url),
    hasServiceRole: Boolean(creds.serviceRoleKey),
    hasReadKey: Boolean(creds.readKey),
    wired: hasRoute && layoutMounted,
  };
}
