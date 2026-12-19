// Planned days: what you mean to show, and when. A plan is a list of { from, to, id, name, cmd },
// in minutes after midnight and steps of five, in order and never overlapping. Plans are kept in this
// browser until their day is over. A link can carry one, after the #, which browsers never send to a
// server. No DOM here, so it can be tested on its own.
import { STATUSES, MAX_NAME, isValidCmd, parseCmd, pulseCmd, sanitizeChosen } from './core.js';
import { isOwn, isOwnCmd } from './statuses.js';

export const STEP = 5;
export const DAY = 24 * 60;
export const MAX_AHEAD = 60;      // days
const SLOTS = DAY / STEP;
const MAX_LINK = 12_000;          // characters: more than any real day needs

// ---- days, as '2026-12-18' ----
export const dayKey = ({ year, month, day }) => [String(year).padStart(4, '0'), ...[month, day].map(n => String(n).padStart(2, '0'))].join('-');
export function parseDay(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const [year, month, day] = m.slice(1).map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  return year > 1999 && d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? { year, month, day } : null;
}
const utc = key => { const d = parseDay(key); return new Date(Date.UTC(d.year, d.month - 1, d.day)); };
export function addDays(key, n) {
  const d = utc(key);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dayText = (key, options) => utc(key).toLocaleDateString([], { ...options, timeZone: 'UTC' });
// The next weekday, for planning ahead at the end of a Friday.
export function nextWorkday(key) {
  let next = addDays(key, 1);
  while ([0, 6].includes(utc(next).getUTCDay())) next = addDays(next, 1);
  return next;
}

// ---- plans ----
const same = (a, b) => a === b || (!!a && !!b && a.name === b.name && a.cmd === b.cmd);
function toSlots(plan) {
  const slots = Array(SLOTS).fill(null);
  for (const p of plan) slots.fill({ id: p.id, name: p.name, cmd: p.cmd }, p.from / STEP, p.to / STEP);
  return slots;
}
function fromSlots(slots) {
  const plan = [];
  slots.forEach((s, i) => {
    const last = plan.at(-1);
    if (!s) return;
    if (last && last.to === i * STEP && same(last, s)) last.to += STEP;
    else plan.push({ from: i * STEP, to: (i + 1) * STEP, ...s });
  });
  return plan;
}
const isStep = m => Number.isInteger(m) && m % STEP === 0 && m >= 0 && m <= DAY;

// Only trust saved or shared plans that still look like something this app would have made.
export function cleanPlan(v) {
  const slots = Array(SLOTS).fill(null);
  for (const p of Array.isArray(v) ? v.slice(0, SLOTS) : []) {
    if (!p || !isStep(p.from) || !isStep(p.to) || p.from >= p.to) continue;
    if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > MAX_NAME || !isValidCmd(p.cmd)) continue;
    const s = sanitizeChosen(p) || { id: isOwn(p.id) ? p.id : 'custom', name: p.name, cmd: p.cmd };
    slots.fill(s, p.from / STEP, p.to / STEP);
  }
  return fromSlots(slots);
}
// Every saved plan from `today` on.
export function cleanPlans(v, today) {
  const out = {}, last = addDays(today, MAX_AHEAD);
  for (const [key, plan] of Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {})) {
    if (!parseDay(key) || key < today || key > last) continue;
    const p = cleanPlan(plan);
    if (p.length) out[key] = p;
  }
  return out;
}

// Put a status (or null, to erase) on part of a day. With `free`, only where nothing is planned yet.
export function paint(plan, from, to, status, { free = false } = {}) {
  const slots = toSlots(plan);
  const s = status && { id: status.id, name: status.name, cmd: status.cmd };
  for (let i = Math.max(0, Math.floor(from / STEP)); i < Math.min(SLOTS, Math.ceil(to / STEP)); i++) {
    if (!free || !slots[i]) slots[i] = s;
  }
  return fromSlots(slots);
}

// Time to get ready before a meeting and to wind down after it, where nothing else is planned.
export const BUFFER = 10;
export function addBuffers(plan, at, status, { before, after }) {
  const m = plannedAt(plan, at);
  if (!m) return plan;
  let next = plan;
  if (before) next = paint(next, m.from - BUFFER, m.from, status, { free: true });
  if (after) next = paint(next, m.to, m.to + BUFFER, status, { free: true });
  return next;
}

