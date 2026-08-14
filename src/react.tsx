'use client';

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AnalyticsTracker } from './tracker';
import { ReplayRecorder } from './replay';
import { HeatmapTracker } from './heatmap';
import type { TrackerOptions } from './types';

const AnalyticsContext = createContext<AnalyticsTracker | null>(null);
const HeatmapContext = createContext<HeatmapTracker | null>(null);

export function useAnalytics(): AnalyticsTracker | null {
  return useContext(AnalyticsContext);
}

interface AnalyticsProviderProps {
  children: ReactNode;
  options?: TrackerOptions;
}

export function AnalyticsProvider({ children, options }: AnalyticsProviderProps) {
  const [tracker, setTracker] = useState<AnalyticsTracker | null>(null);
  const [heatmap, setHeatmap] = useState<HeatmapTracker | null>(null);

  useEffect(() => {
    const instance = new AnalyticsTracker(options);
    setTracker(instance);

    const endpoint = options?.endpoint ?? '/api/analytics';
    const sessionId = instance.getSessionId();

    let recorder: ReplayRecorder | null = null;
    let heatmapTracker: HeatmapTracker | null = null;

    if (options?.replay) {
      recorder = new ReplayRecorder({ endpoint, sessionId, replay: options.replay });
      void recorder.start();
    }

    if (options?.heatmaps) {
      heatmapTracker = new HeatmapTracker({ endpoint, sessionId });
      heatmapTracker.start();
      setHeatmap(heatmapTracker);
    }

    return () => {
      recorder?.stop();
      heatmapTracker?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AnalyticsContext.Provider value={tracker}>
      <HeatmapContext.Provider value={heatmap}>{children}</HeatmapContext.Provider>
    </AnalyticsContext.Provider>
  );
}

// Must be rendered inside AnalyticsProvider and a Next.js layout
export function AnalyticsPageTracker() {
  const tracker = useAnalytics();
  const heatmap = useContext(HeatmapContext);
  const [pathname, setPathname] = useState<string | null>(null);
  const startRef = useRef<number>(0);
  const pathnameRef = useRef<string>('');

  useEffect(() => {
    let current = true;
    // The Next.js router calls history.pushState during React's insertion
    // phase (useInsertionEffect), where scheduling state updates is forbidden.
    // Defer to a macrotask so the update always lands outside React's commit.
    const update = () => {
      setTimeout(() => {
        if (current) setPathname(window.location.pathname);
      }, 0);
    };
    update();

    window.addEventListener('popstate', update);

    const origPush = history.pushState.bind(history);
    const origReplace = history.replaceState.bind(history);
    history.pushState = (...args) => {
      origPush(...args);
      update();
    };
    history.replaceState = (...args) => {
      origReplace(...args);
      update();
    };

    return () => {
      current = false;
      window.removeEventListener('popstate', update);
      history.pushState = origPush;
      history.replaceState = origReplace;
    };
  }, []);

  useEffect(() => {
    if (!tracker || !pathname) return;

    if (pathnameRef.current && startRef.current) {
      const dur = Math.round((Date.now() - startRef.current) / 1000);
      if (dur > 0) {
        tracker.trackDuration(pathnameRef.current, dur);
      }
    }

    if (heatmap && pathnameRef.current && pathnameRef.current !== pathname) {
      heatmap.onRouteChange(pathname);
    }

    pathnameRef.current = pathname;
    startRef.current = Date.now();
    tracker.trackPageview(pathname, document.referrer || undefined);
  }, [tracker, heatmap, pathname]);

  useEffect(() => {
    if (!tracker) return;

    const sendDuration = () => {
      if (pathnameRef.current && startRef.current) {
        const dur = Math.round((Date.now() - startRef.current) / 1000);
        if (dur > 0) {
          tracker.trackDuration(pathnameRef.current, dur);
        }
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        sendDuration();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', sendDuration);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', sendDuration);
    };
  }, [tracker]);

  return null;
}
