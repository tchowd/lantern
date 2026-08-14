const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeText,
  normalizeIp,
  isValidIp,
  getClientIp,
  pickHeader,
  parseCoordinate,
  clampPct,
  clampInt,
  getGeoInfo,
  parseUserAgent,
} = require('../dist/server');

test('normalizeText trims, rejects blank/null, and truncates to maxLength', () => {
  assert.equal(normalizeText(null, 10), null);
  assert.equal(normalizeText('   ', 10), null);
  assert.equal(normalizeText('  hello  ', 10), 'hello');
  assert.equal(normalizeText('a'.repeat(20), 5), 'aaaaa');
});

test('normalizeIp takes the first entry of a forwarded-for chain and trims it', () => {
  assert.equal(normalizeIp('203.0.113.5, 10.0.0.1, 10.0.0.2'), '203.0.113.5');
  assert.equal(normalizeIp('  203.0.113.5  '), '203.0.113.5');
  assert.equal(normalizeIp(null), null);
  assert.equal(normalizeIp(''), null);
});

test('normalizeIp strips a trailing port from an IPv4 address', () => {
  assert.equal(normalizeIp('203.0.113.5:54321'), '203.0.113.5');
});

test('isValidIp accepts well-formed IPv4 and IPv6, rejects garbage', () => {
  assert.equal(isValidIp('203.0.113.5'), true);
  assert.equal(isValidIp('255.255.255.255'), true);
  assert.equal(isValidIp('999.0.0.1'), false);
  assert.equal(isValidIp('2001:db8::1'), true);
  assert.equal(isValidIp('not-an-ip'), false);
  assert.equal(isValidIp('example.com'), false);
});

test('getClientIp prefers x-forwarded-for, falls back down the priority list', () => {
  const withForwarded = new Headers({ 'x-forwarded-for': '203.0.113.5', 'x-real-ip': '198.51.100.1' });
  assert.equal(getClientIp(withForwarded), '203.0.113.5');

  const onlyRealIp = new Headers({ 'x-real-ip': '198.51.100.1' });
  assert.equal(getClientIp(onlyRealIp), '198.51.100.1');

  const none = new Headers();
  assert.equal(getClientIp(none), null);
});

test('getClientIp rejects a value that is not a valid IP even if the header is present', () => {
  const headers = new Headers({ 'x-forwarded-for': 'not-an-ip' });
  assert.equal(getClientIp(headers), null);
});

test('pickHeader returns the first present header from the candidate list', () => {
  const headers = new Headers({ 'x-real-ip': '198.51.100.1' });
  assert.equal(pickHeader(headers, ['x-forwarded-for', 'x-real-ip']), '198.51.100.1');
  assert.equal(pickHeader(headers, ['x-forwarded-for']), null);
});

test('parseCoordinate validates range and numeric-ness', () => {
  assert.equal(parseCoordinate('37.7749', -90, 90), 37.7749);
  assert.equal(parseCoordinate('120', -90, 90), null);
  assert.equal(parseCoordinate('not-a-number', -90, 90), null);
  assert.equal(parseCoordinate(null, -90, 90), null);
});

test('clampPct clamps to [0, 100] and rejects non-numbers', () => {
  assert.equal(clampPct(50), 50);
  assert.equal(clampPct(-10), 0);
  assert.equal(clampPct(150), 100);
  assert.equal(clampPct('50'), null);
  assert.equal(clampPct(NaN), null);
});

test('clampInt rejects non-positive/non-finite values and clamps to MAX_SCREEN_SIZE', () => {
  assert.equal(clampInt(1920), 1920);
  assert.equal(clampInt(0), null);
  assert.equal(clampInt(-5), null);
  assert.equal(clampInt(Infinity), null);
  assert.equal(clampInt(50_000), 10_000);
  assert.equal(clampInt(1920.6), 1921);
});

test('getGeoInfo reads Vercel headers, falling back to Cloudflare for country', () => {
  const vercel = new Headers({
    'x-vercel-ip-country': 'US',
    'x-vercel-ip-country-region': 'CA',
    'x-vercel-ip-city': 'San Francisco',
    'x-vercel-ip-latitude': '37.7749',
    'x-vercel-ip-longitude': '-122.4194',
  });
  assert.deepEqual(getGeoInfo(vercel), {
    country: 'US',
    region: 'CA',
    city: 'San Francisco',
    latitude: 37.7749,
    longitude: -122.4194,
  });

  const cloudflareOnly = new Headers({ 'cf-ipcountry': 'DE' });
  const geo = getGeoInfo(cloudflareOnly);
  assert.equal(geo.country, 'DE');
  assert.equal(geo.latitude, null);
});

test('parseUserAgent identifies common device/browser/OS combinations', () => {
  const chromeMac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
  assert.deepEqual(parseUserAgent(chromeMac), { deviceType: 'desktop', browser: 'Chrome', os: 'macOS' });

  const safariIphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  assert.deepEqual(parseUserAgent(safariIphone), { deviceType: 'mobile', browser: 'Safari', os: 'iOS' });

  const firefoxWindows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0';
  assert.deepEqual(parseUserAgent(firefoxWindows), { deviceType: 'desktop', browser: 'Firefox', os: 'Windows' });

  const ipadSafari =
    'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  assert.equal(parseUserAgent(ipadSafari).deviceType, 'tablet');

  assert.deepEqual(parseUserAgent(null), { deviceType: null, browser: null, os: null });
});
