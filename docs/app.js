// Status light web app: drives a fit-statUSB over Web Serial.
// Loaded as a module (strict mode, deferred). No HTML is ever built from strings:
// the page's security policy enforces Trusted Types, so the DOM is built node by node.
import {
  STATUSES, OUTAGE_CMD, HEX_RE, MAX_NAME, isValidCmd, clip, parseCmd, sanitizeChosen,
  resolveCommand, drawLight, writeToPort, fetchClaudeStatus,
} from './core.js';
import { COLORS, colorStatus, blinks, paintMark, createGlow } from './colors.js';
import { createDial } from './dial.js';
import { cleanDay, addEntry, totals, duration, blocks } from './today.js';

// ---- refuse to run inside another site's frame (clickjacking) ----------------
if (window.top !== window.self) {
  const app = document.getElementById('app');
  const box = document.createElement('div');
  box.className = 'plain';
  const p = document.createElement('p');
  p.append('For your safety, the status light only works when opened directly. ');
  const a = document.createElement('a');
  a.href = location.href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = 'Open it in its own tab.';
  p.append(a);
  box.append(p);
  app.replaceWith(box);
  throw new Error('status light: refusing to run in a frame');
}

// ---- constants ------------------------------------------------------------
// Statuses, command format and the Claude status check live in core.js (shared with the extension).
const WATCH_MS = 5 * 60_000;   // every 5 minutes: gentle on monitored networks

const DEMO = new URLSearchParams(location.search).has('demo');
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('statuslight.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('statuslight.' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};

// Build an element without HTML strings: h(doc, 'span', { className: 'x' }, 'text', child)
function h(doc, tag, props = {}, ...children) {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'attrs') for (const [a, av] of Object.entries(v)) el.setAttribute(a, av);
    else el[k] = v;
  }
  el.append(...children);
  return el;
}

// ---- state ----------------------------------------------------------------
let port = null;
let lights = [];                             // the attached lights this site may use
let chosen = loadChosen();                   // { id, name, cmd }
let outage = null;                           // { description } while an outage is on
let outageDismissed = false;
let watchTimer = null;
let pipWin = null;                           // the pop-out window while it's open
let lastSent = null;

// Only trust saved values that still look like something this app would have saved.
function loadChosen() {
  return sanitizeChosen(store.get('chosen', null));
}

// ---- log & errors ---------------------------------------------------------
function log(msg) {
  const t = new Date().toLocaleTimeString();
  const el = $('log');
  el.textContent = (`${t}  ${msg}\n` + el.textContent).split('\n').slice(0, 60).join('\n');
}
function showError(msg) {
  const b = $('error');
  b.textContent = msg || '';
  b.hidden = !msg;
}
window.addEventListener('unhandledrejection', e => log('error: ' + ((e.reason && e.reason.message) || e.reason)));
document.addEventListener('securitypolicyviolation', e => console.warn('blocked by the page security policy:', e.violatedDirective, e.blockedURI));

// ---- live favicon and title (mirror the light) ------------------------------
const favicon = $('favicon');
const DEFAULT_FAVICON = favicon.href;
const faviconCache = new Map();
let faviconNow = DEFAULT_FAVICON;

function faviconFor(color) {
  if (faviconCache.has(color)) return faviconCache.get(color);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  drawLight(cv.getContext('2d'), 64, color);
  const url = cv.toDataURL('image/png');
  faviconCache.set(color, url);
  return url;
}
function setFavicon(url) {
  if (url === faviconNow) return;
  faviconNow = url;
  favicon.href = url;
}

