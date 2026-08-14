const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isDoNotTrackEnabled } = require('../dist/dnt');

// Node has a built-in `navigator` global (no `window`), so tests mutate
// navigator.doNotTrack/msDoNotTrack directly and add/remove global.window
// to exercise the fallback chain, restoring everything afterward.
function withDnt(navValue, msValue, winValue, fn) {
  const hadWindow = 'window' in global;
  const prevWindow = global.window;
  try {
    if (navValue !== undefined) navigator.doNotTrack = navValue;
    else delete navigator.doNotTrack;
    if (msValue !== undefined) navigator.msDoNotTrack = msValue;
    else delete navigator.msDoNotTrack;
    if (winValue !== undefined) global.window = { doNotTrack: winValue };
    else if (hadWindow) delete global.window;
    fn();
  } finally {
    delete navigator.doNotTrack;
    delete navigator.msDoNotTrack;
    if (hadWindow) global.window = prevWindow;
    else delete global.window;
  }
}

test('returns false when no DNT signal is present anywhere', () => {
  withDnt(undefined, undefined, undefined, () => {
    assert.equal(isDoNotTrackEnabled(), false);
  });
});

test('returns true for navigator.doNotTrack = "1"', () => {
  withDnt('1', undefined, undefined, () => {
    assert.equal(isDoNotTrackEnabled(), true);
  });
});

test('is case-insensitive ("YES" matches)', () => {
  withDnt('YES', undefined, undefined, () => {
    assert.equal(isDoNotTrackEnabled(), true);
  });
});

test('returns false for navigator.doNotTrack = "0" (present but not an opt-in value)', () => {
  withDnt('0', undefined, undefined, () => {
    assert.equal(isDoNotTrackEnabled(), false);
  });
});

test('falls back to navigator.msDoNotTrack when doNotTrack is absent', () => {
  withDnt(undefined, '1', undefined, () => {
    assert.equal(isDoNotTrackEnabled(), true);
  });
});

test('falls back to window.doNotTrack when neither navigator field is set', () => {
  withDnt(undefined, undefined, '1', () => {
    assert.equal(isDoNotTrackEnabled(), true);
  });
});
