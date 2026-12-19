// Tests for the animated tab title (docs/title.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleSteps, fullTitle } from '../docs/title.js';

const texts = (from, to) => titleSteps(from, to, () => 0).map(s => s.text);

test('the old name folds away, the new one unfurls, and it rests on the plain title', () => {
  assert.deepEqual(texts('Off', 'Busy'), [
    '▐ff · iamwork.ing', '▐f · iamwork.ing', '▐iamwork.ing',
    '▐y · iamwork.ing', '▐sy · iamwork.ing', '▐usy · iamwork.ing', '▐Busy · iamwork.ing', 'Busy · iamwork.ing',
  ]);
});
test('the site name is there the whole time, with or without a status', () => {
  for (const t of [...texts('In a meeting', 'Recording a video'), ...texts('Busy', ''), ...texts('', 'Off')]) assert.ok(t.endsWith('iamwork.ing'), t);
  assert.equal(texts('Busy', '').at(-1), 'iamwork.ing');
  assert.deepEqual(texts('', ''), [fullTitle('')]);
});
test('emoji are never cut in half, and the longest name is done within a few seconds', () => {
  assert.ok(texts('', '🎥 On').includes('▐🎥 On · iamwork.ing'));
  for (const t of texts('🎥', '🎧')) assert.ok(t.isWellFormed());
  const slowest = titleSteps('x'.repeat(24), 'a b '.repeat(6), () => 1).reduce((ms, s) => ms + s.ms, 0);
  assert.ok(slowest < 7000, String(slowest));
});
