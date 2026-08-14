export interface AttributionFields {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  landingPage?: string;
}

export interface ClientInfoFields {
  screenWidth?: number;
  screenHeight?: number;
}

export interface AnalyticsBaseEvent extends AttributionFields, ClientInfoFields {
  sessionId: string;
  userId?: string;
  pagePath?: string;
  referrer?: string;
}

export interface PageviewEvent extends AnalyticsBaseEvent {
  type: 'pageview';
  pagePath: string;
}

export interface DurationEvent extends AnalyticsBaseEvent {
  type: 'duration';
  pagePath: string;
  durationSeconds: number;
}

export interface CustomEvent extends AnalyticsBaseEvent {
  type: 'event';
  name: string;
  props?: Record<string, unknown>;
}

export interface ReplayEvent {
  type: 'replay';
  sessionId: string;
  pagePath?: string;
  seq: number;
  events: Record<string, unknown>[];
}

export interface HeatmapPointPayload {
  eventType: 'click' | 'scroll';
  pagePath: string;
  xPct?: number;
  yPct?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  scrollDepthPct?: number;
  selector?: string;
}

export interface HeatmapEvent {
  type: 'heatmap';
  sessionId: string;
  points: HeatmapPointPayload[];
}

export type AnalyticsEvent = PageviewEvent | DurationEvent | CustomEvent;

export type ReplayOptions = boolean | { sampleRate?: number };

export interface TrackerOptions {
  endpoint?: string;
  userId?: string;
  replay?: ReplayOptions;
  heatmaps?: boolean;
}

export interface AnalyticsHandlerConfig {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  project: string;
  replay?: boolean;
  heatmaps?: boolean;
  /**
   * When true, store a truncated IP for all visitors (IPv4 → last octet
   * zeroed, IPv6 → first /48 kept). Geo is unaffected (it comes from headers).
   * EU/EEA/UK visitors never have their IP stored regardless of this flag.
   */
  anonymizeIp?: boolean;
}
