// Tests for the web app's day history (docs/today.js) and color pane logic (docs/colors.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { STATUSES, sanitizeChosen, isValidCmd } from '../docs/core.js';
import { COLORS, colorStatus } from '../docs/colors.js';
import { addEntry, cleanDay, totals, duration, blocks } from '../docs/today.js';

const at = (h, m = 0) => new Date(2026, 5, 10, h, m).getTime();
const status = id => STATUSES.find(s => s.id === id);

describe('today', () => {
  const day = [['available', 9], ['meeting', 10], ['available', 11]]
    .reduce((d, [id, h]) => addEntry(d, status(id), at(h)), []);

  test('a change is recorded once, however often it is sent', () => {
    assert.equal(day.length, 3);
    assert.equal(addEntry(day, status('available'), at(12)).length, 3);
  });
  test('time is added up per status', () => {
    assert.deepEqual(totals(day, at(12, 30)).map(x => [x.name, duration(x.ms)]),
      [['Available', '2 h 30 min'], ['In a meeting', '1 h']]);
    assert.equal(duration(20_000), 'under 1 min');
  });
  test('yesterday, the future and damaged entries are dropped', () => {
    const bad = [null, 7, { t: at(-5), name: 'x', cmd: '#FF0000' }, { t: at(23), name: 'x', cmd: '#FF0000' },
      { t: at(9), name: 'x', cmd: 'red' }, { t: at(9), name: 5, cmd: '#FF0000' }, { t: at(9), name: 'x'.repeat(200), cmd: '#FF0000' }];
    assert.deepEqual(cleanDay(bad, at(12)), []);
    for (const v of [null, {}, 'x']) assert.deepEqual(cleanDay(v, at(12)), []);
  });
  test('blocks are 90 minutes of five-minute slots, from 9:00 to 18:00', () => {
    const grid = blocks(day, at(11, 12));
    assert.deepEqual(grid.map(b => `${new Date(b.t).getHours()}:${new Date(b.t).getMinutes()}`),
      ['9:0', '10:30', '12:0', '13:30', '15:0', '16:30']);
    for (const b of grid) assert.equal(b.slots.length, 18);
  });
  test('a slot shows its last status, and nothing before the first or after now', () => {
    const grid = blocks(day, at(11, 12));
    assert.equal(grid[0].slots[11].entry.name, 'Available');    // 9:55
    assert.equal(grid[0].slots[12].entry.name, 'In a meeting'); // 10:00
    assert.equal(grid[1].slots[8].isNow, true);                 // 11:10
    assert.deepEqual([grid[1].slots[9].entry, grid[1].slots[9].later], [null, true]);
    assert.equal(blocks([{ ...day[0], t: at(9, 30) }], at(10))[0].slots[0].entry, null);
  });
  test('early and late work widens the day, up to the whole of it', () => {
    assert.equal(new Date(blocks([], at(5))[0].t).getHours(), 4);
    assert.equal(blocks([], at(0)).length, 12);
    assert.equal(blocks([{ ...day[0], t: at(0) }], at(23, 59)).length, 16);
  });
});

describe('color pane', () => {
  test('a color that already means a status gives that status', () => {
    assert.equal(colorStatus('#FF0000', false).id, 'busy');
    assert.equal(colorStatus('#FF0000', true).id, 'dnd');
    assert.equal(colorStatus('#00FF00', false).id, 'available');
    assert.equal(colorStatus('#FF6600', true).id, 'yellow');
  });
  test('other colors are custom, valid, and survive being saved', () => {
    assert.equal(colorStatus('#00FF66', true).name, 'Blinking teal');
    assert.equal(colorStatus('#12AB34', false).name, 'Solid #12AB34');
    for (const { hex } of COLORS) for (const blink of [true, false]) {
      const s = colorStatus(hex, blink);
      assert.ok(isValidCmd(s.cmd));
      assert.deepEqual(sanitizeChosen(s), s);
    }
  });
});