// ---- light preview: on-page light, pop-out bulb and favicon -------------------
const glow = createGlow($('disc'));
let previewTimer = null;
function preview(cmd) {
  clearTimeout(previewTimer);
  glow(cmd, !REDUCED_MOTION.matches && document.visibilityState !== 'hidden');
  if (!cmd) {
    setFavicon(DEFAULT_FAVICON);
    return;
  }
  const steps = parseCmd(cmd);
  // While this tab is in the background, browsers slow its timers to once a second, and after
  // a few minutes to once a minute, so a blinking tab icon could sit on its dark step and look
  // like "off". There the icon holds the steady color; the pop-out, if open, still blinks.
  const hidden = document.visibilityState === 'hidden';
  // With reduced motion, show the sequence's first lit color instead of blinking.
  const animate = steps.length > 1 && !REDUCED_MOTION.matches && (!hidden || !!pipWin);
  const still = steps.find(s => s.color !== '#000000') || steps[0];
  let i = 0;
  const tick = () => {
    const c = animate ? steps[i].color : still.color;
    const bulb = pipWin && pipWin.document.getElementById('bulb');
    if (bulb) {
      bulb.style.backgroundColor = c;
      bulb.style.boxShadow = c === '#000000' ? 'none' : `0 0 24px ${c}`;
    }
    setFavicon(faviconFor(hidden ? still.color : c));
    if (animate) { previewTimer = setTimeout(tick, steps[i].ms); i = (i + 1) % steps.length; }
  };
  tick();
}
REDUCED_MOTION.addEventListener('change', () => { const w = effective(); preview(w && w.cmd); });
document.addEventListener('visibilitychange', () => { const w = effective(); preview(w && w.cmd); });

// ---- serial ---------------------------------------------------------------
let demoCount = 0;
// A stand-in port for ?demo: records what would have been written.
function demoPort() {
  const n = ++demoCount;
  return {
    demo: true,
    writable: null,
    async open() { this.writable = { getWriter: () => ({ write: async bytes => log(`demo light ${n} <- ` + new TextDecoder().decode(bytes).trim()), releaseLock() {} }) }; },
    async close() { this.writable = null; },
    getInfo: () => ({}),
  };
}

// Writes are queued so two quick clicks can't overlap on the port.
let queue = Promise.resolve();
function writeLight(cmd) {
  const job = queue.then(async () => {
    await writeToPort(port, cmd);
    if (!port.demo) log('light <- ' + cmd);
  });
  queue = job.catch(() => {});
  return job;
}

// Two lights of the same model look identical to the browser, so they're numbered in the order
// it lists them. A light keeps its number while this page is open.
const lightNumbers = new Map();
function lightNumber(p) {
  if (!lightNumbers.has(p)) {
    const used = new Set(lights.map(x => lightNumbers.get(x)));
    let n = 1;
    while (used.has(n)) n++;
    lightNumbers.set(p, n);
  }
  return lightNumbers.get(p);
}

function portName(p) {
  if (lights.length > 1) return `Light ${lightNumber(p)}`;
  if (p.demo) return 'Demo light';
  const i = p.getInfo ? p.getInfo() : {};
  const hex = n => (n || 0).toString(16).padStart(4, '0');
  return i.usbVendorId ? `USB device ${hex(i.usbVendorId)}:${hex(i.usbProductId)}` : 'Serial device';
}

let connState = { state: '', text: 'No light connected' };
function setConn(state, text) {
  connState = { state, text };
  $('conn').textContent = text;
  if (pipWin) {
    const c = pipWin.document.getElementById('conn');
    c.classList.toggle('ok', state === 'ok');
    c.classList.toggle('err', state === 'err');
    c.title = text;
  }
  renderLights();
}

// One button per light, whenever there's another light to switch to.
function renderLights() {
  const others = lights.some(p => p !== port);
  $('lights').hidden = !others;
  $('lights').replaceChildren(...(others ? lights : []).map(p => {
    const b = h(document, 'button', { type: 'button' }, `Light ${lightNumber(p)}`);
    b.setAttribute('aria-pressed', String(p === port));
    b.addEventListener('click', () => usePort(p, 'Switched'));
    return b;
  }));
  $('connectBtn').textContent = others ? 'Add light' : port ? 'Change light' : 'Connect light';
}

async function refreshLights() {
  const found = DEMO ? lights : (await navigator.serial.getPorts()).filter(p => p.connected !== false);
  lights = [...found];
  for (const p of [...lightNumbers.keys()]) if (!lights.includes(p)) lightNumbers.delete(p);
  lights.forEach(lightNumber);
  // Remembered by position, the only thing that tells two lights apart. The browser may list them
  // in another order after it restarts or a light is plugged in again.
  if (lights.includes(port)) store.set('light', { index: lights.indexOf(port), count: lights.length });
  lights.sort((a, b) => lightNumber(a) - lightNumber(b));
  renderLights();
}

