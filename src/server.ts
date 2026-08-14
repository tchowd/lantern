import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AnalyticsHandlerConfig } from './types';
import { resolveStoredIp } from './ip';
import { normalizeEventName, isStandardEventName } from './event-name';

type GeoInfo = {
  country: string | null;
  region: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
};

const MAX_SCREEN_SIZE = 10000;
const MAX_STANDARD_PAYLOAD = 4096;
const MAX_HEATMAP_PAYLOAD = 32 * 1024;
// The first replay chunk carries rrweb's full DOM snapshot (with inlined
// stylesheets), which is large and cannot be split across chunks. Allow up to
// 4MB so it is never rejected — without it, playback has no starting frame.
const MAX_REPLAY_PAYLOAD = 4 * 1024 * 1024;
const MAX_HEATMAP_POINTS = 200;
const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export function normalizeText(value: string | null, maxLength: number): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

export function normalizeIp(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim();
  if (!first) return null;
  const ipv4WithPort = first.match(/^(\d{1,3}(?:\.\d{1,3}){3}):(\d+)$/);
  if (ipv4WithPort) return ipv4WithPort[1];
  return first;
}

export function isValidIp(value: string): boolean {
  if (IPV4_PATTERN.test(value)) return true;
  if (value.includes(':')) {
    return /^[0-9a-fA-F:]+$/.test(value);
  }
  return false;
}

export function getClientIp(headers: Headers): string | null {
  const raw = pickHeader(headers, [
    'x-forwarded-for',
    'x-real-ip',
    'cf-connecting-ip',
    'x-vercel-forwarded-for',
    'x-client-ip',
  ]);
  const normalized = normalizeIp(raw);
  if (!normalized) return null;
  return isValidIp(normalized) ? normalized : null;
}

function logDbError(level: 'warn' | 'error', context: string, error: { code?: string; message: string }): void {
  const hint =
    error.code === 'PGRST205'
      ? ' (table not exposed to the Data API — run `lantern migrate` and confirm its GRANT statements were applied)'
      : '';
  console[level](`[analytics] ${context}:${hint}`, error.message);
}

export function pickHeader(headers: Headers, keys: string[]): string | null {
  for (const key of keys) {
    const value = headers.get(key);
    if (value) return value;
  }
  return null;
}

export function parseCoordinate(value: string | null, min: number, max: number): number | null {
  if (!value) return null;
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num)) return null;
  if (num < min || num > max) return null;
  return num;
}

export function clampPct(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, value));
}

export function clampInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return Math.min(MAX_SCREEN_SIZE, Math.round(value));
}

export function getGeoInfo(headers: Headers): GeoInfo {
  const country = normalizeText(
    pickHeader(headers, ['x-vercel-ip-country', 'cf-ipcountry']),
    100
  );
  const region = normalizeText(
    pickHeader(headers, ['x-vercel-ip-country-region', 'x-vercel-ip-region']),
    100
  );
  const city = normalizeText(pickHeader(headers, ['x-vercel-ip-city']), 100);
  const latitude = parseCoordinate(headers.get('x-vercel-ip-latitude'), -90, 90);
  const longitude = parseCoordinate(headers.get('x-vercel-ip-longitude'), -180, 180);

  return { country, region, city, latitude, longitude };
}

