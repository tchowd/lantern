import type { ReactNode } from 'react';
import { NavTabs } from './components/nav-tabs';
import { isDemoMode } from '@/lib/data-source';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const authEnabled = Boolean(process.env.LANTERN_DASHBOARD_PASSWORD);
  const demo = isDemoMode();
  return (
    <>
      <header>
        <div className="brand">
          lantern<span className="dot">.</span>
        </div>
        <div className="spacer" />
        {demo && <span className="pill demo-pill">Demo — sample data</span>}
        {authEnabled && (
          <a href="/logout" className="pill">
            logout
          </a>
        )}
      </header>
      <NavTabs />
      <main>{children}</main>
    </>
  );
}
