// Tests for planned days (docs/plan.js): painting, following a plan, and sharing one as a link.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { STATUSES, pulseCmd } from '../docs/core.js';
import { blocks } from '../docs/today.js';
import {
  addDays, parseDay, nextWorkday, cleanPlan, cleanPlans, paint, addBuffers, addFocus, plannedAt, nextPlanned, plannedTotals, follow, planToLink, planFromLink,
} from '../docs/plan.js';

const st = id => { const { name, cmd } = STATUSES.find(s => s.id === id); return { id, name, cmd }; };
const brief = plan => plan.map(p => `${p.from}-${p.to} ${p.id}`);
const DAY = '2026-12-18';

describe('days', () => {
  test('days are counted across months, years and leap days', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29');
    assert.equal(nextWorkday('2026-12-18'), '2026-12-21');   // a Friday
    assert.equal(nextWorkday('2026-12-16'), '2026-12-17');
    for (const bad of ['2026-02-30', '2026-13-01', '26-1-1', '', null, '__proto__']) assert.equal(parseDay(bad), null);
  });
});

describe('painting', () => {
  const day = paint(paint([], 540, 660, st('available')), 570, 600, st('meeting'));
  test('painting over part of a stretch splits it, and the same status joins up', () => {
    assert.deepEqual(brief(day), ['540-570 available', '570-600 meeting', '600-660 available']);
    assert.deepEqual(brief(paint(day, 570, 600, st('available'))), ['540-660 available']);
  });
  test('erasing leaves a gap, and the edges of the day hold', () => {
    assert.deepEqual(brief(paint(day, 550, 650, null)), ['540-550 available', '650-660 available']);
    assert.deepEqual(brief(paint([], -30, 5000, st('off'))), ['0-1440 off']);
  });
  test('buffers fill only free time either side of the meeting', () => {
    const plan = paint(paint([], 600, 630, st('meeting')), 595, 600, st('dnd'));
    assert.deepEqual(brief(addBuffers(plan, 600, st('busy'), { before: true, after: true })), ['590-595 busy', '595-600 dnd', '600-630 meeting', '630-640 busy']);
    assert.deepEqual(brief(addBuffers(plan, 600, st('busy'), { after: true })), ['595-600 dnd', '600-630 meeting', '630-640 busy']);
    assert.deepEqual(brief(addBuffers([...paint([], 0, 30, st('meeting'))], 0, st('busy'), { before: true })), ['0-30 meeting']);
  });
  test('focus time is three rounds of 25 and 5 minutes, cut off at midnight', () => {
    const { plan, to } = addFocus([], 542, st('dnd'), st('available'));
    assert.deepEqual(brief(plan), ['540-565 dnd', '565-570 available', '570-595 dnd', '595-600 available', '600-625 dnd', '625-630 available']);
    assert.equal(to, 630);
    assert.equal(addFocus([], 1400, st('dnd'), st('available')).to, 1440);
  });
  test('saved plans are checked, and past days are dropped', () => {
    const ok = { from: 540, to: 600, ...st('dnd') };
    const bad = [null, 5, { ...ok, from: 541 }, { ...ok, to: 540 }, { ...ok, to: 1500 }, { ...ok, id: 'custom', cmd: 'red' }, { ...ok, name: 5 }, { ...ok, name: 'x'.repeat(200) }];
    assert.deepEqual(brief(cleanPlan([...bad, ok])), ['540-600 dnd']);
    assert.deepEqual(Object.keys(cleanPlans({ '2026-12-17': [ok], [DAY]: [ok], '2026-12-19': [], '2030-01-01': [ok], junk: [ok] }, DAY)), [DAY]);
    for (const v of [null, [], 'x', 7]) assert.deepEqual(cleanPlans(v, DAY), {});
  });
  test('totals and what comes next', () => {
    assert.deepEqual(plannedTotals(day).map(x => [x.name, x.ms / 60_000]), [['Available', 90], ['In a meeting', 30]]);
    assert.equal(plannedAt(day, 599).id, 'meeting');
    assert.equal(plannedAt(day, 660), null);
    assert.equal(nextPlanned(day, 540).id, 'meeting');
  });
});