// The light to use when the page opens: the only one, or the one used last.
function rememberedLight() {
  if (lights.length === 1) return lights[0];
  const saved = store.get('light', null);
  return (saved && saved.count === lights.length && lights[saved.index]) || null;
}

async function usePort(p, how) {
  port = p;
  await refreshLights();
  if (port !== p) return;   // another light was picked meanwhile
  setConn('ok', `Connected: ${portName(p)}`);
  log(`${how}: ${portName(p)}`);
  showError('');
  await apply({ force: true });   // a (re)connected light may show anything
}

async function connect() {
  try {
    const p = await navigator.serial.requestPort();
    await usePort(p, 'Connected');
  } catch (e) {
    if (e.name !== 'NotFoundError') showError('Could not connect: ' + e.message);  // NotFoundError = picker closed
  }
}

// ---- what the light should show ---------------------------------------------
function effective() {
  if (outage && !outageDismissed) return { name: 'Claude outage', cmd: OUTAGE_CMD };
  return chosen;
}

async function apply({ force = false } = {}) {
  const want = effective();
  renderNow();
  preview(want && want.cmd);
  if (!want || !port) return;
  if (!force && want.cmd === lastSent) return;
  try {
    await writeLight(want.cmd);
    lastSent = want.cmd;
    showError('');
  } catch (e) {
    lastSent = null;
    showError(`Couldn't change the light: ${e.message}. If it was unplugged, plug it back in; if another program is using it, try again.`);
    log('error: ' + e.message);
  }
}

function choose(s) {
  if (!s || !isValidCmd(s.cmd)) return;
  chosen = { id: s.id, name: clip(s.name, MAX_NAME), cmd: s.cmd };
  store.set('chosen', chosen);
  store.set('today', addEntry(store.get('today', []), chosen, Date.now()));
  showChosen();
  apply({ force: true });   // a click always resends, in case something else changed the light
}

function renderNow() {
  const want = effective();
  document.title = want ? `${want.name} · iamwork.ing` : 'iamwork.ing';
  if (pipWin) {
    const d = pipWin.document;
    d.getElementById('nowLabel').textContent = want ? want.name : 'No status set';
    for (const b of d.querySelectorAll('.status')) {
      b.setAttribute('aria-pressed', String(!!chosen && chosen.id === b.dataset.id));
    }
  }
  renderOutage();
}

// ---- the dial, colors and today ------------------------------------------------
const dial = createDial({
  stage: $('stage'), knob: $('knob'), ticks: $('ticks'), list: $('dial'),
  statuses: STATUSES, reducedMotion: REDUCED_MOTION,
  onPick: choose,
  onTap: () => openPane($('pane').hidden),
});

function showChosen() {
  dial.show(chosen ? STATUSES.findIndex(s => s.id === chosen.id) : -1);
  renderPane();
  renderToday();
}

let blink = false;   // what the color pane offers; nothing is sent until a color is picked
const swatches = COLORS.map(c => {
  const b = h(document, 'button', { type: 'button', className: 'swatch' });
  b.addEventListener('click', () => choose(colorStatus(c.hex, blink)));
  return { ...c, b };
});

function renderPane() {
  for (const { b, name, hex } of swatches) {
    const s = colorStatus(hex, blink);
    b.replaceChildren(paintMark(h(document, 'span'), s.cmd), name);
    if (s.id !== 'custom' && s.name !== name) b.append(h(document, 'small', {}, s.name));
    b.setAttribute('aria-pressed', String(!!chosen && s.cmd === chosen.cmd));
  }
  for (const b of $('mode').children) b.setAttribute('aria-pressed', String((b.value === 'blink') === blink));
  // With a custom color no status on the dial is current, so this button names it.
  const custom = !!chosen && chosen.id === 'custom';
  $('colorsMark').hidden = !custom;
  if (custom) paintMark($('colorsMark'), chosen.cmd);
  $('colorsText').textContent = custom ? chosen.name : 'Colors';
}

function openPane(open, moveFocus = false) {
  if (open) {
    blink = !!chosen && blinks(chosen.cmd);
    if (chosen && chosen.id === 'custom') $('customColor').value = parseCmd(chosen.cmd)[0].color.toLowerCase();
    renderPane();
  }
  $('pane').hidden = !open;
  $('colors').setAttribute('aria-expanded', String(open));
  if (moveFocus) (open ? $('pane').querySelector('.swatch[aria-pressed=true]') || swatches[0].b : $('colors')).focus();
}

