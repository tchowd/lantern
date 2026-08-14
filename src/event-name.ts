const EVENT_NAME_PATTERN = /^[a-z0-9]+(\.[a-z0-9]+)*$/;

export function normalizeEventName(value: string): string | null {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .replace(/\.+/g, '.');
  return normalized.length > 0 ? normalized : null;
}

export function isStandardEventName(value: string): boolean {
  return EVENT_NAME_PATTERN.test(value);
}
