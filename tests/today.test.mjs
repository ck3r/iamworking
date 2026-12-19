// Tests for the web app's day history (docs/today.js) and color pane logic (docs/colors.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { STATUSES, sanitizeChosen, isValidCmd } from '../docs/core.js';
import { COLORS, colorStatus } from '../docs/colors.js';
import { slices } from '../docs/wheel.js';
import { addEntry, cleanDay, totals, duration, blocks, cleanWorkday, WORKDAY, cleanZone, wallTime, startOfDay } from '../docs/today.js';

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
  test('the day is sixteen blocks of 90 minutes, including one at 9:00', () => {
    const grid = blocks(day, at(11, 12));
    assert.equal(grid.length, 16);
    assert.deepEqual([6, 7, 8].map(i => `${new Date(grid[i].t).getHours()}:${new Date(grid[i].t).getMinutes()}`), ['9:0', '10:30', '12:0']);
    for (const b of grid) assert.equal(b.slots.length, 18);
  });
  test('a workday from 7:30 to 5:30 is seven blocks, the last one an hour', () => {
    const grid = blocks(day, at(11, 12), { start: 450, end: 1050 });
    assert.deepEqual(grid.map(b => b.slots.length), [18, 18, 18, 18, 18, 18, 12]);
    assert.equal(grid[0].t, at(7, 30));
    assert.equal(grid.flatMap(b => b.slots).at(-1).t, at(17, 25));
    for (const [h, m, n] of [[7, 29, 0], [7, 30, 1], [17, 29, 1], [17, 30, 0]]) {
      assert.equal(blocks([], at(h, m), { start: 450, end: 1050 }).filter(b => b.isNow).length, n);
    }
  });
  test('workday hours fall back to the default unless they are usable', () => {
    assert.deepEqual(cleanWorkday(null), WORKDAY);
    assert.deepEqual(cleanWorkday({ on: false, start: 480, end: 1440 }), { on: false, start: 480, end: 1440 });
    for (const bad of [{ start: 600, end: 600 }, { start: 605, end: 900 }, { start: -30, end: 900 }, { start: 0, end: 1470 }, { start: '450', end: 900 }]) {
      assert.deepEqual(cleanWorkday(bad), WORKDAY);
    }
  });
  test('exactly one block and one slot are current, at any time of day', () => {
    for (const [h, m, i] of [[0, 0, 0], [10, 29, 6], [10, 30, 7], [23, 59, 15]]) {
      const grid = blocks([], at(h, m));
      assert.deepEqual(grid.flatMap((b, j) => (b.isNow ? [j] : [])), [i]);
      assert.equal(grid.flatMap(b => b.slots).filter(s => s.isNow).length, 1);
    }
  });
  test('a slot shows its last status, and nothing before the first or after now', () => {
    const grid = blocks(day, at(11, 12));
    assert.equal(grid[6].slots[11].entry.name, 'Available');    // 9:55
    assert.equal(grid[6].slots[12].entry.name, 'In a meeting'); // 10:00
    assert.equal(grid[7].slots[8].isNow, true);                 // 11:10
    assert.deepEqual([grid[7].slots[9].entry, grid[7].slots[9].later], [null, true]);
    assert.equal(grid[5].slots[17].entry, null);                // 8:55, before the first
  });
});

describe('color pane', () => {
  test('a color that already means a status gives that status', () => {
    assert.equal(colorStatus('#FF0000', false, STATUSES).id, 'busy');
    assert.equal(colorStatus('#FF0000', true, STATUSES).id, 'dnd');
    assert.equal(colorStatus('#00FF00', false, STATUSES).id, 'available');
    assert.equal(colorStatus('#FF6600', true, STATUSES).id, 'yellow');
  });
  test('other colors are custom, valid, and survive being saved', () => {
    assert.equal(colorStatus('#00FF66', true, STATUSES).name, 'Blinking teal');
    assert.equal(colorStatus('#12AB34', false, STATUSES).name, 'Solid #12AB34');
    for (const { hex } of COLORS) for (const blink of [true, false]) {
      const s = colorStatus(hex, blink, STATUSES);
      assert.ok(isValidCmd(s.cmd));
      assert.deepEqual(sanitizeChosen(s), s);
    }
  });
});