describe('the timeline', () => {
  test('shows the plan for later today, and all of a day that is still to come', () => {
    const plan = paint([], 540, 720, st('meeting'));
    const now = new Date(2026, 11, 18, 10, 2).getTime();
    const today = blocks([], now, undefined, undefined, { plan }).flatMap(b => b.slots);
    assert.equal(today.find(s => s.min === 595).planned, null);
    assert.equal(today.find(s => s.min === 600).planned, null);   // now: the light itself says
    assert.equal(today.find(s => s.min === 605).planned.id, 'meeting');
    const next = blocks([], now, undefined, undefined, { plan, date: { year: 2026, month: 12, day: 19 } });
    const slots = next.flatMap(b => b.slots);
    assert.equal(slots.filter(s => s.planned).length, 36);
    assert.ok(slots.every(s => s.later && !s.isNow) && next.every(b => !b.isNow));
    assert.equal(slots.find(s => s.min === 540).t, new Date(2026, 11, 19, 9).getTime());
  });
});

describe('following a plan', () => {
  const plan = paint(paint([], 600, 630, st('meeting')), 630, 660, st('dnd'));
  // Walk through the day as the page would, and note every change.
  function walk(p, from, to, chosen, byHand = {}) {
    let state = null;
    const seen = [];
    for (let m = from; m < to; m++) {
      if (byHand[m]) chosen = byHand[m];
      const r = follow(p, DAY, m, chosen, state);
      state = r.state && JSON.parse(JSON.stringify(r.state));
      if (r.set) { chosen = r.set; seen.push(`${m} ${chosen.id}`); }
    }
    return seen;
  }
  test('each stretch starts once, and the light then goes back to what it showed', () => {
    assert.deepEqual(walk(plan, 580, 700, st('available')), ['600 meeting', '630 dnd', '660 available']);
  });
  test('a status set by hand stays until the next planned change, or for good after the last', () => {
    assert.deepEqual(walk(plan, 580, 700, st('available'), { 610: st('away') }), ['600 meeting', '630 dnd', '660 away']);
    assert.deepEqual(walk(plan, 580, 700, st('available'), { 640: st('away') }), ['600 meeting', '630 dnd']);
  });
  test('opening the page halfway starts the current stretch, and nothing happens without a plan', () => {
    assert.deepEqual(walk(plan, 615, 620, st('available')), ['615 meeting']);
    assert.deepEqual(walk([], 0, 1440, st('available')), []);
    assert.deepEqual(walk(plan, 580, 700, null), ['600 meeting', '630 dnd']);
  });
  test('making the current stretch longer or starting it earlier does not start it again', () => {
    const { state } = follow(plan, DAY, 605, st('available'), null);
    const longer = paint(plan, 590, 645, st('meeting'));
    const r = follow(longer, DAY, 606, st('away'), state);
    assert.equal(r.set, null);
    assert.equal(r.state.to, 645);
  });
  test('damaged saved state is ignored', () => {
    for (const bad of [5, 'x', {}, { id: 7 }, { id: 'x' }]) assert.equal(follow([], DAY, 600, st('busy'), bad).set, null);
  });
});

describe('links', () => {
  const own = { id: 'my-12345678', name: 'On air ~ 1.5 (é)', cmd: pulseCmd('#FF8800') };
  const plan = paint(paint([], 540, 630, st('dnd')), 1380, 1440, own);
  test('a plan survives being a link, and your own statuses carry their name and color', () => {
    const link = planToLink(DAY, plan);
    assert.match(link, /^#plan=2026-12-18~0900-1030\.dnd~2300-2400\.ff8800b\.[\w%-]+$/);
    const back = planFromLink(new URL(`https://iamwork.ing/${link}`).hash);
    assert.equal(back.key, DAY);
    assert.deepEqual(back.plan, plan.map(p => (p.id === 'dnd' ? p : { ...p, id: 'custom' })));
  });
  test('damaged or hostile links give nothing, or only their usable parts', () => {
    for (const bad of ['', '#plan', '#plan=', '#plan=2026-12-18', '#plan=x~y', '#plan=2026-12-18~0900-0800.dnd', '#plan=2026-12-18~0900-1000.nope',
      '#plan=2026-12-18~0900-1000.000000.Dark', '#plan=2026-12-18~0900-1000.ff0000.%E0%A4%A', `#plan=2026-12-18~0900-1000.ff0000.${'x'.repeat(300)}`,
      '#plan=2026-12-18~0900-1000.dnd' + '~0900-1000.dnd'.repeat(2000)]) assert.equal(planFromLink(bad), null, bad.slice(0, 60));
    assert.deepEqual(brief(planFromLink('#plan=junk~0900-1000.dnd~1005-1007.dnd').plan), ['540-600 dnd']);
    assert.equal(planFromLink('#plan=junk~0900-1000.dnd').key, null);
  });
});
