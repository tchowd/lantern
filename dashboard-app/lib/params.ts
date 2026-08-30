import type { Filters } from './queries';

export const DAY_OPTIONS = [
  { value: 1, label: '24h' },
  { value: 7, label: '7d' },
  { value: 30, label: '30d' },
  { value: 90, label: '90d' },
] as const;

export const DEFAULT_DAYS = 7;

export type ParamValue = string | string[] | undefined;

export type DashboardSearch = {
  project?: ParamValue;
  days?: ParamValue;
  page?: ParamValue;
  referrer?: ParamValue;
  utm_source?: ParamValue;
  utm_medium?: ParamValue;
  utm_campaign?: ParamValue;
  user?: ParamValue;
  heat?: ParamValue;
};

export function firstParam(value: ParamValue): string | null {
  if (typeof value === 'string' && value.length > 0) return value;
  if (Array.isArray(value) && value[0]) return value[0];
  return null;
}

/** Vanilla server.ts: `Math.max(1, Math.min(365, Number(days) || 7))`. */
export function parseDays(value: ParamValue): number {
  const n = Number(firstParam(value));
  return Math.max(1, Math.min(365, n || DEFAULT_DAYS));
}

export function formatDaysLabel(days: number): string {
  if (days === 1) return '24 hours';
  return `${days} days`;
}

/** Same param map as src/dashboard/server.ts parseFilters. `user` is omitted
 *  entirely when readOnly — even a WHERE on user_id 500s under the anon grant. */
export function parseFilters(params: DashboardSearch, readOnly: boolean): Filters {
  const filters: Filters = {};
  const map: [keyof DashboardSearch, keyof Filters][] = [
    ['page', 'pagePath'],
    ['referrer', 'referrer'],
    ['utm_source', 'utmSource'],
    ['utm_medium', 'utmMedium'],
    ['utm_campaign', 'utmCampaign'],
  ];
  if (!readOnly) map.push(['user', 'userId']);
  for (const [param, key] of map) {
    const value = firstParam(params[param]);
    if (value) filters[key] = value;
  }
  return filters;
}

export function pickHeatPath(requested: ParamValue, paths: string[]): string | null {
  if (!paths.length) return null;
  const value = firstParam(requested);
  if (value && paths.includes(value)) return value;
  return paths[0];
}
