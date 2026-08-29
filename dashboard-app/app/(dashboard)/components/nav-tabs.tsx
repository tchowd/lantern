'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/overview', label: 'Overview' },
  { href: '/audience', label: 'Audience' },
  { href: '/sessions', label: 'Sessions' },
  { href: '/events', label: 'Events' },
  { href: '/heatmap', label: 'Heatmap' },
  { href: '/replay', label: 'Replay' },
];

export function NavTabs() {
  const pathname = usePathname();
  return (
    <nav>
      {TABS.map((tab) => (
        <Link key={tab.href} href={tab.href} className={pathname.startsWith(tab.href) ? 'active' : ''}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
