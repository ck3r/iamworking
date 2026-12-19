// Status light core: shared by the web app (docs/app.js) and the browser extension.
// The extension keeps a copy in extension/core.js; run `node tools/sync-core.mjs` after
// changing this file. Works in pages and in workers (no DOM needed).

// fit-statUSB commands. "#RRGGBB" is a solid color; "B#RRGGBB-tttt#RRGGBB-tttt..." repeats
// a sequence, each color held for tttt milliseconds.
// `also` lists extra words accepted in ?s= links and the address-bar keyword.
export const STATUSES = [
  { id: 'dnd',       name: 'Do not disturb', short: 'DND',     badge: 'DND',  hint: 'blinking red', key: '1', cmd: 'B#FF0000-0600#000000-0200', also: ['donotdisturb', 'do not disturb'] },
  { id: 'busy',      name: 'Busy',           short: 'Busy',    badge: 'BUSY', hint: 'solid red',    key: '8', cmd: '#FF0000', also: [] },
  { id: 'available', name: 'Available',      short: 'Free',    badge: '',     hint: 'green',        key: '2', cmd: '#00FF00', also: ['free', 'online', 'avail'] },
  { id: 'meeting',   name: 'In a meeting',   short: 'Meeting', badge: 'MTG',  hint: 'blue',         key: '3', cmd: '#00FFFF', also: ['call', 'mtg', 'in a meeting'] },
  { id: 'away',      name: 'Away',           short: 'Away',    badge: 'AWAY', hint: 'purple',       key: '4', cmd: '#FF0066', also: ['brb', 'be right back', 'afk', 'lunch'] },
  { id: 'yellow',    name: 'Yellow',         short: 'Yellow',  badge: '',     hint: 'pulsing',      key: '5', cmd: 'B#FF6600-0600#000000-0200', also: [] },
  { id: 'party',     name: 'Party',          short: 'Party',   badge: '',     hint: 'RGB cycle',    key: '6', cmd: 'B#FF0000-0100#00FF00-0100#0000FF-0100', also: ['rgb', 'rainbow'] },
  { id: 'police',    name: 'Police',         short: 'Police',  badge: '',     hint: 'red / blue',   key: '7', cmd: 'B#FF0000-0200#000000-0020#0000FF-0200#000000-0020', also: [] },
  { id: 'off',       name: 'Off',            short: 'Off',     badge: 'OFF',  hint: 'light off',    key: '0', cmd: '#000000', also: ['offline', 'none', 'dark'] },
];
export const OUTAGE_CMD = STATUSES.find(s => s.id === 'police').cmd;