// Focus time: 25 minutes of work and a 5-minute break, three times over. Each round is one column of
// the timeline, and all three are one block.
export const FOCUS = { work: 25, rest: 5, rounds: 3 };
export function addFocus(plan, from, work, rest) {
  let next = plan, at = Math.floor(from / STEP) * STEP;
  for (let i = 0; i < FOCUS.rounds; i++) {
    next = paint(next, at, at + FOCUS.work, work);
    next = paint(next, at + FOCUS.work, at + FOCUS.work + FOCUS.rest, rest);
    at += FOCUS.work + FOCUS.rest;
  }
  return { plan: next, to: Math.min(at, DAY) };
}

export const plannedAt = (plan, minute) => plan.find(p => minute >= p.from && minute < p.to) || null;
export const nextPlanned = (plan, minute) => plan.find(p => p.from > minute) || null;
// The same list the day's totals use, for a day that hasn't happened.
export function plannedTotals(plan) {
  const sum = new Map();
  for (const p of plan) {
    const have = sum.get(p.name), ms = (p.to - p.from) * 60_000;
    if (have) have.ms += ms; else sum.set(p.name, { name: p.name, cmd: p.cmd, ms });
  }
  return [...sum.values()].sort((a, b) => b.ms - a.ms);
}

// ---- following the plan ----
// What to do as time passes. `saved` is what this returned last time: which planned stretch was
// started, and what the light showed before it. A stretch starts once, so a status set by hand stays
// until the next planned change. When one ends with nothing after it, the light goes back to what it
// showed before, unless it was changed by hand meanwhile.
// Returns { state, set }: what to remember, and the status to set now, or null to leave it alone.
export function follow(plan, key, minute, chosen, saved) {
  const now = plannedAt(plan, minute);
  const was = saved && typeof saved === 'object' && typeof saved.id === 'string' ? saved : null;
  const untouched = !!was && same(was.did || null, chosen);
  if (now) {
    const id = `${key} ${now.cmd} ${now.name}`;
    if (was && was.id === id && minute < was.to + STEP) return { state: { ...was, to: now.to }, set: null };
    const did = { id: now.id, name: now.name, cmd: now.cmd };
    return { state: { id, to: now.to, did, back: untouched ? was.back : chosen || null }, set: same(did, chosen) ? null : did };
  }
  return { state: null, set: untouched && was.back && !same(was.back, chosen) ? was.back : null };
}

// ---- a plan as a link: #plan=2026-12-18~0900-1030.dnd~1100-1130.ff8800b.On%20air ----
const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');
const word = s => encodeURIComponent(s).replace(/[~.'()*!]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
export function planToLink(key, plan) {
  return `#plan=${[key, ...plan.map(p => {
    const time = `${hhmm(p.from)}-${hhmm(p.to)}`;
    if (STATUSES.some(s => s.id === p.id)) return `${time}.${p.id}`;
    return `${time}.${parseCmd(p.cmd)[0].color.slice(1).toLowerCase()}${p.cmd.startsWith('B') ? 'b' : ''}.${word(p.name)}`;
  })].join('~')}`;
}
// Returns { key, plan }, or null if there's nothing usable in it.
export function planFromLink(hash) {
  const m = /^#plan=(.+)$/.exec(String(hash));
  if (!m || hash.length > MAX_LINK) return null;
  const [key, ...parts] = m[1].split('~');
  const plan = cleanPlan(parts.map(text => {
    const p = /^(\d\d)(\d\d)-(\d\d)(\d\d)\.([a-z0-9]+)(?:\.(.+))?$/i.exec(text);
    if (!p) return null;
    const time = { from: p[1] * 60 + +p[2], to: p[3] * 60 + +p[4] };
    if (p[6] === undefined) {
      const s = STATUSES.find(x => x.id === p[5]);
      return s && { ...time, id: s.id, name: s.name, cmd: s.cmd };
    }
    const hex = /^([0-9a-f]{6})(b?)$/i.exec(p[5]);
    if (!hex) return null;
    const color = `#${hex[1].toUpperCase()}`, cmd = hex[2] ? pulseCmd(color) : color;
    let name;
    try { name = decodeURIComponent(p[6]).replace(/\s+/g, ' ').trim(); } catch { return null; }
    return isOwnCmd(cmd) ? { ...time, id: 'custom', name, cmd } : null;
  }));
  return plan.length ? { key: parseDay(key) ? key : null, plan } : null;
}
