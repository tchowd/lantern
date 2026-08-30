'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { hrefWithParams } from '@/lib/search';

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
  const searchParams = useSearchParams();
  return (
    <nav>
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={hrefWithParams(tab.href, searchParams)}
          className={pathname.startsWith(tab.href) ? 'active' : ''}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export function NavTabsFallback() {
  return (
    <nav>
      {TABS.map((tab) => (
        <Link key={tab.href} href={tab.href}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