describe('wheel', () => {
  const list = (...mins) => mins.map((m, i) => ({ name: `s${i}`, cmd: '#FF0000', ms: m * 60_000 }));
  const sizes = l => slices(l).map(s => s.to - s.from);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  test('slices fill the wheel in proportion to time', () => {
    const s = sizes(list(60, 30, 30));
    near(s[0], .5); near(s[1], .25); near(s[2], .25);
  });
  test('a very short status still gets a visible slice, and the wheel stays full', () => {
    for (const l of [list(480, 0), list(300, 100, .1, .1), list(0, 0), list(0), list(...Array(100).fill(1), 0)]) {
      const s = sizes(l);
      near(s.reduce((a, b) => a + b, 0), 1);
      assert.ok(s.every(x => x >= Math.min(.018, .5 / l.length) * .5 && x <= 1 + 1e-9));
    }
  });
});

describe('time zones', () => {
  const utc = (...a) => Date.UTC(...a);
  const dayAndNight = { start: 0, end: 1440 };
  test('the date and time are those of the zone', () => {
    const t = utc(2026, 11, 18, 23, 30);
    assert.deepEqual(wallTime(t, 'Asia/Tokyo'), { year: 2026, month: 12, day: 19, minute: 510 });
    assert.deepEqual(wallTime(t, 'America/Denver'), { year: 2026, month: 12, day: 18, minute: 990 });
    assert.equal(wallTime(utc(2026, 0, 1), 'UTC').minute, 0);
  });
  test('the day starts at midnight in the zone', () => {
    const t = utc(2026, 11, 18, 23, 30);
    assert.equal(startOfDay(t, 'Asia/Tokyo'), utc(2026, 11, 18, 15));
    assert.equal(startOfDay(t, 'Asia/Kathmandu'), utc(2026, 11, 18, 18, 15));
    const saved = [{ t: utc(2026, 11, 18, 14), name: 'Away', cmd: '#FF0066' }, { t: utc(2026, 11, 18, 16), name: 'Available', cmd: '#00FF00' }];
    assert.deepEqual(cleanDay(saved, t, 'Asia/Tokyo').map(x => x.name), ['Available']);
    assert.equal(cleanDay(saved, t, 'UTC').length, 2);
  });
  test('a workday starts at that time in the zone', () => {
    const grid = blocks([], utc(2026, 11, 18, 23, 30), WORKDAY, 'Asia/Tokyo');
    assert.equal(grid[0].t, utc(2026, 11, 18, 22, 30));
    assert.deepEqual(grid.map(b => b.isNow), [true, false, false, false, false, false, false]);
  });
  test('days when the clocks change keep the right times, and one slot is current', () => {
    const tz = 'America/New_York';
    const spring = blocks([], utc(2026, 2, 8, 16), dayAndNight, tz);   // noon, clocks went forward at 2:00
    assert.deepEqual([spring[0].t, spring[6].t], [utc(2026, 2, 8, 5), utc(2026, 2, 8, 13)]);
    const autumn = blocks([], utc(2026, 10, 1, 17), dayAndNight, tz);  // noon, clocks went back at 2:00
    assert.deepEqual([autumn[0].t, autumn[6].t], [utc(2026, 10, 1, 4), utc(2026, 10, 1, 14)]);
    for (const day of [utc(2026, 2, 8, 5), utc(2026, 10, 1, 4)]) {
      for (let m = 0; m < 1380; m += 7) {
        assert.equal(blocks([], day + m * 60_000, dayAndNight, tz).flatMap(b => b.slots).filter(s => s.isNow).length, 1);
      }
    }
  });
  test('an unknown zone means the computer\'s own', () => {
    assert.equal(cleanZone('Europe/Paris'), 'Europe/Paris');
    for (const v of [null, '', 5, {}, 'Mars/Olympus']) assert.equal(cleanZone(v), undefined);
  });
});
