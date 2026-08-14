import type { ReplayOptions } from './types';
import { isDoNotTrackEnabled } from './dnt';

const REPLAY_DECISION_KEY = '__analytics_replay_on';

const FLUSH_INTERVAL_MS = 10_000;
const FLUSH_BYTE_THRESHOLD = 256 * 1024;

type RrwebEvent = Record<string, unknown>;
type StopFn = () => void;

// Cast the specifier to `string` so TypeScript does not attempt to resolve
// rrweb at build time. This keeps rrweb a truly optional dependency.
async function loadRecord(): Promise<((opts: Record<string, unknown>) => StopFn | undefined) | null> {
  try {
    const mod = (await import('rrweb' as string)) as {
      record?: (opts: Record<string, unknown>) => StopFn | undefined;
      default?: { record?: (opts: Record<string, unknown>) => StopFn | undefined };
    };
    return mod.record ?? mod.default?.record ?? null;
  } catch {
    return null;
  }
}

export class ReplayRecorder {
  private endpoint: string;
  private sessionId: string;
  private sampleRate: number;
  private buffer: RrwebEvent[] = [];
  private seq = 0;
  private stopFn: StopFn | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private started = false;
  private disposed = false;
  private onHide = () => this.flush(true);

  constructor(options: {
    endpoint: string;
    sessionId: string;
    replay: ReplayOptions;
  }) {
    this.endpoint = options.endpoint;
    this.sessionId = options.sessionId;
    this.sampleRate =
      typeof options.replay === 'object' && typeof options.replay.sampleRate === 'number'
        ? Math.min(1, Math.max(0, options.replay.sampleRate))
        : 1;
  }

  private isSampledIn(): boolean {
    if (this.sampleRate >= 1) return true;
    if (this.sampleRate <= 0) return false;
    if (typeof window === 'undefined') return false;
    try {
      const stored = sessionStorage.getItem(REPLAY_DECISION_KEY);
      if (stored === '1') return true;
      if (stored === '0') return false;
      const decision = Math.random() < this.sampleRate;
      sessionStorage.setItem(REPLAY_DECISION_KEY, decision ? '1' : '0');
      return decision;
    } catch {
      return Math.random() < this.sampleRate;
    }
  }

  async start(): Promise<void> {
    if (this.started || this.disposed) return;
    if (typeof window === 'undefined') return;
    if (isDoNotTrackEnabled()) return;
    if (!this.isSampledIn()) return;

    const record = await loadRecord();
    if (!record || this.disposed) return;

    this.started = true;
    this.stopFn =
      record({
        emit: (event: RrwebEvent) => this.onEmit(event),
        maskAllInputs: true,
        recordCanvas: false,
        collectFonts: false,
      }) ?? null;

    this.timer = setInterval(() => this.flush(false), FLUSH_INTERVAL_MS);
    document.addEventListener('visibilitychange', this.visibilityHandler);
    window.addEventListener('pagehide', this.onHide);
  }

  private visibilityHandler = () => {
    if (document.visibilityState === 'hidden') this.flush(true);
  };

  private onEmit(event: RrwebEvent): void {
    this.buffer.push(event);
    if (this.approxBytes() >= FLUSH_BYTE_THRESHOLD) {
      this.flush(false);
    }
  }

  private approxBytes(): number {
    // Rough estimate to avoid stringifying the whole buffer repeatedly.
    return this.buffer.length > 0 ? JSON.stringify(this.buffer).length : 0;
  }

  private flush(final: boolean): void {
    if (this.buffer.length === 0) return;
    const events = this.buffer;
    this.buffer = [];
    const seq = this.seq++;

    const pagePath = typeof window !== 'undefined' ? window.location.pathname : undefined;
    const body = JSON.stringify({
      type: 'replay',
      sessionId: this.sessionId,
      pagePath,
      seq,
      events,
    });

    // Both sendBeacon and fetch `keepalive` are capped at ~64KB by browsers.
    // The first chunk carries rrweb's full DOM snapshot and is almost always
    // larger than that, so sending it with keepalive silently drops it (the
    // rejected request is swallowed by the catch below) — leaving playback and
    // the heatmap background with no base frame. Only use beacon/keepalive for
    // small FINAL flushes during unload; otherwise use a normal fetch, which
    // has no body-size cap.
    if (final) {
      if (
        typeof navigator !== 'undefined' &&
        navigator.sendBeacon &&
        body.length < 60_000
      ) {
        const sent = navigator.sendBeacon(this.endpoint, body);
        if (sent) return;
      }
      fetch(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: body.length < 60_000,
      }).catch(() => {});
      return;
    }

    fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }).catch(() => {});
  }

  stop(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.flush(true);
    if (this.stopFn) {
      try {
        this.stopFn();
      } catch {}
      this.stopFn = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.onHide);
    }
  }
}