// Everything sent to the light must match this: one color, or a short blink sequence.
export const CMD_RE = /^(?:#[0-9A-F]{6}|B(?:#[0-9A-F]{6}-\d{4}){1,16})$/;
export const HEX_RE = /^#[0-9A-F]{6}$/;
// A color blinking at the pace of Do not disturb, the only blinking a custom color may have.
export const pulseCmd = hex => `B${hex}-0600#000000-0200`;
const PULSE_RE = /^B#[0-9A-F]{6}-0600#000000-0200$/;
export const MAX_INPUT = 64;     // longest command text we look at
export const MAX_NAME = 48;      // longest status name we show

export const isValidCmd = cmd => typeof cmd === 'string' && CMD_RE.test(cmd);
export const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// "B#FF0000-0600#000000-0200" -> [{ color: '#FF0000', ms: 600 }, { color: '#000000', ms: 200 }]
export function parseCmd(cmd) {
  if (cmd.startsWith('B')) {
    return [...cmd.slice(1).matchAll(/#([0-9A-F]{6})-(\d{4})/g)]
      .map(m => ({ color: '#' + m[1], ms: Math.max(20, parseInt(m[2], 10)) }));
  }
  return [{ color: cmd, ms: 0 }];
}

// The color to show when something can't animate: the first lit color of the sequence.
export function mainColor(cmd) {
  const steps = parseCmd(cmd);
  return (steps.find(s => s.color !== '#000000') || steps[0]).color;
}

// Only trust a saved status that still looks like something this app would have saved.
export function sanitizeChosen(c) {
  if (!c || typeof c !== 'object') return null;
  const preset = STATUSES.find(s => s.id === c.id);
  if (preset) return { id: preset.id, name: preset.name, cmd: preset.cmd };
  if (c.id === 'custom' && typeof c.cmd === 'string' && (HEX_RE.test(c.cmd) || PULSE_RE.test(c.cmd))) {
    const name = typeof c.name === 'string' ? clip(c.name, MAX_NAME) : `Custom ${c.cmd}`;
    return { id: 'custom', name, cmd: c.cmd };
  }
  return null;
}

function scratchContext() {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(1, 1).getContext('2d');
  return document.createElement('canvas').getContext('2d');
}

// Accepts a status word ("dnd", "away"...), a CSS color name ("orange", "hot pink") or a hex code.
// A leading slash is fine, as in chat apps: "/dnd".
// Returns { id, name, cmd } or null.
export function resolveCommand(text) {
  const t = String(text || '').slice(0, MAX_INPUT).trim().toLowerCase().replace(/^\/\s*/, '').replace(/[\s_-]+/g, ' ');
  if (!t) return null;
  const s = STATUSES.find(x => x.id === t || x.name.toLowerCase() === t || x.also.includes(t));
  if (s) return { id: s.id, name: s.name, cmd: s.cmd };
  const hex = t.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/);
  if (hex) {
    const v = (hex[1].length === 3 ? [...hex[1]].map(c => c + c).join('') : hex[1]).toUpperCase();
    return { id: 'custom', name: `Custom #${v}`, cmd: '#' + v };
  }
  const name = t.replace(/ /g, '');
  if (/^[a-z]{3,24}$/.test(name)) {
    // Let the browser resolve CSS color names; an unknown name leaves fillStyle unchanged.
    const ctx = scratchContext();
    ctx.fillStyle = '#010203'; ctx.fillStyle = name; const a = ctx.fillStyle;
    ctx.fillStyle = '#040506'; ctx.fillStyle = name; const b = ctx.fillStyle;
    if (a === b && /^#[0-9a-f]{6}$/.test(a)) return { id: 'custom', name: `Custom ${name}`, cmd: a.toUpperCase() };
  }
  return null;
}

// Draw a glowing bulb of `color` filling a size×size canvas context (favicon, toolbar icon).
export function drawLight(g, size, color) {
  const c = size / 2, k = size / 64;
  g.clearRect(0, 0, size, size);
  if (color === '#000000') {
    // light off: dark bulb with a rim so it's visible on any background
    g.beginPath(); g.arc(c, c, 22 * k, 0, Math.PI * 2);
    g.fillStyle = '#2a2a28'; g.fill();
    g.lineWidth = Math.max(1.5, 4 * k); g.strokeStyle = '#8a8a84'; g.stroke();
    return;
  }
  const glow = g.createRadialGradient(c, c, 16 * k, c, c, 32 * k);
  glow.addColorStop(0, color + 'aa');
  glow.addColorStop(1, color + '00');
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);
  g.beginPath(); g.arc(c, c, 21 * k, 0, Math.PI * 2);
  g.fillStyle = color; g.fill();
  const hi = g.createRadialGradient(c - 7 * k, c - 7 * k, 0, c - 7 * k, c - 7 * k, 12 * k);
  hi.addColorStop(0, 'rgba(255,255,255,.6)');
  hi.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hi; g.fill();
}

function withTimeout(promise, ms, what) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${what} timed out`)), ms); }),
  ]).finally(() => clearTimeout(t));
}

// ---- finishing a blink before changing the light ----
// A new command makes the light cut straight to black, then fade up to the new color. Sent while
// a blink is dark, there's nothing to cut. The light answers "G" with the color it's showing right
// now, such as "(ff,0,0)", so we can watch for that moment without disturbing the blink.
export const FADE_MS = 300;             // the light's own fade between colors, on top of each step's time
const DARK_LEVEL = 0x10;         // as good as dark, since a very short dark step is easy to miss
const MAX_DARK_WAIT_MS = 4000;
// Never send anything while the light is still answering: it can stop responding until it's
// unplugged. Every answer and every command is followed by this pause.
const QUIET_MS = 30;

// The same blink, starting with its dark step so that it fades in. Null if it has no dark step.
export function fromDark(cmd) {
  const steps = cmd.startsWith('B') ? cmd.slice(1).match(/#[0-9A-F]{6}-\d{4}/g) : [];
  const i = steps.findIndex(s => s.startsWith('#000000'));
  return i < 0 ? null : 'B' + [...steps.slice(i), ...steps.slice(0, i)].join('');
}

// Wait for the dark part of `from`, the blink the light should be showing. Resolves to true in
// the dark, or false right away when there's nothing to wait for: `from` isn't a blink with a dark
// step, the light shows something else, or it doesn't answer.
async function waitForDark(port, from) {
  if (!isValidCmd(from) || !fromDark(from) || !port.readable) return false;
  const steps = parseCmd(from);
  const used = [1, 3, 5].map(i => steps.some(s => s.color.slice(i, i + 2) !== '00'));
  const period = steps.reduce((ms, s) => ms + s.ms + FADE_MS, 0);
  const until = Date.now() + Math.min(MAX_DARK_WAIT_MS, period + 200);
  const reader = port.readable.getReader();
  const writer = port.writable.getWriter();
  const decoder = new TextDecoder();
  let text = '', arrived = () => {};
  const reading = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      text += decoder.decode(value, { stream: true });
      arrived();
    }
  })().catch(() => {});
  const ask = async () => {
    text = '';
    const answer = new Promise(resolve => {
      arrived = () => { const m = text.match(/\(([0-9a-f]{1,2}),([0-9a-f]{1,2}),([0-9a-f]{1,2})\)/i); if (m) resolve(m.slice(1).map(x => parseInt(x, 16))); };
    });
    await writer.write(new TextEncoder().encode('G\n'));
    return withTimeout(answer, 250, 'reading the light');
  };
  try {
    while (Date.now() < until) {
      const color = await ask();
      await new Promise(r => setTimeout(r, QUIET_MS));
      if (color.every(v => v <= DARK_LEVEL)) return true;
      if (color.some((v, i) => v > DARK_LEVEL && !used[i])) return false;
    }
    return false;
  } catch {
    return false;                // no answer: change the light anyway
  } finally {
    writer.releaseLock();
    await reader.cancel().catch(() => {});
    await reading;
    reader.releaseLock();
  }
}

// Write one validated command to a Web Serial port, opening it only for the moment of writing
// so other programs can share the light. Retries for a while if the port is busy, long enough for
// another program to finish a blink.
// `from` is the command the light was last sent, if known, so a blink can finish first. If
// `wanted` returns false after that wait, a newer change is on its way and this one is dropped.
// Resolves to whether the command was sent.
export async function writeToPort(port, cmd, { from = null, wanted = () => true, onSent = () => {}, timeoutMs = 3000, attempts = 8 } = {}) {
  if (!isValidCmd(cmd)) throw new Error('refusing to send an invalid command');
  if (!port) throw new Error('connect the light first');
  let lastErr;
  // A jammed light can hang here too, and that mustn't hold up the other lights.
  const close = () => withTimeout(port.close(), timeoutMs, 'closing the light');
  for (let i = 0; i < attempts; i++) {
    try {
      if (!port.writable) await withTimeout(port.open({ baudRate: 9600 }), timeoutMs, 'opening the light');
      const dark = await waitForDark(port, from);
      if (!wanted()) { await close(); return false; }
      const sent = (dark && fromDark(cmd)) || cmd;
      const w = port.writable.getWriter();
      try { await withTimeout(w.write(new TextEncoder().encode(sent + '\n')), timeoutMs, 'writing to the light'); }
      finally { w.releaseLock(); }
      onSent(sent);   // the light starts on it now
      await new Promise(r => setTimeout(r, QUIET_MS));   // let it answer before anything else is sent
      await close();
      return true;
    } catch (e) {
      lastErr = e;
      if (/timed out/.test(e.message)) {            // it's jammed: trying again would only take longer
        if (port.writable) await close().catch(() => {});
        break;
      }
      try { if (port.writable) await close(); } catch { /* already closed */ }
      await new Promise(r => setTimeout(r, 250));   // the port may be busy with another program
    }
  }
  throw lastErr;
}

export const STATUS_URL = 'https://status.claude.com/api/v2/summary.json';
export const WATCH_COMPONENT = 'Claude Code';

// Check status.claude.com without cookies or referrer. Resolves to { outage, description }.
export async function fetchClaudeStatus({ timeoutMs = 8000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(STATUS_URL, {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors', signal: ctrl.signal,
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const st = d && typeof d.status === 'object' && d.status ? d.status : {};
    const description = typeof st.description === 'string' ? clip(st.description, 120) : 'unknown status';
    const comps = Array.isArray(d.components) ? d.components : [];
    const comp = comps.find(c => c && c.name === WATCH_COMPONENT);
    const compStatus = comp && typeof comp.status === 'string' ? comp.status : '';
    const outage = compStatus === 'partial_outage' || compStatus === 'major_outage' || st.indicator === 'major' || st.indicator === 'critical';
    return { outage, description };
  } catch (e) {
    throw e.name === 'AbortError' ? new Error('timed out') : e;
  } finally {
    clearTimeout(t);
  }
}
