// Your statuses: the built-in ones plus any you add, in your order and with your number or letter
// keys. Kept in this browser only. No DOM here, so it can be tested on its own.
import { STATUSES, HEX_RE, MAX_INPUT, pulseCmd } from './core.js';

export const MAX_OWN_NAME = 24;   // a longer name doesn't fit beside the dial
export const MAX_OWN = 30;
export const KEYS = [...'1234567890abcdefghijklmnopqrstuvwxyz'];

const OWN_ID = /^my-[0-9a-f]{8}$/;
export const isOwn = id => typeof id === 'string' && OWN_ID.test(id);

// Names are compared the way typed commands are read (see resolveCommand in core.js).
const plain = s => String(s ?? '').slice(0, MAX_INPUT).trim().toLowerCase().replace(/^\/\s*/, '').replace(/[\s_-]+/g, ' ').trim();
const tidy = s => String(s ?? '').replace(/\s+/g, ' ').trim();
// A command is one word, so it works as a link: "/On air" becomes "on-air".
export const toWord = s => plain(s).replace(/ /g, '-').replace(/[^\p{L}\p{N}-]/gu, '').replace(/^-+|-+$/g, '');
const PAGES = new Set(['agents', 'delivery', 'privacy', 'integrations']);   // links that already open a page of the site
const TAKEN = new Set(STATUSES.flatMap(s => [s.id, s.name, ...s.also].map(plain)));

// A status you add is one color, solid or blinking like Do not disturb. Black would be Off.
export function isOwnCmd(cmd) {
  if (typeof cmd !== 'string') return false;
  const hex = cmd.startsWith('B') ? cmd.slice(1, 8) : cmd;
  return HEX_RE.test(hex) && hex !== '#000000' && (cmd === hex || cmd === pulseCmd(hex));
}

// What's wrong with a name, or null. `id` is the status being renamed.
export function nameProblem(saved, name, id) {
  const p = plain(name);
  if (!p) return 'Give it a name.';
  if (tidy(name).length > MAX_OWN_NAME) return `Use ${MAX_OWN_NAME} characters or fewer.`;
  if (TAKEN.has(p)) return 'A built-in status already uses that name.';
  if (isUsed(saved, p, id)) return 'You already have a status with that name or command.';
  return null;
}
// The same for a command, which may be left empty: the name works as one too.
export function wordProblem(saved, word, id) {
  if (!String(word ?? '').trim()) return null;
  const p = plain(toWord(word));
  if (!p) return 'Use letters or numbers in the command.';
  if (toWord(word).length > MAX_OWN_NAME) return `Use ${MAX_OWN_NAME} characters or fewer in the command.`;
  if (TAKEN.has(p)) return 'A built-in status already uses that command.';
  if (PAGES.has(p)) return 'A page on this site already uses that link.';
  if (isUsed(saved, p, id)) return 'Another of your statuses already uses that command.';
  return null;
}
const isUsed = (saved, p, id) => clean(saved).mine.some(s => s.id !== id && (plain(s.name) === p || plain(s.word) === p));

// Only trust saved values that still look like something this app would have saved.
function clean(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const mine = [], ids = new Set(), names = new Set(TAKEN);
  for (const m of Array.isArray(s.mine) ? s.mine : []) {
    if (!m || !isOwn(m.id) || ids.has(m.id) || typeof m.name !== 'string' || !isOwnCmd(m.cmd)) continue;
    const name = tidy(m.name), p = plain(name);
    if (!p || name.length > MAX_OWN_NAME || names.has(p) || mine.length >= MAX_OWN) continue;
    ids.add(m.id);
    names.add(p);
    mine.push({ id: m.id, name, word: '', cmd: m.cmd, saved: m.word });
  }
  // Commands come after every name is known, so a bad or repeated one is dropped without losing its status.
  for (const s of mine) {
    const word = typeof s.saved === 'string' ? toWord(s.saved) : '';
    delete s.saved;
    if (!word || word.length > MAX_OWN_NAME || (names.has(plain(word)) && plain(word) !== plain(s.name))) continue;
    names.add(plain(word));
    s.word = word;
  }
  const all = [...STATUSES.map(x => x.id), ...mine.map(x => x.id)];
  const order = [...new Set(Array.isArray(s.order) ? s.order : [])].filter(id => all.includes(id));
  for (const id of all) if (!order.includes(id)) order.push(id);
  // Keys you chose win over the built-in ones; a key belongs to one status only.
  const picked = s.keys && typeof s.keys === 'object' ? s.keys : {};
  const keys = {}, used = new Set();
  for (const id of order) {
    if (!Object.hasOwn(picked, id)) continue;
    keys[id] = KEYS.includes(picked[id]) && !used.has(picked[id]) ? picked[id] : '';
    if (keys[id]) used.add(keys[id]);
  }
  for (const { id, key } of STATUSES) {
    if (Object.hasOwn(keys, id)) continue;
    keys[id] = used.has(key) ? '' : key;
    used.add(key);
  }
  return { mine, order, keys };
}

