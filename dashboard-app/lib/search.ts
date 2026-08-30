export function hrefWithParams(pathname: string, params: URLSearchParams): string {
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export function withParam(params: URLSearchParams, key: string, value: string): URLSearchParams {
  const next = new URLSearchParams(params.toString());
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}

export function withoutParams(params: URLSearchParams, keys: string[]): URLSearchParams {
  const next = new URLSearchParams(params.toString());
  for (const key of keys) next.delete(key);
  return next;
}

export const FILTER_PARAM_KEYS = ['page', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'user'];
