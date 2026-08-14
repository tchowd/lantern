import { isDoNotTrackEnabled } from './dnt';

const FLUSH_INTERVAL_MS = 8_000;
const MAX_BATCH = 50;

export interface HeatmapPoint {
  eventType: 'click' | 'scroll';
  pagePath: string;
  xPct?: number;
  yPct?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  scrollDepthPct?: number;
  selector?: string;
}

function shortSelector(el: Element | null): string | undefined {
  if (!el) return undefined;
  const parts: string[] = [];
  let node: Element | null = el;
  let depth = 0;
  while (node && depth < 3) {
    let part = node.tagName.toLowerCase();
    if (node.id) {
      part += `#${node.id}`;
      parts.unshift(part);
      break;
    }
    const cls = typeof node.className === 'string' ? node.className.trim().split(/\s+/)[0] : '';
    if (cls) part += `.${cls}`;
    parts.unshift(part);
    node = node.parentElement;
    depth++;
  }
  return parts.join(' > ').slice(0, 256);
}

export class HeatmapTracker {
  private endpoint: string;
  private sessionId: string;
  private buffer: HeatmapPoint[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private started = false;
  private disposed = false;
  private maxScrollDepth = 0;
  private currentPath = '';

  constructor(options: { endpoint: string; sessionId: string }) {
    this.endpoint = options.endpoint;
    this.sessionId = options.sessionId;
  }

  start(): void {
    if (this.started || this.disposed) return;
    if (typeof window === 'undefined') return;
    if (isDoNotTrackEnabled()) return;
    this.started = true;
    this.currentPath = window.location.pathname;

    window.addEventListener('click', this.onClick, { capture: true, passive: true });
    window.addEventListener('scroll', this.onScroll, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onHide);
    this.timer = setInterval(() => this.flush(false), FLUSH_INTERVAL_MS);
  }

  private onClick = (e: MouseEvent) => {
    const doc = document.documentElement;
    const docWidth = Math.max(doc.scrollWidth, window.innerWidth);
    const docHeight = Math.max(doc.scrollHeight, window.innerHeight);
    if (docWidth <= 0 || docHeight <= 0) return;

    const x = e.pageX;
    const y = e.pageY;
    this.push({
      eventType: 'click',
      pagePath: window.location.pathname,
      xPct: clamp((x / docWidth) * 100),
      yPct: clamp((y / docHeight) * 100),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      selector: shortSelector(e.target as Element | null),
    });
  };

  private onScroll = () => {
    const doc = document.documentElement;
    const scrollable = doc.scrollHeight - window.innerHeight;
    if (scrollable <= 0) return;
    const depth = clamp(((window.scrollY || doc.scrollTop) / scrollable) * 100);
    if (depth > this.maxScrollDepth) this.maxScrollDepth = depth;
  };

  private onVisibility = () => {
    if (document.visibilityState === 'hidden') this.flush(true);
  };

  private onHide = () => this.flush(true);

  private flushScrollDepth(): void {
    if (this.maxScrollDepth > 0) {
      this.buffer.push({
        eventType: 'scroll',
        pagePath: this.currentPath,
        scrollDepthPct: this.maxScrollDepth,
      });
      this.maxScrollDepth = 0;
    }
  }

  // Called by the page tracker when the route changes so scroll depth is
  // attributed to the correct page.
  onRouteChange(nextPath: string): void {
    this.flushScrollDepth();
    this.flush(false);
    this.currentPath = nextPath;
  }

  private push(point: HeatmapPoint): void {
    this.buffer.push(point);
    if (this.buffer.length >= MAX_BATCH) this.flush(false);
  }

  private flush(final: boolean): void {
    if (final) this.flushScrollDepth();
    if (this.buffer.length === 0) return;
    const points = this.buffer;
    this.buffer = [];

    const body = JSON.stringify({
      type: 'heatmap',
      sessionId: this.sessionId,
      points,
    });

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

  stop(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.flush(true);
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('click', this.onClick, { capture: true } as EventListenerOptions);
      window.removeEventListener('scroll', this.onScroll);
      window.removeEventListener('pagehide', this.onHide);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
    }
  }
}

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value * 100) / 100));
}