// The word in a link that shows `status` to other people, or null when no link can. One you added is only
// known in this browser, so its link is its color, and links have no way to write a blinking color.
export function shareWord(status) {
  if (STATUSES.some(s => s.id === status.id)) return status.id;
  return HEX_RE.test(status.cmd) ? status.cmd.slice(1).toLowerCase() : null;
}

// Every status in order, with its key ('' for none).
export function listStatuses(saved) {
  const { mine, order, keys } = clean(saved);
  const all = [...STATUSES, ...mine.map(s => ({ ...s, short: s.name, own: true }))];
  return order.map(id => ({ ...all.find(s => s.id === id), key: keys[id] || '' }));
}

export function freeKey(saved) {
  const used = listStatuses(saved).map(s => s.key);
  return KEYS.slice(0, 10).find(k => !used.includes(k)) || '';
}

// ---- changes: each takes what's saved and returns what to save instead ----
// Giving a status a key takes it from the one that had it.
export function setKey(saved, id, key) {
  const c = clean(saved);
  const keys = { ...c.keys };
  if (key) for (const other of Object.keys(keys)) if (keys[other] === key) keys[other] = '';
  keys[id] = KEYS.includes(key) ? key : '';
  return { ...c, keys };
}
export const setOrder = (saved, order) => clean({ ...clean(saved), order });

// The built-in order and keys again. Yours stay, just before Off, with their keys where free.
export function resetBuiltIns(saved) {
  const own = listStatuses(saved).filter(s => s.own).map(s => s.id);
  const ids = STATUSES.map(s => s.id);
  let next = setOrder(saved, [...ids.slice(0, -1), ...own, ids.at(-1)]);
  for (const s of STATUSES) next = setKey(next, s.id, s.key);
  return next;
}

// Add a status, or change one of yours when `id` is given. Returns { saved, id }.
export function saveStatus(saved, { id, name, word = '', cmd, key = '' }) {
  const c = clean(saved);
  const problem = nameProblem(saved, name, id) || wordProblem(saved, word, id);
  if (problem) throw new Error(problem);
  if (!isOwnCmd(cmd)) throw new Error('Pick a color other than black.');
  if (id && !c.mine.some(s => s.id === id)) throw new Error('That status was deleted.');
  if (!id && c.mine.length >= MAX_OWN) throw new Error(`You can add up to ${MAX_OWN} statuses.`);
  const isNew = !id;
  if (isNew) id = `my-${crypto.randomUUID().slice(0, 8)}`;
  const status = { id, name: tidy(name), word: toWord(word), cmd };
  const mine = isNew ? [...c.mine, status] : c.mine.map(s => (s.id === id ? status : s));
  let { order } = c;
  if (isNew) order = order.at(-1) === 'off' ? [...order.slice(0, -1), id, 'off'] : [...order, id];   // Off stays last
  return { saved: setKey({ ...c, mine, order }, id, key), id };
}

export function removeStatus(saved, id) {
  const c = clean(saved);
  return clean({ ...c, mine: c.mine.filter(s => s.id !== id) });
}

// One of your statuses by its command or name, as typed in a link or the address bar.
export function findOwn(saved, text) {
  const p = plain(text);
  return (p && clean(saved).mine.find(s => plain(s.word) === p || plain(s.name) === p)) || null;
}
