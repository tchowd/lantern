import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { NavTabs, NavTabsFallback } from './components/nav-tabs';
import { HeaderControls, HeaderControlsFallback } from './components/header-controls';
import { FilterBar, FilterBarFallback } from './components/filter-bar';
import { isDemoMode, getDataSource } from '@/lib/data-source';
import { listProjects } from '@/lib/queries';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const authEnabled = Boolean(process.env.LANTERN_DASHBOARD_PASSWORD);
  const demo = isDemoMode();

  let projects: string[] = [];
  let readOnly = false;
  try {
    const source = getDataSource();
    readOnly = source.readOnly;
    projects = await listProjects(source.client);
  } catch {
    /* Pages render the missing-credentials error. Chrome stays empty. */
  }

  const defaultProject = projects[0] ?? '';

  return (
    <>
      <header>
        <div className="brand">
          lantern<span className="dot">.</span>
        </div>
        <Suspense fallback={<HeaderControlsFallback projects={projects} />}>
          <HeaderControls projects={projects} />
        </Suspense>
        <div className="spacer" />
        {demo && <span className="pill demo-pill">Demo — sample data</span>}
        {authEnabled && (
          <a href="/logout" className="pill">
            logout
          </a>
        )}
      </header>
      <Suspense fallback={<NavTabsFallback />}>
        <NavTabs />
      </Suspense>
      <Suspense fallback={<FilterBarFallback />}>
        <FilterBar readOnly={readOnly} defaultProject={defaultProject} />
      </Suspense>
      <main>{children}</main>
    </>
  );
}
