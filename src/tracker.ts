import type { AnalyticsEvent, AttributionFields, TrackerOptions } from './types';
import { normalizeEventName, isStandardEventName } from './event-name';
import { isDoNotTrackEnabled } from './dnt';

const SESSION_KEY = '__analytics_sid';
const USER_KEY = '__analytics_uid';
const UTM_KEY = '__analytics_utm';
const LANDING_KEY = '__analytics_lp';

export class AnalyticsTracker {
  private endpoint: string;
  private sessionId: string;
  private userId: string | null;
  private attribution: AttributionFields | null;

  constructor(options?: TrackerOptions) {
    this.endpoint = options?.endpoint ?? '/api/analytics';
    this.sessionId = this.getOrCreateSessionId();
    this.userId = this.getOrCreateUserId(options?.userId);
    this.attribution = this.getOrCreateAttribution();
  }

  private getOrCreateSessionId(): string {
    if (typeof window === 'undefined') return '';
    let sid = sessionStorage.getItem(SESSION_KEY);
    if (!sid) {
      sid = crypto.randomUUID();
      sessionStorage.setItem(SESSION_KEY, sid);
    }
    return sid;
  }

  private getOrCreateUserId(initial?: string): string | null {
    if (initial) {
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(USER_KEY, initial);
        } catch {}
      }
      return initial;
    }
    if (typeof window === 'undefined') return null;
    try {
      return localStorage.getItem(USER_KEY);
    } catch {
      return null;
    }
  }

  private getOrCreateAttribution(): AttributionFields | null {
    if (typeof window === 'undefined') return null;

    const params = new URLSearchParams(window.location.search);
    const incoming: AttributionFields = {};
    const setIf = (key: keyof AttributionFields, value: string | null) => {
      if (value) incoming[key] = value;
    };

    setIf('utmSource', params.get('utm_source'));
    setIf('utmMedium', params.get('utm_medium'));
    setIf('utmCampaign', params.get('utm_campaign'));
    setIf('utmContent', params.get('utm_content'));
    setIf('utmTerm', params.get('utm_term'));

    let stored: AttributionFields = {};
    try {
      const raw = sessionStorage.getItem(UTM_KEY);
      if (raw) stored = JSON.parse(raw) as AttributionFields;
    } catch {}

    const merged = { ...stored, ...incoming };
    try {
      if (Object.keys(incoming).length > 0) {
        sessionStorage.setItem(UTM_KEY, JSON.stringify(merged));
      }
    } catch {}

    let landingPage = window.location.pathname;
    try {
      const existing = sessionStorage.getItem(LANDING_KEY);
      if (existing) {
        landingPage = existing;
      } else {
        sessionStorage.setItem(LANDING_KEY, landingPage);
      }
    } catch {}

    return { ...merged, landingPage };
  }

  private getScreenInfo(): { screenWidth?: number; screenHeight?: number } {
    if (typeof window === 'undefined') return {};
    const width = window.screen?.width ?? window.innerWidth;
    const height = window.screen?.height ?? window.innerHeight;
    const info: { screenWidth?: number; screenHeight?: number } = {};
    if (Number.isFinite(width) && width > 0) {
      info.screenWidth = Math.round(width);
    }
    if (Number.isFinite(height) && height > 0) {
      info.screenHeight = Math.round(height);
    }
    return info;
  }

  getSessionId(): string {
    return this.sessionId;
  }

  getUserId(): string | null {
    return this.userId;
  }

  identify(userId: string): void {
    this.userId = userId;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(USER_KEY, userId);
      } catch {}
    }
  }

  clearIdentity(): void {
    this.userId = null;
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(USER_KEY);
      } catch {}
    }
  }

  private send(event: AnalyticsEvent): void {
    if (isDoNotTrackEnabled()) return;
    const body = JSON.stringify(event);
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      const sent = navigator.sendBeacon(this.endpoint, body);
      if (sent) return;
    }
    fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  }

  trackPageview(pagePath: string, referrer?: string): void {
    this.attribution = this.getOrCreateAttribution();
    this.send({
      type: 'pageview',
      sessionId: this.sessionId,
      userId: this.userId ?? undefined,
      pagePath,
      referrer,
      ...this.attribution,
      ...this.getScreenInfo(),
    });
  }

  trackDuration(pagePath: string, durationSeconds: number): void {
    this.send({
      type: 'duration',
      sessionId: this.sessionId,
      userId: this.userId ?? undefined,
      pagePath,
      durationSeconds,
      ...this.getScreenInfo(),
    });
  }

  trackEvent(name: string, props?: Record<string, unknown>, pagePath?: string): void {
    const resolvedPath =
      pagePath ?? (typeof window !== 'undefined' ? window.location.pathname : undefined);
    this.attribution = this.getOrCreateAttribution();
    const normalizedName = normalizeEventName(name);
    if (!isStandardEventName(name)) {
      console.warn('[analytics] non-standard event name', {
        name,
        normalized: normalizedName ?? name,
      });
    }
    this.send({
      type: 'event',
      sessionId: this.sessionId,
      userId: this.userId ?? undefined,
      pagePath: resolvedPath,
      name: normalizedName ?? name,
      props,
      ...this.attribution,
      ...this.getScreenInfo(),
    });
  }
}