// The time and status of a dot, in a tooltip at its top right.
function showTip(dot, time, name) {
  const tip = $('tip'), box = tip.parentElement.getBoundingClientRect(), r = dot.getBoundingClientRect();
  $('tipTime').textContent = time;
  $('tipName').textContent = name;
  tip.hidden = false;
  const room = document.documentElement.clientWidth - 8 - tip.offsetWidth;   // stay on the page
  tip.style.left = `${Math.min(r.right - 8, room) - box.left}px`;
  tip.style.top = `${r.top + 4 - tip.offsetHeight - box.top}px`;
}

function renderToday() {
  $('tip').hidden = true;
  const now = Date.now();
  const day = cleanDay(store.get('today', []), now);
  const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const date = opts => new Date(now).toLocaleDateString([], opts);
  $('dateDay').textContent = new Date(now).getDate();
  $('dateMonth').textContent = date({ month: 'long' });
  $('dateWeekday').textContent = date({ weekday: 'short' });
  $('dateYear').textContent = new Date(now).getFullYear();
  $('blocks').replaceChildren(...blocks(day, now).map(block => h(document, 'div', { className: 'block' },
    h(document, 'p', {}, clock(block.t)),
    h(document, 'div', {}, ...block.slots.map(slot => {
      const dot = paintMark(h(document, 'span'), slot.entry && slot.entry.cmd);
      dot.classList.toggle('now', slot.isNow);
      dot.classList.toggle('later', slot.later);
      dot.classList.toggle('past', !!slot.entry && !slot.isNow);
      const name = slot.entry ? slot.entry.name : slot.later ? 'Not yet' : 'Nothing recorded';
      dot.addEventListener('pointerenter', () => showTip(dot, clock(slot.t), name));
      return dot;
    })))));
  $('totals').replaceChildren(...totals(day, now).map(x =>
    h(document, 'li', {}, paintMark(h(document, 'span'), x.cmd), x.name, h(document, 'b', {}, duration(x.ms)))));
  $('read').textContent = day.length ? 'Each dot is five minutes, each column half an hour. Rings are blinking.' : 'Choose a status to start your day.';
  $('clearDay').hidden = !day.length;
}

// The first visit of a day starts it with the status the light already has.
function startToday() {
  if (chosen && !cleanDay(store.get('today', []), Date.now()).length) store.set('today', addEntry([], chosen, Date.now()));
  renderToday();
}

// ---- commands from links, the address bar and app shortcuts ------------------
// resolveCommand (core.js) accepts a status word, a CSS color name or a hex code.
function runCommand(text, source) {
  const shown = clip(String(text), 32);
  const s = resolveCommand(text);
  if (!s) {
    showError(`Unknown status "${shown}". Try dnd, busy, available, meeting, away, off, a color name like orange, or a hex code.`);
    log(`${source}: unknown "${shown}"`);
    return;
  }
  log(`${source}: "${shown}" -> ${s.name}`);
  showError('');
  choose(s);
}

function commandFrom(href) {
  try {
    const u = new URL(href);
    if (u.origin !== location.origin) return null;   // only our own links
    return u.searchParams.get('s') ?? u.searchParams.get('status');
  } catch {
    return null;
  }
}

// ---- status buttons (pop-out) and number keys ---------------------------------
function setSwatch(el, cmd) {
  const steps = parseCmd(cmd).filter(s => s.color !== '#000000');
  el.style.background = !steps.length ? '#000'
    : steps.length === 1 ? steps[0].color
    : `conic-gradient(${steps.map(s => s.color).join(',')},${steps[0].color})`;
}

function statusButton(doc, s) {
  const sw = h(doc, 'span', { className: 'swatch' });
  setSwatch(sw, s.cmd);
  const b = h(doc, 'button', { type: 'button', className: 'status', title: `${s.name} (${s.key})` }, sw, h(doc, 'span', {}, s.short));
  b.dataset.id = s.id;
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => choose(s));
  return b;
}

