// EU + EEA + UK. Visitors from these countries never have their IP stored, so
// analytics stays cookieless with no personal IP data for them (GDPR posture).
// Country is derived from edge headers (Vercel/Cloudflare), independent of the
// stored IP, so geo reporting is unaffected when the IP is dropped.
export const EU_COUNTRIES = new Set<string>([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU',
  'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES',
  'SE', // EU 27
  'IS', 'LI', 'NO', // EEA
  'GB', // UK GDPR
]);

export function isEuCountry(country: string | null | undefined): boolean {
  if (!country) return false;
  return EU_COUNTRIES.has(country.trim().toUpperCase());
}

/** Truncate an IP: IPv4 zeroes the last octet, IPv6 keeps the first /48. */
export function anonymizeIpAddress(ip: string): string {
  if (ip.includes(':')) {
    const groups = ip.split(':').filter((g) => g.length > 0);
    const kept = groups.slice(0, 3);
    while (kept.length < 3) kept.push('0');
    return `${kept.join(':')}::`;
  }
  const octets = ip.split('.');
  if (octets.length === 4) {
    octets[3] = '0';
    return octets.join('.');
  }
  return ip;
}

/**
 * Decide what IP (if any) to store.
 * - EU/EEA/UK visitors: never store (returns null).
 * - Otherwise: anonymize when `anonymize` is true, else store as-is.
 */
export function resolveStoredIp(
  ip: string | null,
  country: string | null,
  anonymize: boolean
): string | null {
  if (!ip) return null;
  if (isEuCountry(country)) return null;
  return anonymize ? anonymizeIpAddress(ip) : ip;
}
