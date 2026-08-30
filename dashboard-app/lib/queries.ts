// Ported from lantern's src/dashboard/queries.ts (the vanilla dashboard's
// aggregation layer). The client param is typed loosely (not SupabaseClient)
// because it also needs to accept the fake in-memory client from
// fake-client.ts in --demo mode — both only need the minimal chainable shape
// actually used below.

interface QueryBuilder {
  select(cols: string): QueryBuilder;
  eq(col: string, val: unknown): QueryBuilder;
  gte(col: string, val: unknown): QueryBuilder;
  in(col: string, values: unknown[]): QueryBuilder;
  order(col: string, opts?: { ascending?: boolean }): QueryBuilder;
  limit(n: number): QueryBuilder;
  then<T>(onfulfilled: (value: { data: Record<string, unknown>[] | null; error: { message: string } | null }) => T): PromiseLike<T>;
}

export interface QueryClient {
  from(table: string): QueryBuilder;
}

function sinceIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function dayRange(days: number): string[] {
  const out: string[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export interface CountItem {
  key: string;
  count: number;
}

function topCounts(values: (string | null)[], limit: number): CountItem[] {
  const map = new Map<string, number>();
  for (const v of values) {
    const key = v ?? '(none)';
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export interface Filters {
  pagePath?: string;
  referrer?: string;
  userId?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
}

function applyFilters(query: QueryBuilder, f: Filters): QueryBuilder {
  const clauses: [keyof Filters, string][] = [
    ['pagePath', 'page_path'],
    ['referrer', 'referrer'],
    ['userId', 'user_id'],
    ['utmSource', 'utm_source'],
    ['utmMedium', 'utm_medium'],
    ['utmCampaign', 'utm_campaign'],
    ['utmContent', 'utm_content'],
    ['utmTerm', 'utm_term'],
  ];
  let out = query;
  for (const [key, column] of clauses) {
    const value = f[key];
    if (value) out = out.eq(column, value);
  }
  return out;
}

export interface FilterOptions {
  pages: string[];
  referrers: string[];
  users: string[];
  utmSource: string[];
  utmMedium: string[];
  utmCampaign: string[];
}

/** Distinct filterable values for a project. `readOnly` (anon key) skips
 *  user_id — that column has no anon SELECT grant, and requesting it would
 *  fail the whole query, not just that field. */
export async function filterOptions(
  client: QueryClient,
  project: string,
  days: number,
  readOnly = false
): Promise<FilterOptions> {
  const since = sinceIso(days);
  const columns = [
    'page_path',
    'referrer',
    ...(readOnly ? [] : ['user_id']),
    'utm_source',
    'utm_medium',
    'utm_campaign',
  ];
  const { data } = await client
    .from('analytics_visits')
    .select(columns.join(','))
    .eq('project', project)
    .gte('started_at', since)
    .limit(20_000);
  const rows = data ?? [];
  const distinct = (key: string, cap = 200): string[] => {
    const set = new Set<string>();
    for (const row of rows) {
      const value = asString(row[key]);
      if (value) set.add(value);
    }
    return [...set].sort().slice(0, cap);
  };
  return {
    pages: distinct('page_path'),
    referrers: distinct('referrer'),
    users: readOnly ? [] : distinct('user_id'),
    utmSource: distinct('utm_source'),
    utmMedium: distinct('utm_medium'),
    utmCampaign: distinct('utm_campaign'),
  };
}

export async function listProjects(client: QueryClient): Promise<string[]> {
  const projects = new Set<string>();
  for (const table of ['analytics_visits', 'analytics_custom_events']) {
    const { data } = await client.from(table).select('project').limit(10_000);
    for (const row of data ?? []) {
      const p = asString(row.project);
      if (p) projects.add(p);
    }
  }
  return [...projects].sort();
}

export interface OverviewResult {
  pageviews: number;
  uniqueSessions: number;
  avgDurationSeconds: number;
  topPages: { key: string; count: number; visitors: number; avgDuration: number }[];
  topReferrers: CountItem[];
  timeseries: { day: string; views: number; visitors: number }[];
}

export async function overview(
  client: QueryClient,
  project: string,
  days: number,
  filters: Filters = {}
): Promise<OverviewResult> {
  const since = sinceIso(days);
  const base = client
    .from('analytics_visits')
    .select('page_path,referrer,duration_seconds,started_at,session_id')
    .eq('project', project)
    .gte('started_at', since);
  const { data, error } = await applyFilters(base, filters)
    .order('started_at', { ascending: false })
    .limit(20_000);

  if (error) throw new Error(error.message);
  const rows = data ?? [];

  const sessionIds = new Set<string>();
  const durations: number[] = [];
  const byDay = new Map<string, { views: number; sessions: Set<string> }>();
  const byPage = new Map<string, { views: number; sessions: Set<string>; durations: number[] }>();

  for (const row of rows) {
    const sid = asString(row.session_id);
    if (sid) sessionIds.add(sid);
    const dur = asNumber(row.duration_seconds);
    if (dur !== null && dur > 0) durations.push(dur);

    const started = asString(row.started_at);
    if (started) {
      const day = started.slice(0, 10);
      const entry = byDay.get(day) ?? { views: 0, sessions: new Set<string>() };
      entry.views++;
      if (sid) entry.sessions.add(sid);
      byDay.set(day, entry);
    }

    const path = asString(row.page_path) ?? '(none)';
    const page = byPage.get(path) ?? { views: 0, sessions: new Set<string>(), durations: [] };
    page.views++;
    if (sid) page.sessions.add(sid);
    if (dur !== null && dur > 0) page.durations.push(dur);
    byPage.set(path, page);
  }

  const avgDuration =
    durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;

  const timeseries = dayRange(days).map((day) => {
    const entry = byDay.get(day);
    return { day, views: entry?.views ?? 0, visitors: entry ? entry.sessions.size : 0 };
  });

  const topPages = [...byPage.entries()]
    .map(([key, d]) => ({
      key,
      count: d.views,
      visitors: d.sessions.size,
      avgDuration: d.durations.length > 0 ? Math.round(d.durations.reduce((a, b) => a + b, 0) / d.durations.length) : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  return {
    pageviews: rows.length,
    uniqueSessions: sessionIds.size,
    avgDurationSeconds: avgDuration,
    topPages,
    topReferrers: topCounts(rows.map((r) => asString(r.referrer)), 15),
    timeseries,
  };
}

async function sessionIdsForProject(
  client: QueryClient,
  project: string,
  limit: number,
  filters: Filters = {}
): Promise<string[]> {
  const base = client.from('analytics_visits').select('session_id,started_at').eq('project', project);
  const { data } = await applyFilters(base, filters)
    .order('started_at', { ascending: false })
    .limit(limit * 5);
  const ids = new Set<string>();
  for (const row of data ?? []) {
    const sid = asString(row.session_id);
    if (sid) ids.add(sid);
    if (ids.size >= limit) break;
  }
  return [...ids];
}

export async function sessions(
  client: QueryClient,
  project: string,
  limit: number,
  filters: Filters = {}
): Promise<Record<string, unknown>[]> {
  const ids = await sessionIdsForProject(client, project, limit, filters);
  if (ids.length === 0) return [];
  const { data, error } = await client
    .from('analytics_sessions')
    .select(
      'session_id,device_type,browser,os,country,region,city,referrer,screen_width,screen_height,page_views,total_duration,session_start,session_end'
    )
    .in('session_id', ids)
    .order('session_start', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export interface EventsResult {
  total: number;
  byName: CountItem[];
  byPage: CountItem[];
  timeseries: { day: string; count: number }[];
  recent: Record<string, unknown>[];
}

export async function events(
  client: QueryClient,
  project: string,
  days: number,
  filters: Filters = {}
): Promise<EventsResult> {
  const since = sinceIso(days);
  const base = client
    .from('analytics_custom_events')
    .select('event_name,event_props,page_path,session_id,created_at')
    .eq('project', project)
    .gte('created_at', since);
  const { data, error } = await applyFilters(base, filters)
    .order('created_at', { ascending: false })
    .limit(10_000);
  if (error) throw new Error(error.message);
  const rows = data ?? [];

  const byDay = new Map<string, number>();
  for (const row of rows) {
    const created = asString(row.created_at);
    if (created) {
      const day = created.slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
  }
  const timeseries = dayRange(days).map((day) => ({ day, count: byDay.get(day) ?? 0 }));

  return {
    total: rows.length,
    byName: topCounts(rows.map((r) => asString(r.event_name)), 50),
    byPage: topCounts(rows.map((r) => asString(r.page_path)), 25),
    timeseries,
    recent: rows.slice(0, 100),
  };
}

export async function heatmapPaths(client: QueryClient, project: string): Promise<string[]> {
  const { data } = await client.from('analytics_heatmap_events').select('page_path').eq('project', project).limit(10_000);
  const paths = new Set<string>();
  for (const row of data ?? []) {
    const p = asString(row.page_path);
    if (p) paths.add(p);
  }
  return [...paths].sort();
}

export interface HeatClick {
  xPct: number;
  yPct: number;
  selector: string | null;
}

export interface HeatmapResult {
  clicks: HeatClick[];
  clickCount: number;
  topSelectors: CountItem[];
  avgScrollDepthPct: number;
  scrollSamples: number;
}

export async function heatmap(client: QueryClient, project: string, path: string): Promise<HeatmapResult> {
  const { data, error } = await client
    .from('analytics_heatmap_events')
    .select('event_type,x_pct,y_pct,viewport_width,viewport_height,scroll_depth_pct,selector')
    .eq('project', project)
    .eq('page_path', path)
    .limit(20_000);
  if (error) throw new Error(error.message);
  const rows = data ?? [];

  const clicks: HeatClick[] = [];
  for (const r of rows) {
    if (r.event_type !== 'click') continue;
    const xPct = asNumber(r.x_pct);
    const yPct = asNumber(r.y_pct);
    if (xPct === null || yPct === null) continue;
    clicks.push({ xPct, yPct, selector: asString(r.selector) });
  }

  const scrollDepths = rows
    .filter((r) => r.event_type === 'scroll')
    .map((r) => asNumber(r.scroll_depth_pct))
    .filter((v): v is number => v !== null);

  const avgScroll =
    scrollDepths.length > 0 ? Math.round(scrollDepths.reduce((a, b) => a + b, 0) / scrollDepths.length) : 0;

  return {
    clicks,
    clickCount: clicks.length,
    topSelectors: topCounts(clicks.map((c) => c.selector), 15),
    avgScrollDepthPct: avgScroll,
    scrollSamples: scrollDepths.length,
  };
}

function screenBucket(width: number | null): string | null {
  if (width === null) return null;
  if (width < 640) return '< 640 (small)';
  if (width < 1024) return '640–1023 (tablet)';
  if (width < 1440) return '1024–1439 (laptop)';
  return '≥ 1440 (large)';
}

export interface DemographicsResult {
  countries: CountItem[];
  regions: CountItem[];
  cities: CountItem[];
  devices: CountItem[];
  browsers: CountItem[];
  os: CountItem[];
  screens: CountItem[];
  sampledSessions: number;
}

export async function demographics(
  client: QueryClient,
  project: string,
  days: number,
  filters: Filters = {}
): Promise<DemographicsResult> {
  const since = sinceIso(days);

  const base = client
    .from('analytics_visits')
    .select('country,region,city')
    .eq('project', project)
    .gte('started_at', since);
  const { data: visitData, error: visitError } = await applyFilters(base, filters).limit(20_000);
  if (visitError) throw new Error(visitError.message);
  const visits = visitData ?? [];

  const ids = await sessionIdsForProject(client, project, 500, filters);
  let devices: CountItem[] = [];
  let browsers: CountItem[] = [];
  let operatingSystems: CountItem[] = [];
  let screens: CountItem[] = [];
  if (ids.length > 0) {
    const { data: sessData, error: sessError } = await client
      .from('analytics_sessions')
      .select('device_type,browser,os,screen_width')
      .in('session_id', ids)
      .limit(1000);
    if (sessError) throw new Error(sessError.message);
    const sess = sessData ?? [];
    devices = topCounts(sess.map((r) => asString(r.device_type)), 10);
    browsers = topCounts(sess.map((r) => asString(r.browser)), 10);
    operatingSystems = topCounts(sess.map((r) => asString(r.os)), 10);
    screens = topCounts(sess.map((r) => screenBucket(asNumber(r.screen_width))), 10);
  }

  return {
    countries: topCounts(visits.map((r) => asString(r.country)), 15),
    regions: topCounts(visits.map((r) => asString(r.region)), 15),
    cities: topCounts(visits.map((r) => asString(r.city)), 15),
    devices,
    browsers,
    os: operatingSystems,
    screens,
    sampledSessions: ids.length,
  };
}