export function parseUserAgent(userAgent: string | null): {
  deviceType: string | null;
  browser: string | null;
  os: string | null;
} {
  if (!userAgent) {
    return { deviceType: null, browser: null, os: null };
  }

  const ua = userAgent.toLowerCase();
  const isTablet = /ipad|tablet|kindle|silk/.test(ua);
  const isMobile = /mobi|iphone|ipod|android/.test(ua) && !isTablet;

  let deviceType: string | null = 'desktop';
  if (isTablet) deviceType = 'tablet';
  else if (isMobile) deviceType = 'mobile';

  let browser: string | null = null;
  if (/edg\//.test(ua)) browser = 'Edge';
  else if (/opr\//.test(ua) || /opera/.test(ua)) browser = 'Opera';
  else if (/chrome\//.test(ua) || /crios/.test(ua)) browser = 'Chrome';
  else if (/safari/.test(ua) && !/chrome\//.test(ua) && !/crios/.test(ua)) browser = 'Safari';
  else if (/firefox\//.test(ua) || /fxios/.test(ua)) browser = 'Firefox';
  else if (/msie/.test(ua) || /trident/.test(ua)) browser = 'IE';

  let os: string | null = null;
  if (/windows nt/.test(ua)) os = 'Windows';
  else if (/android/.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/.test(ua)) os = 'iOS';
  else if (/mac os x/.test(ua)) os = 'macOS';
  else if (/cros/.test(ua)) os = 'ChromeOS';
  else if (/linux/.test(ua)) os = 'Linux';

  return { deviceType, browser, os };
}

export function createAnalyticsHandler(config: AnalyticsHandlerConfig) {
  const { supabaseUrl, supabaseServiceRoleKey, project } = config;
  const replayEnabled = config.replay === true;
  const heatmapsEnabled = config.heatmaps === true;
  const anonymizeIpEnabled = config.anonymizeIp === true;

  let client: SupabaseClient | null = null;
  function getClient(): SupabaseClient {
    if (!client) {
      client = createClient(supabaseUrl, supabaseServiceRoleKey);
    }
    return client;
  }

  async function recordSession(params: {
    action: 'pageview' | 'duration' | 'event';
    sessionId: string;
    referrer: string | null;
    durationSeconds?: number;
    screenWidth: number | null;
    screenHeight: number | null;
    headers: Headers;
  }): Promise<void> {
    try {
      const supabase = getClient();
      const userAgent = normalizeText(params.headers.get('user-agent'), 1024);
      const geo = getGeoInfo(params.headers);
      const { deviceType, browser, os } = parseUserAgent(userAgent);
      const ipAddress = resolveStoredIp(
        getClientIp(params.headers),
        geo.country,
        anonymizeIpEnabled
      );

      // A single atomic upsert instead of select-then-insert-or-update: two
      // concurrent requests for the same session (e.g. a pageview and a
      // same-tick trackEvent()) would otherwise both see "no row" and collide
      // on insert, or both read the same counter and lose an increment.
      const { error } = await supabase.rpc('upsert_analytics_session', {
        p_session_id: params.sessionId,
        p_action: params.action,
        p_duration_seconds:
          params.action === 'duration' && params.durationSeconds !== undefined
            ? Math.round(params.durationSeconds)
            : null,
        p_user_agent: userAgent,
        p_referrer: params.referrer,
        p_device_type: deviceType,
        p_browser: browser,
        p_os: os,
        p_screen_width: params.screenWidth,
        p_screen_height: params.screenHeight,
        p_country: geo.country,
        p_region: geo.region,
        p_city: geo.city,
        p_latitude: geo.latitude,
        p_longitude: geo.longitude,
        p_ip_address: ipAddress,
      });

      if (error) {
        logDbError('warn', 'sessions upsert error', error);
      }
    } catch (err) {
      console.warn('[analytics] sessions error:', err);
    }
  }

  async function POST(request: Request): Promise<Response> {
    try {
      // Use request.text() to handle sendBeacon's text/plain content type
      const text = await request.text();

      // Generous outer bound; per-type limits are enforced after parsing.
      if (text.length > MAX_REPLAY_PAYLOAD) {
        return new Response(JSON.stringify({ error: 'Payload too large' }), {
          status: 413,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      let body: Record<string, unknown>;
      try {
        body = JSON.parse(text);
      } catch {
        return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const {
        type,
        sessionId,
        pagePath,
        referrer,
        durationSeconds,
        userId,
        utmSource,
        utmMedium,
        utmCampaign,
        utmContent,
        utmTerm,
        landingPage,
        name,
        props,
        screenWidth,
        screenHeight,
        seq,
        events,
        points,
      } = body as {
        type?: string;
        sessionId?: string;
        pagePath?: string;
        referrer?: string;
        durationSeconds?: number;
        userId?: string;
        utmSource?: string;
        utmMedium?: string;
        utmCampaign?: string;
        utmContent?: string;
        utmTerm?: string;
        landingPage?: string;
        name?: string;
        props?: Record<string, unknown>;
        screenWidth?: number;
        screenHeight?: number;
        seq?: number;
        events?: unknown;
        points?: unknown;
      };

      // Validate required fields
      if (!type || !sessionId) {
        return new Response(
          JSON.stringify({ error: 'Missing required fields: type, sessionId' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (typeof sessionId !== 'string' || sessionId.length > 128) {
        return new Response(
          JSON.stringify({ error: 'Invalid sessionId' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Enforce per-type payload limits.
      const perTypeLimit =
        type === 'replay'
          ? MAX_REPLAY_PAYLOAD
          : type === 'heatmap'
            ? MAX_HEATMAP_PAYLOAD
            : MAX_STANDARD_PAYLOAD;
      if (text.length > perTypeLimit) {
        return new Response(JSON.stringify({ error: 'Payload too large' }), {
          status: 413,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if ((type === 'pageview' || type === 'duration') && !pagePath) {
        return new Response(
          JSON.stringify({ error: 'Missing required field: pagePath' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (pagePath && (typeof pagePath !== 'string' || pagePath.length > 2048)) {
        return new Response(
          JSON.stringify({ error: 'Invalid pagePath' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      let normalizedUserId: string | null = null;
      if (userId !== undefined) {
        if (typeof userId !== 'string' || userId.length > 256) {
          return new Response(
            JSON.stringify({ error: 'Invalid userId' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        normalizedUserId = userId;
      }

      const normalizedReferrer =
        typeof referrer === 'string' ? referrer.slice(0, 2048) : null;

      const normalizedScreenWidth =
        typeof screenWidth === 'number' &&
        Number.isFinite(screenWidth) &&
        screenWidth > 0 &&
        screenWidth <= MAX_SCREEN_SIZE
          ? Math.round(screenWidth)
          : null;

      const normalizedScreenHeight =
        typeof screenHeight === 'number' &&
        Number.isFinite(screenHeight) &&
        screenHeight > 0 &&
        screenHeight <= MAX_SCREEN_SIZE
          ? Math.round(screenHeight)
          : null;

      const attribution = {
        utm_source: typeof utmSource === 'string' ? utmSource.slice(0, 256) : null,
        utm_medium: typeof utmMedium === 'string' ? utmMedium.slice(0, 256) : null,
        utm_campaign: typeof utmCampaign === 'string' ? utmCampaign.slice(0, 256) : null,
        utm_content: typeof utmContent === 'string' ? utmContent.slice(0, 256) : null,
        utm_term: typeof utmTerm === 'string' ? utmTerm.slice(0, 256) : null,
        landing_page: typeof landingPage === 'string' ? landingPage.slice(0, 2048) : null,
      };

      const supabase = getClient();
      const geo = getGeoInfo(request.headers);

      if (type === 'pageview') {
        await recordSession({
          action: 'pageview',
          sessionId,
          referrer: normalizedReferrer,
          screenWidth: normalizedScreenWidth,
          screenHeight: normalizedScreenHeight,
          headers: request.headers,
        });

        const { error } = await supabase.from('analytics_visits').insert({
          project,
          session_id: sessionId,
          page_path: pagePath,
          referrer: normalizedReferrer,
          user_id: normalizedUserId,
          country: geo.country,
          region: geo.region,
          city: geo.city,
          ...attribution,
        });

        if (error) {
          logDbError('error', 'insert error', error);
          return new Response(
            JSON.stringify({ error: 'Failed to record pageview' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
          );
        }
      } else if (type === 'duration') {
        if (typeof durationSeconds !== 'number' || durationSeconds < 0 || durationSeconds > 86400) {
          return new Response(
            JSON.stringify({ error: 'Invalid durationSeconds' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        await recordSession({
          action: 'duration',
          sessionId,
          referrer: normalizedReferrer,
          durationSeconds,
          screenWidth: normalizedScreenWidth,
          screenHeight: normalizedScreenHeight,
          headers: request.headers,
        });

        // Update the most recent matching visit row. PostgREST bounds
        // UPDATE to the ordered subset here (order+limit on a mutation,
        // supported since PostgREST v10), but its docs ask for the order to
        // be on a unique column for fully deterministic tie-breaking — add
        // `id` as a secondary sort so an exact started_at tie can't happen.
        const updatePayload: Record<string, unknown> = {
          duration_seconds: Math.round(durationSeconds),
          ended_at: new Date().toISOString(),
        };
        if (normalizedUserId) {
          updatePayload.user_id = normalizedUserId;
        }

        const { error } = await supabase
          .from('analytics_visits')
          .update(updatePayload)
          .eq('session_id', sessionId)
          .eq('page_path', pagePath)
          .order('started_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(1);

        if (error) {
          logDbError('error', 'update error', error);
          return new Response(
            JSON.stringify({ error: 'Failed to update duration' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
          );
        }
      } else if (type === 'event') {
        if (!name || typeof name !== 'string' || name.length > 128) {
          return new Response(
            JSON.stringify({ error: 'Invalid event name' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const normalizedEventName = normalizeEventName(name);
        if (!isStandardEventName(name)) {
          console.warn('[analytics] non-standard event name', {
            name,
            normalized: normalizedEventName ?? name,
          });
        }

        if (props !== undefined && (typeof props !== 'object' || props === null)) {
          return new Response(
            JSON.stringify({ error: 'Invalid event props' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        await recordSession({
          action: 'event',
          sessionId,
          referrer: normalizedReferrer,
          screenWidth: normalizedScreenWidth,
          screenHeight: normalizedScreenHeight,
          headers: request.headers,
        });

        const { error } = await supabase.from('analytics_custom_events').insert({
          project,
          session_id: sessionId,
          user_id: normalizedUserId,
          event_name: normalizedEventName ?? name,
          event_props: props ?? null,
          page_path: pagePath ?? null,
          referrer: normalizedReferrer,
          ...attribution,
        });

        if (error) {
          logDbError('error', 'event insert error', error);
          return new Response(
            JSON.stringify({ error: 'Failed to record event' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
          );
        }
      } else if (type === 'replay') {
        if (!replayEnabled) {
          return new Response(
            JSON.stringify({ error: 'Replay not enabled for this project' }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (!Array.isArray(events) || events.length === 0) {
          return new Response(
            JSON.stringify({ error: 'Invalid replay events' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const seqValue =
          typeof seq === 'number' && Number.isFinite(seq) && seq >= 0 ? Math.round(seq) : 0;

        const { error } = await supabase.from('analytics_replay_chunks').insert({
          project,
          session_id: sessionId,
          page_path: pagePath ?? null,
          seq: seqValue,
          events,
        });

        if (error) {
          logDbError('error', 'replay insert error', error);
          return new Response(
            JSON.stringify({ error: 'Failed to record replay' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
          );
        }
      } else if (type === 'heatmap') {
        if (!heatmapsEnabled) {
          return new Response(
            JSON.stringify({ error: 'Heatmaps not enabled for this project' }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (!Array.isArray(points) || points.length === 0) {
          return new Response(
            JSON.stringify({ error: 'Invalid heatmap points' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const rows = (points as Record<string, unknown>[])
          .slice(0, MAX_HEATMAP_POINTS)
          .map((p) => {
            const eventType = p.eventType === 'scroll' ? 'scroll' : 'click';
            const pointPath =
              typeof p.pagePath === 'string' ? p.pagePath.slice(0, 2048) : pagePath ?? null;
            return {
              project,
              session_id: sessionId,
              page_path: pointPath,
              event_type: eventType,
              x_pct: clampPct(p.xPct),
              y_pct: clampPct(p.yPct),
              viewport_width: clampInt(p.viewportWidth),
              viewport_height: clampInt(p.viewportHeight),
              scroll_depth_pct: clampPct(p.scrollDepthPct),
              selector: typeof p.selector === 'string' ? p.selector.slice(0, 256) : null,
            };
          })
          .filter((r) => r.page_path);

        if (rows.length > 0) {
          const { error } = await supabase.from('analytics_heatmap_events').insert(rows);
          if (error) {
            logDbError('error', 'heatmap insert error', error);
            return new Response(
              JSON.stringify({ error: 'Failed to record heatmap' }),
              { status: 500, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
      } else {
        return new Response(
          JSON.stringify({ error: 'Unknown event type' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    } catch (err) {
      console.error('[analytics] handler error:', err);
      return new Response(
        JSON.stringify({ error: 'Internal server error' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }
  }

  return { POST };
}

export type { AnalyticsHandlerConfig } from './types';
