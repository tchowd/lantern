// Realistic canned data for `--demo` mode — generated once per server
// process (module-level, computed lazily) so every query function sees the
// same coherent dataset instead of re-randomizing per request.

export const DEMO_PROJECT = 'demo';

const PAGES: { path: string; weight: number }[] = [
  { path: '/', weight: 35 },
  { path: '/pricing', weight: 18 },
  { path: '/docs', weight: 16 },
  { path: '/blog/self-hosted-analytics', weight: 12 },
  { path: '/blog/why-we-built-lantern', weight: 9 },
  { path: '/changelog', weight: 6 },
  { path: '/docs/getting-started', weight: 4 },
];

const REFERRERS: { value: string | null; weight: number }[] = [
  { value: null, weight: 38 },
  { value: 'https://google.com', weight: 24 },
  { value: 'https://twitter.com', weight: 14 },
  { value: 'https://news.ycombinator.com', weight: 10 },
  { value: 'https://github.com', weight: 9 },
  { value: 'https://reddit.com', weight: 5 },
];

const GEO: { country: string; region: string; city: string; weight: number }[] = [
  { country: 'US', region: 'CA', city: 'San Francisco', weight: 28 },
  { country: 'US', region: 'NY', city: 'New York', weight: 14 },
  { country: 'GB', region: 'England', city: 'London', weight: 12 },
  { country: 'DE', region: 'Berlin', city: 'Berlin', weight: 10 },
  { country: 'IN', region: 'KA', city: 'Bangalore', weight: 9 },
  { country: 'CA', region: 'ON', city: 'Toronto', weight: 7 },
  { country: 'FR', region: 'IDF', city: 'Paris', weight: 6 },
  { country: 'BR', region: 'SP', city: 'Sao Paulo', weight: 6 },
  { country: 'JP', region: '13', city: 'Tokyo', weight: 5 },
  { country: 'AU', region: 'NSW', city: 'Sydney', weight: 3 },
];

const DEVICES: { deviceType: string; browser: string; os: string; screenWidth: number; weight: number }[] = [
  { deviceType: 'desktop', browser: 'Chrome', os: 'macOS', screenWidth: 1728, weight: 26 },
  { deviceType: 'desktop', browser: 'Chrome', os: 'Windows', screenWidth: 1920, weight: 20 },
  { deviceType: 'desktop', browser: 'Safari', os: 'macOS', screenWidth: 1512, weight: 14 },
  { deviceType: 'desktop', browser: 'Firefox', os: 'Linux', screenWidth: 1920, weight: 6 },
  { deviceType: 'mobile', browser: 'Safari', os: 'iOS', screenWidth: 390, weight: 18 },
  { deviceType: 'mobile', browser: 'Chrome', os: 'Android', screenWidth: 412, weight: 11 },
  { deviceType: 'tablet', browser: 'Safari', os: 'iOS', screenWidth: 820, weight: 5 },
];

const EVENTS: { name: string; weight: number; props?: () => Record<string, unknown> }[] = [
  { name: 'signup.click', weight: 22 },
  { name: 'docs.search', weight: 20, props: () => ({ query: pick(['self hosting', 'replay', 'heatmap', 'supabase setup']) }) },
  { name: 'checkout.complete', weight: 8, props: () => ({ plan: pick(['pro', 'team']) }) },
  { name: 'newsletter.subscribe', weight: 14 },
  { name: 'github.star_click', weight: 18 },
  { name: 'pricing.plan_toggle', weight: 18, props: () => ({ interval: pick(['monthly', 'yearly']) }) },
];

const HOT_SELECTORS: { selector: string; weight: number }[] = [
  { selector: 'nav > a.pricing', weight: 30 },
  { selector: 'button#cta-get-started', weight: 26 },
  { selector: 'a.github-star', weight: 18 },
  { selector: 'nav > a.docs', weight: 16 },
  { selector: 'footer a.changelog', weight: 10 },
];

// mulberry32 — small, seeded, deterministic across restarts so the demo
// doesn't visibly reshuffle every time the dev server reloads.
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20260814);

function weightedPick<T extends { weight: number }>(items: T[]): T {
  const total = items.reduce((sum, i) => sum + i.weight, 0);
  let r = rand() * total;
  for (const item of items) {
    r -= item.weight;
    if (r <= 0) return item;
  }
  return items[items.length - 1];
}

function pick<T>(items: T[]): T {
  return items[Math.floor(rand() * items.length)];
}

function landingUtm(referrer: string | null): { source: string | null; medium: string | null; campaign: string | null } {
  if (referrer === 'https://google.com') return { source: 'google', medium: 'organic', campaign: null };
  if (referrer === 'https://twitter.com') return { source: 'twitter', medium: 'social', campaign: null };
  if (referrer === 'https://news.ycombinator.com') return { source: 'hn', medium: 'referral', campaign: null };
  if (!referrer && rand() > 0.7) {
    return { source: pick(['newsletter', 'launch']), medium: 'email', campaign: pick(['welcome', 'launch-week']) };
  }
  return { source: null, medium: null, campaign: null };
}

