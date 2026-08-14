const DNT_VALUES = new Set(['1', 'yes']);

export function isDoNotTrackEnabled(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { msDoNotTrack?: string };
  const win = typeof window !== 'undefined' ? (window as Window & { doNotTrack?: string }) : undefined;
  const dnt = nav.doNotTrack || nav.msDoNotTrack || win?.doNotTrack;
  return typeof dnt === 'string' ? DNT_VALUES.has(dnt.toLowerCase()) : false;
}