function onKey(e) {
  const t = e.target;
  if ((t.closest && t.closest('input, textarea, select')) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const s = STATUSES.find(x => x.key === e.key);
  if (s) { e.preventDefault(); choose(s); }
}

// ---- pop-out (Document Picture-in-Picture) --------------------------------------
async function togglePip() {
  if (pipWin) { pipWin.close(); return; }
  let win;
  try {
    win = await documentPictureInPicture.requestWindow({ width: 340, height: 180 });
  } catch (e) {
    showError('Could not open the pop-out: ' + e.message);
    return;
  }
  const d = win.document;
  d.title = 'iamwork.ing';
  d.head.append(h(d, 'link', { rel: 'stylesheet', href: new URL('pip.css', document.baseURI).href }));
  const grid = h(d, 'div', { className: 'pipgrid' }, ...STATUSES.map(s => statusButton(d, s)));
  d.body.append(
    h(d, 'div', { className: 'top' },
      h(d, 'div', { id: 'bulb', className: 'bulb', attrs: { 'aria-hidden': 'true' } }),
      h(d, 'div', { id: 'nowLabel' }),
      h(d, 'span', { id: 'conn', className: 'conn' }, h(d, 'span', { className: 'dot' }))),
    grid);
  d.addEventListener('keydown', onKey);
  win.addEventListener('pagehide', () => {
    pipWin = null;
    $('pipBtn').textContent = 'Pop out';
  });
  pipWin = win;
  $('pipBtn').textContent = 'Close pop-out';
  setConn(connState.state, connState.text);
  renderNow();
  const want = effective();
  preview(want && want.cmd);
  log('popped out');
}

// ---- outage watch -------------------------------------------------------------
function renderOutage() {
  const b = $('outage');
  b.hidden = !outage;
  if (!outage) { b.textContent = ''; return; }
  b.textContent = outageDismissed
    ? `Claude outage: ${outage.description}. Light alerts dismissed until it's over.`
    : `Claude outage: ${outage.description}. The light is flashing red and blue${chosen ? `; it goes back to "${chosen.name}" when it's over` : ''}.`;
  if (!outageDismissed) {
    b.append(h(document, 'button', {
      type: 'button',
      className: 'btn quiet',
      textContent: 'Dismiss',
      onclick: () => { outageDismissed = true; log('outage alert dismissed'); apply(); },
    }));
  }
}

function setOutage(next) {
  const was = !!outage;
  outage = next;
  if (!next) outageDismissed = false;
  if (was !== !!next) {
    log(next ? `outage started: ${next.description}` : 'outage over');
    apply();
  } else {
    renderOutage();
  }
}

async function checkStatus() {
  try {
    const { outage: bad, description } = await fetchClaudeStatus();
    $('watchInfo').textContent = `Last checked ${new Date().toLocaleTimeString()}: ${description}.`;
    setOutage(bad ? { description } : null);
  } catch (e) {
    $('watchInfo').textContent = `Couldn't reach status.claude.com (${e.message}). Trying again in 5 minutes.`;
  }
}

function setWatch(on) {
  store.set('watch', on);
  clearInterval(watchTimer);
  watchTimer = null;
  if (on) {
    checkStatus();
    watchTimer = setInterval(checkStatus, WATCH_MS);
  } else {
    $('watchInfo').textContent = '';
    setOutage(null);
  }
}

// ---- setup ------------------------------------------------------------------
function build() {
  $('swatches').append(...swatches.map(x => x.b));
  for (const b of $('mode').children) b.addEventListener('click', () => { blink = b.value === 'blink'; renderPane(); });
  $('customColor').addEventListener('change', e => {
    const hex = e.target.value.toUpperCase();
    if (HEX_RE.test(hex)) choose(colorStatus(hex, blink));
  });
  $('colors').addEventListener('click', () => openPane($('pane').hidden, true));
  $('paneClose').addEventListener('click', () => openPane(false, true));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('pane').hidden) openPane(false, true); });
  document.addEventListener('pointerdown', e => { if (!$('pane').hidden && !e.target.closest('#pane, #knob, #colors')) openPane(false); });

  $('blocks').addEventListener('pointerleave', () => { $('tip').hidden = true; });
  $('clearDay').addEventListener('click', () => { store.set('today', []); startToday(); });
  setInterval(() => { if (document.visibilityState !== 'hidden') startToday(); }, 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden') startToday(); });

  $('setupBtn').addEventListener('click', () => $('setup').showModal());
  $('setupClose').addEventListener('click', () => $('setup').close());
  $('setup').addEventListener('click', e => { if (e.target === $('setup')) $('setup').close(); });   // outside it

  document.addEventListener('keydown', onKey);

  $('watch').checked = store.get('watch', false) === true;
  $('watch').addEventListener('change', e => setWatch(e.target.checked));

  // address-bar shortcut instructions
  const searchUrl = location.origin + location.pathname + '?s=%s';
  $('searchUrl').textContent = searchUrl;
  $('copyUrl').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(searchUrl); $('copyUrl').textContent = 'Copied'; }
    catch { $('copyUrl').textContent = 'Copy failed'; }
    setTimeout(() => { $('copyUrl').textContent = 'Copy'; }, 1500);
  });
  if (DEMO) $('exampleLink').href = '?s=dnd&demo';

  // pop-out
  if ('documentPictureInPicture' in window) {
    $('pipBtn').hidden = false;
    $('pipBtn').addEventListener('click', togglePip);
  }

  // install as an app
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installEvent = e;
    $('installBtn').hidden = false;
    $('installHint').hidden = true;
  });
  $('installBtn').addEventListener('click', async () => {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    $('installBtn').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('installBtn').hidden = true; log('installed as an app'); });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  // Trusted Types: the only script URL this page may ever create is its own service worker.
  let url = 'sw.js';
  if (window.trustedTypes && trustedTypes.createPolicy) {
    const policy = trustedTypes.createPolicy('sw', {
      createScriptURL: u => { if (u !== 'sw.js') throw new TypeError('blocked script URL'); return u; },
    });
    url = policy.createScriptURL('sw.js');
  }
  navigator.serviceWorker.register(url, { scope: './' }).catch(e => log('offline support unavailable: ' + e.message));
}