function pushHeatmap(
  heatmap: Record<string, unknown>[],
  visitedPaths: string[],
  pagePath: string,
  screenWidth: number,
  deviceType: string,
  chance: number,
  x0: number,
  xSpan: number,
  y0: number,
  ySpan: number
): void {
  if (!visitedPaths.includes(pagePath) || rand() >= chance) return;
  const clickCount = 1 + Math.floor(rand() * 3);
  const height = deviceType === 'desktop' ? Math.round(screenWidth * 0.62) : Math.round(screenWidth * 2.16);
  for (let c = 0; c < clickCount; c++) {
    const hot = weightedPick(HOT_SELECTORS);
    heatmap.push({
      project: DEMO_PROJECT,
      page_path: pagePath,
      event_type: 'click',
      x_pct: Math.round((x0 + rand() * xSpan) * 100) / 100,
      y_pct: Math.round((y0 + rand() * ySpan) * 100) / 100,
      viewport_width: screenWidth,
      viewport_height: height,
      selector: hot.selector,
    });
  }
  heatmap.push({
    project: DEMO_PROJECT,
    page_path: pagePath,
    event_type: 'scroll',
    scroll_depth_pct: Math.round(30 + rand() * 65),
  });
}

function daysAgoIso(days: number, hour: number, minute: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

interface DemoTables {
  [table: string]: Record<string, unknown>[];
  analytics_visits: Record<string, unknown>[];
  analytics_sessions: Record<string, unknown>[];
  analytics_custom_events: Record<string, unknown>[];
  analytics_heatmap_events: Record<string, unknown>[];
}

function generate(): DemoTables {
  const visits: Record<string, unknown>[] = [];
  const sessions: Record<string, unknown>[] = [];
  const events: Record<string, unknown>[] = [];
  const heatmap: Record<string, unknown>[] = [];

  const DAYS = 30;
  let sessionCounter = 0;

  for (let dayOffset = DAYS - 1; dayOffset >= 0; dayOffset--) {
    // A soft upward trend plus weekday/weekend variation and per-day noise.
    const progress = (DAYS - dayOffset) / DAYS;
    const weekday = new Date(Date.now() - dayOffset * 86_400_000).getUTCDay();
    const isWeekend = weekday === 0 || weekday === 6;
    const base = 22 + progress * 40;
    const dayFactor = isWeekend ? 0.6 : 1;
    const sessionsToday = Math.max(4, Math.round(base * dayFactor * (0.75 + rand() * 0.5)));

    for (let s = 0; s < sessionsToday; s++) {
      sessionCounter++;
      const sessionId = `demo-session-${sessionCounter}`;
      const device = weightedPick(DEVICES);
      const geo = weightedPick(GEO);
      const referrer = weightedPick(REFERRERS).value;
      const hour = Math.floor(rand() * 24);
      const minute = Math.floor(rand() * 60);
      const startedAt = daysAgoIso(dayOffset, hour, minute);
      const userId = rand() < 0.18 ? pick(['user-alex', 'user-sam', 'user-riley']) : null;
      const utm = landingUtm(referrer);

      const pagesInSession = 1 + Math.floor(rand() * rand() * 4);
      const visitedPaths: string[] = [];
      let totalDuration = 0;
      for (let p = 0; p < pagesInSession; p++) {
        const page = weightedPick(PAGES).path;
        visitedPaths.push(page);
        const duration = Math.round(8 + rand() * rand() * 240);
        totalDuration += duration;
        visits.push({
          project: DEMO_PROJECT,
          session_id: sessionId,
          page_path: page,
          referrer: p === 0 ? referrer : visitedPaths[p - 1],
          user_id: userId,
          duration_seconds: duration,
          started_at: startedAt,
          country: geo.country,
          region: geo.region,
          city: geo.city,
          utm_source: p === 0 ? utm.source : null,
          utm_medium: p === 0 ? utm.medium : null,
          utm_campaign: p === 0 ? utm.campaign : null,
        });
      }

      sessions.push({
        session_id: sessionId,
        device_type: device.deviceType,
        browser: device.browser,
        os: device.os,
        screen_width: device.screenWidth,
        screen_height: device.deviceType === 'desktop' ? Math.round(device.screenWidth * 0.62) : Math.round(device.screenWidth * 2.16),
        country: geo.country,
        region: geo.region,
        city: geo.city,
        referrer,
        page_views: pagesInSession,
        total_duration: totalDuration,
        session_start: startedAt,
        session_end: startedAt,
      });

      // A slice of sessions fire a custom event.
      if (rand() < 0.4) {
        const evt = weightedPick(EVENTS);
        events.push({
          project: DEMO_PROJECT,
          session_id: sessionId,
          user_id: userId,
          event_name: evt.name,
          event_props: evt.props ? evt.props() : null,
          page_path: pick(visitedPaths),
          referrer,
          utm_source: utm.source,
          utm_medium: utm.medium,
          utm_campaign: utm.campaign,
          created_at: startedAt,
        });
      }

      pushHeatmap(heatmap, visitedPaths, '/', device.screenWidth, device.deviceType, 0.55, 40, 20, 5, 30);
      pushHeatmap(heatmap, visitedPaths, '/pricing', device.screenWidth, device.deviceType, 0.35, 48, 18, 40, 25);
    }
  }

  return {
    analytics_visits: visits,
    analytics_sessions: sessions,
    analytics_custom_events: events,
    analytics_heatmap_events: heatmap,
  };
}

let cached: DemoTables | null = null;

/** Lazily generated once per server process, then reused — keeps every tab
 *  consistent with every other tab within a single running dashboard. */
export function getDemoTables(): DemoTables {
  if (!cached) cached = generate();
  return cached;
}
