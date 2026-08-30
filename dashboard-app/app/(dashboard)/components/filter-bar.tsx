'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { loadFilterOptions } from '@/lib/filter-actions';
import { FILTER_PARAM_KEYS, hrefWithParams, withoutParams, withParam } from '@/lib/search';
import type { FilterOptions } from '@/lib/queries';

const EMPTY: FilterOptions = { pages: [], referrers: [], users: [], utmSource: [], utmMedium: [], utmCampaign: [] };

export function FilterBar({ readOnly, defaultProject }: { readOnly: boolean; defaultProject: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const project = searchParams.get('project') || defaultProject;
  const days = Number(searchParams.get('days') || '7');
  const [options, setOptions] = useState<FilterOptions>(EMPTY);
  const [userDraft, setUserDraft] = useState(searchParams.get('user') || '');

  useEffect(() => {
    setUserDraft(searchParams.get('user') || '');
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    loadFilterOptions(project, Number.isFinite(days) ? days : 7)
      .then((next) => {
        if (!cancelled) setOptions(next);
      })
      .catch(() => {
        if (!cancelled) setOptions(EMPTY);
      });
    return () => {
      cancelled = true;
    };
  }, [project, days]);

  function set(key: string, value: string) {
    router.push(hrefWithParams(pathname, withParam(searchParams, key, value)));
  }

  function clear() {
    router.push(hrefWithParams(pathname, withoutParams(searchParams, FILTER_PARAM_KEYS)));
  }

  const hasFilters = FILTER_PARAM_KEYS.some((key) => searchParams.get(key));

  return (
    <div className="filters">
      <select value={searchParams.get('page') || ''} onChange={(e) => set('page', e.target.value)} aria-label="Filter by page">
        <option value="">All pages</option>
        {options.pages.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>
      <select value={searchParams.get('referrer') || ''} onChange={(e) => set('referrer', e.target.value)} aria-label="Filter by referrer">
        <option value="">All referrers</option>
        {options.referrers.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      <select value={searchParams.get('utm_source') || ''} onChange={(e) => set('utm_source', e.target.value)} aria-label="Filter by utm_source">
        <option value="">utm_source: any</option>
        {options.utmSource.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
      <select value={searchParams.get('utm_medium') || ''} onChange={(e) => set('utm_medium', e.target.value)} aria-label="Filter by utm_medium">
        <option value="">utm_medium: any</option>
        {options.utmMedium.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
      <select value={searchParams.get('utm_campaign') || ''} onChange={(e) => set('utm_campaign', e.target.value)} aria-label="Filter by utm_campaign">
        <option value="">utm_campaign: any</option>
        {options.utmCampaign.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
      <input
        type="text"
        placeholder={readOnly ? 'userId (unavailable — read-only key)' : 'userId'}
        value={userDraft}
        disabled={readOnly}
        aria-label="Filter by user id"
        onChange={(e) => setUserDraft(e.target.value)}
        onBlur={() => set('user', userDraft.trim())}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
      />
      <span className="fsep" />
      <button type="button" onClick={clear} disabled={!hasFilters}>
        Clear filters
      </button>
    </div>
  );
}

export function FilterBarFallback() {
  return (
    <div className="filters">
      <select disabled>
        <option>All pages</option>
      </select>
      <select disabled>
        <option>All referrers</option>
      </select>
    </div>
  );
}
