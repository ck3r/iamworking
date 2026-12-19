// Today's statuses: when each was chosen on this page. Kept in this browser only, and only
// until the day ends. No DOM here, so it can be tested on its own.
import { isValidCmd, MAX_NAME } from './core.js';

const MAX_ENTRIES = 500;

// ---- time zones: `zone` is a name such as 'Asia/Tokyo', or undefined for the computer's own ----
export function cleanZone(v) {
  if (typeof v !== 'string' || !v) return undefined;
  try { new Intl.DateTimeFormat('en', { timeZone: v }); return v; } catch { return undefined; }
}

const formats = new Map();
// What a wall clock and calendar there show at a moment: { year, month (from 1), day, minute (of the day) }.
export function wallTime(t, zone) {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    formats.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(t).map(x => [x.type, Number(x.value)]));
  return { year: p.year, month: p.month, day: p.day, minute: p.hour * 60 + p.minute };
}

// The moment of a given minute of the day that `now` falls on there.
function dayClock(now, zone, d = wallTime(now, zone)) {
  const asUTC = min => Date.UTC(d.year, d.month - 1, d.day, 0, min);
  const offset = t => {
    const w = wallTime(t, zone);
    return Date.UTC(w.year, w.month - 1, w.day, 0, w.minute) - Math.floor(t / 60_000) * 60_000;
  };
  const exact = min => { const t = asUTC(min); return t - offset(t - offset(t)); };
  const first = exact(0);
  const changes = exact(24 * 60) - first !== 24 * 60 * 60_000;   // clocks go forward or back that day
  return min => (changes ? exact(min) : first + min * 60_000);
}

export const startOfDay = (t, zone) => dayClock(t, zone)(0);

// Entries are { t, name, cmd }, oldest first. Anything malformed, from another day or from the
// future is dropped.
export function cleanDay(saved, now, zone) {
  if (!Array.isArray(saved)) return [];
  const from = startOfDay(now, zone);
  return saved
    .filter(x => x && Number.isFinite(x.t) && x.t >= from && x.t <= now
      && typeof x.name === 'string' && x.name.length <= MAX_NAME && isValidCmd(x.cmd))
    .sort((a, b) => a.t - b.t)
    .slice(-MAX_ENTRIES);
}

// Add a status, unless it's the one already showing.
export function addEntry(saved, status, now, zone) {
  const day = cleanDay(saved, now, zone);
  const last = day.at(-1);
  if (last && last.cmd === status.cmd && last.name === status.name) return day;
  return [...day, { t: now, name: status.name, cmd: status.cmd }].slice(-MAX_ENTRIES);
}

// Time spent in each status so far, longest first.
export function totals(day, now) {
  const sum = new Map();
  day.forEach((x, i) => {
    const ms = (day[i + 1]?.t ?? now) - x.t;
    const have = sum.get(x.name);
    if (have) have.ms += ms; else sum.set(x.name, { name: x.name, cmd: x.cmd, ms });
  });
  return [...sum.values()].sort((a, b) => b.ms - a.ms);
}

export function duration(ms) {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return 'under 1 min';
  return [m >= 60 && `${Math.floor(m / 60)} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(' ');
}

// Working hours in minutes after midnight, in half-hour steps so that every column stays whole.
// Anything unusable in storage falls back to the default.
export const WORKDAY = { on: true, start: 7 * 60 + 30, end: 17 * 60 + 30 };
export function cleanWorkday(v) {
  const ok = v && [v.start, v.end].every(m => Number.isInteger(m) && m % 30 === 0) && v.start >= 0 && v.start < v.end && v.end <= 24 * 60;
  return { on: v?.on !== false, start: ok ? v.start : WORKDAY.start, end: ok ? v.end : WORKDAY.end };
}

// The day in 90-minute blocks from `start` to `end`, all of it unless told otherwise. A block is
// 18 slots of five minutes each, with the last status in each slot, or null for none. The page
// shows a block as three columns of six, so time runs down and every column is half an hour.
// Slots still to come carry what's planned for them. Given a `date` after today, all of them are.
const SLOTS = 18;
const BLOCK_MIN = SLOTS * 5;

export function blocks(day, now, { start: first, end: last } = { start: 0, end: 24 * 60 }, zone, { plan = [], date } = {}) {
  const at = dayClock(now, zone, date);
  const minute = date ? -1 : wallTime(now, zone).minute;
  return Array.from({ length: Math.ceil((last - first) / BLOCK_MIN) }, (_, i) => {
    const start = first + i * BLOCK_MIN;
    const stop = Math.min(start + BLOCK_MIN, last);   // the last block can be shorter
    return {
      t: at(start),
      isNow: minute >= start && minute < stop,
      slots: Array.from({ length: (stop - start) / 5 }, (_, k) => {
        const from = start + k * 5, later = from > minute;
        const end = at(from + 5);
        return {
          t: at(from),
          min: from,
          isNow: !later && minute < from + 5,
          later,
          entry: later ? null : day.findLast(x => x.t < end) || null,
          planned: (later && plan.find(p => from >= p.from && from < p.to)) || null,
        };
      }),
    };
  });
}
