const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  BANNER_WORD,
  GLYPHS,
  composeWord,
  composeBanner,
  shouldAnimateBanner,
} = require('../dist/cli/banner');

test('every lantern letter has a 5x5 glyph', () => {
  for (const ch of BANNER_WORD) {
    assert.ok(GLYPHS[ch], `missing glyph for ${ch}`);
    assert.equal(GLYPHS[ch].length, 5);
    for (const row of GLYPHS[ch]) assert.equal(row.length, 5);
  }
});

test('composeWord reveals one letter at a time and keeps rows aligned', () => {
  assert.deepEqual(composeWord('lantern', 0), ['', '', '', '', '']);
  const one = composeWord('lantern', 1);
  assert.deepEqual(one, GLYPHS.l.slice());
  const full = composeWord('lantern', 7);
  assert.equal(full.length, 5);
  const width = full[0].length;
  for (const row of full) assert.equal(row.length, width);
  assert.ok(width > 30);
});

test('composeBanner prefixes a lamp and is always 5 rows', () => {
  const lamp = ['  *  ', ' /¯\\ ', ' |•| ', ' |_| ', '  |  '];
  const rows = composeBanner(7, lamp);
  assert.equal(rows.length, 5);
  assert.ok(rows[0].startsWith('  *  '));
});

test('shouldAnimateBanner honors --no-banner, LANTERN_NO_BANNER, and CI', () => {
  assert.equal(shouldAnimateBanner({ banner: false }), false);
  const prevBanner = process.env.LANTERN_NO_BANNER;
  const prevCi = process.env.CI;
  try {
    process.env.LANTERN_NO_BANNER = '1';
    delete process.env.CI;
    assert.equal(shouldAnimateBanner({}), false);
    delete process.env.LANTERN_NO_BANNER;
    process.env.CI = '1';
    assert.equal(shouldAnimateBanner({}), false);
  } finally {
    if (prevBanner === undefined) delete process.env.LANTERN_NO_BANNER;
    else process.env.LANTERN_NO_BANNER = prevBanner;
    if (prevCi === undefined) delete process.env.CI;
    else process.env.CI = prevCi;
  }
});
