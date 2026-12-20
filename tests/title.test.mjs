// Tests for the scrolling tab title (docs/title.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleAt, nextStep, stepMs, fullTitle, SCROLL_MS, REST_MS } from '../docs/title.js';

// Everything shown in one trip around the loop, as [title, how long].
function round(name) {
  const seen = [];
  let at = 0;
  do { seen.push([titleAt(name, at), stepMs(name, at)]); at = nextStep(name, at); } while (at);
  return seen;
}
const NAMES = ['Off', 'Busy', 'In a meeting', 'Do not disturb', '🎥 On air', 'a'];
const count = s => [...s.replaceAll(' ', '')].sort().join('');

test('it goes around one letter at a time, resting on the status and on the site', () => {
  const seen = round('Off');
  assert.deepEqual(seen.slice(0, 5).map(x => x[0]), ['Off · iamwork.ing ·', 'ff · iamwork.ing · O', 'f · iamwork.ing · Of', '· iamwork.ing · Off', 'iamwork.ing · Off ·']);
  assert.equal(seen.at(-1)[0], '· Off · iamwork.ing');
  assert.deepEqual(seen.filter(x => x[1] !== SCROLL_MS), [['Off · iamwork.ing ·', REST_MS.status], ['iamwork.ing · Off ·', REST_MS.site]]);
});
test('every letter is there exactly once, so the title keeps its size', () => {
  for (const name of NAMES) {
    const all = round(name).map(x => x[0]), longest = Math.max(...all.map(t => t.length));
    for (const t of all) {
      assert.equal(count(t), count(all[0]), t);
      assert.ok(longest - t.length <= 1, t);      // a trimmed space at the end, which nobody sees
      assert.ok([...t].length > 13, t);           // longer than a tab shows
    }
  }
});
test('no step repeats or starts with a space, and emoji are never taken apart', () => {
  for (const name of [...NAMES, '🇨🇦 Off', '👩‍👩‍👧 Home']) {
    const all = round(name).map(x => x[0]);
    assert.equal(new Set(all).size, all.length);
    const emoji = name.match(/^[^\w ]+/)?.[0];
    for (const t of all) assert.ok(t.isWellFormed() && t === t.trim() && (!emoji || t.includes(emoji)), t);
  }
});
test('without a status it is only the site', () => {
  assert.equal(fullTitle(''), 'iamwork.ing');
  assert.equal(fullTitle('Busy'), 'Busy · iamwork.ing');
});
