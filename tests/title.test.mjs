// Tests for the scrolling tab title (docs/title.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleText, nextState, fullTitle } from '../docs/title.js';

const start = { front: 'status', out: null };
// Everything shown from one rest to the one after next. `change` is { step, name } for a new status.
function round(name, change) {
  const seen = [];
  let s = start, rests = 0;
  for (let i = 0; rests < 3; i++) {
    if (change && i === change.step) name = change.name;
    seen.push((s.out ? '' : '|') + titleText(s, name));
    if (!s.out) rests++;
    s = nextState(s, name);
  }
  return seen;
}

test('it rests on the whole title, scrolls the status off with its dot, rests on the site, and comes around', () => {
  const seen = round('Off');
  assert.deepEqual(seen.slice(0, 5), ['|Off · iamwork.ing', 'ff · iamwork.ing · Off', 'f · iamwork.ing · Off', '· iamwork.ing · Off', '|iamwork.ing · Off']);
  assert.deepEqual(seen.slice(5, 7), ['amwork.ing · Off · iamwork.ing', 'mwork.ing · Off · iamwork.ing']);
  assert.equal(seen.at(-1), '|Off · iamwork.ing');
});
test('a new status slips in behind what is scrolling off', () => {
  assert.deepEqual(round('Off', { step: 2, name: 'Busy' }).slice(1, 5), ['ff · iamwork.ing · Off', 'f · iamwork.ing · Busy', '· iamwork.ing · Busy', '|iamwork.ing · Busy']);
});
test('a new status is swapped in place while resting', () => {
  assert.equal(titleText(start, 'Busy'), 'Busy · iamwork.ing');
  assert.equal(titleText({ front: 'site', out: null }, 'Busy'), 'iamwork.ing · Busy');
});
test('no step repeats or starts with a space, and emoji are never cut in half', () => {
  for (const name of ['In a meeting', '🎥 On air', 'a']) {
    const seen = round(name);
    seen.forEach((t, i) => {
      assert.ok(t.isWellFormed() && !t.startsWith(' '), t);
      assert.notEqual(t, seen[i - 1]);
    });
  }
  assert.equal(fullTitle(''), 'iamwork.ing');
});
