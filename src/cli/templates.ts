export interface ScaffoldOptions {
  project: string;
  replay: boolean;
  heatmaps: boolean;
}

export function routeTemplate(opts: ScaffoldOptions): string {
  return `import { createAnalyticsHandler } from 'lantern/server';

export const { POST } = createAnalyticsHandler({
  supabaseUrl: process.env.ANALYTICS_SUPABASE_URL!,
  supabaseServiceRoleKey: process.env.ANALYTICS_SUPABASE_SERVICE_ROLE_KEY!,
  project: ${JSON.stringify(opts.project)},
  replay: ${opts.replay},
  heatmaps: ${opts.heatmaps},
});
`;
}

/**
 * A client component that wraps its children with the analytics context so
 * `useAnalytics()` works anywhere in the tree, and mounts the page tracker.
 */
export function providerTemplate(opts: ScaffoldOptions): string {
  return `'use client';

import { AnalyticsProvider, AnalyticsPageTracker } from 'lantern';
import type { ReactNode } from 'react';

export function LanternAnalytics({ children }: { children: ReactNode }) {
  return (
    <AnalyticsProvider options={{ replay: ${opts.replay}, heatmaps: ${opts.heatmaps} }}>
      <AnalyticsPageTracker />
      {children}
    </AnalyticsProvider>
  );
}
`;
}

export function nextConfigTemplate(): string {
  return `/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['lantern'],
};

export default nextConfig;
`;
}

export function envExampleTemplate(): string {
  return `# lantern analytics — server-only credentials (never expose with NEXT_PUBLIC_)
ANALYTICS_SUPABASE_URL=https://<project>.supabase.co
ANALYTICS_SUPABASE_SERVICE_ROLE_KEY=

# Optional: a read-only key used by \`lantern dashboard\` when it is deployed
# somewhere public. Locally the dashboard can use the service-role key above.
# ANALYTICS_SUPABASE_ANON_KEY=
`;
}

/** The relative import path from a layout to the generated provider component. */
export function providerImportPath(componentsDirIsUnderSrc: boolean, layoutIsUnderSrc: boolean): string {
  // Both live either under src/ or at root, so a sibling-style relative import works.
  if (componentsDirIsUnderSrc === layoutIsUnderSrc) {
    return '@/components/lantern-analytics';
  }
  // Fallback that does not rely on the @ alias.
  return layoutIsUnderSrc ? '../components/lantern-analytics' : './components/lantern-analytics';
}