async function init() {
  build();

  // ?s=dnd (links, address bar, app shortcuts): set the status, then tidy the address.
  const initialHref = location.href;
  const cmd = commandFrom(initialHref);
  if (cmd !== null) {
    if (cmd.trim()) runCommand(cmd, 'link');
    const u = new URL(initialHref);
    const rest = u.search.slice(1).split('&').filter(p => p && !/^(s|status)=/.test(p));
    u.search = rest.length ? '?' + rest.join('&') : '';
    history.replaceState(null, '', u);
  }
  // An installed app that's already open gets shortcut launches here instead of a new window.
  if ('launchQueue' in window) {
    launchQueue.setConsumer(p => {
      if (!p.targetURL || p.targetURL === initialHref) return;
      const c = commandFrom(p.targetURL);
      if (c !== null) runCommand(c, 'shortcut');
    });
  }

  renderNow();
  startToday();
  showChosen();
  preview(chosen && chosen.cmd);
  registerServiceWorker();

  if (DEMO) {
    $('demoTools').hidden = false;
    $('simOutage').addEventListener('click', () => setOutage({ description: 'Major System Outage (simulated)' }));
    $('simClear').addEventListener('click', () => setOutage(null));
    $('connectBtn').addEventListener('click', () => { const p = demoPort(); lights.push(p); usePort(p, 'Connected'); });
    log('demo mode: nothing is sent to a real light');
  } else if (!('serial' in navigator)) {
    $('unsupported').hidden = false;
    $('connectBtn').hidden = true;
  } else {
    $('connectBtn').addEventListener('click', connect);
    // Reconnect to a light this site was allowed to use before.
    await refreshLights();
    const last = rememberedLight();
    if (last) await usePort(last, 'Reconnected');
    else if (lights.length) setConn('', 'Choose a light');
    navigator.serial.addEventListener('connect', e => { if (!port || port === e.target) usePort(e.target, 'Plugged in'); else refreshLights(); });
    navigator.serial.addEventListener('disconnect', async e => {
      if (e.target === port) { port = null; lastSent = null; setConn('err', 'Light unplugged'); log('light unplugged'); }
      await refreshLights();
      if (port) setConn('ok', `Connected: ${portName(port)}`);
    });
  }

  if ($('watch').checked) setWatch(true);
}

init();
