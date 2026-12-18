// Today's statuses: when each was chosen on this page. Kept in this browser only, and only
// until the day ends. No DOM here, so it can be tested on its own.
import { isValidCmd, MAX_NAME } from './core.js';

const MAX_ENTRIES = 500;

export const startOfDay = t => new Date(t).setHours(0, 0, 0, 0);

// Entries are { t, name, cmd }, oldest first. Anything malformed, from another day or from the
// future is dropped.
export function cleanDay(saved, now) {
  if (!Array.isArray(saved)) return [];
  const from = startOfDay(now);
  return saved
    .filter(x => x && Number.isFinite(x.t) && x.t >= from && x.t <= now
      && typeof x.name === 'string' && x.name.length <= MAX_NAME && isValidCmd(x.cmd))
    .sort((a, b) => a.t - b.t)
    .slice(-MAX_ENTRIES);
}

// Add a status, unless it's the one already showing.
export function addEntry(saved, status, now) {
  const day = cleanDay(saved, now);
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

// The day in 90-minute blocks, counted from 9:00: 18 slots of five minutes each, with the last
// status in each slot, or null for none. The page shows a block as three columns of six, so time
// runs down and every column is half an hour. Covers at least 9:00 to 18:00, and more if the day
// started earlier or runs later.
const SLOTS = 18;
const BLOCK_MIN = SLOTS * 5;
const BASE_MIN = 9 * 60;

export function blocks(day, now) {
  const d = new Date(now);
  const at = min => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min).getTime();
  const blockOf = t => Math.floor((new Date(t).getHours() * 60 + new Date(t).getMinutes() - BASE_MIN) / BLOCK_MIN);
  const first = Math.min(0, blockOf(now), day.length ? blockOf(day[0].t) : 0);
  const last = Math.max(5, blockOf(now));
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const start = BASE_MIN + (first + i) * BLOCK_MIN;
    return {
      t: at(start),
      slots: Array.from({ length: SLOTS }, (_, k) => {
        const t = at(start + k * 5), end = at(start + k * 5 + 5);
        return {
          t,
          isNow: now >= t && now < end,
          later: t > now,
          entry: t > now ? null : day.findLast(x => x.t < end) || null,
        };
      }),
    };
  });
}
