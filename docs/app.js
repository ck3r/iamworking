// Status light web app: drives a fit-statUSB over Web Serial.
// Loaded as a module (strict mode, deferred). No HTML is ever built from strings:
// the page's security policy enforces Trusted Types, so the DOM is built node by node.
import {
  STATUSES, OUTAGE_CMD, HEX_RE, MAX_NAME, isValidCmd, clip, parseCmd, pulseCmd, sanitizeChosen,
  resolveCommand, drawLight, writeToPort, fetchClaudeStatus,
} from './core.js';
import {
  KEYS, listStatuses, saveStatus, removeStatus, setKey, setOrder, resetBuiltIns, nameProblem, wordProblem, toWord, findOwn, freeKey, isOwn, isOwnCmd, shareWord,
} from './statuses.js';
import { COLORS, colorStatus, blinks, paintMark, screen } from './colors.js';
import { frameAt, steadyColor } from './pulse.js';
import { createDial } from './dial.js';
import { drawWheel } from './wheel.js';
import { createTitle } from './title.js';
import { cleanDay, addEntry, totals, duration, blocks, cleanWorkday, cleanZone, wallTime } from './today.js';
import {
  DAY, STEP, MAX_AHEAD, dayKey, parseDay, addDays, dayText, cleanPlans, paint, plannedAt, nextPlanned, plannedTotals, follow, planToLink, planFromLink,
} from './plan.js';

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
  set(k, v) { if (this.deleted) return; try { localStorage.setItem('statuslight.' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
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
let zone = cleanZone(store.get('zone', null));   // the time zone to show, or undefined for the computer's own
let lights = [];                             // the attached lights this site may use
let statuses = listStatuses(store.get('statuses', null));   // built-in and your own, in order
let chosen = loadChosen();                   // { id, name, cmd }
let outage = null;                           // { description } while an outage is on
let outageDismissed = false;
let watchTimer = null;
let pipWin = null;                           // the pop-out window while it's open
let lastSent = null;

// Only trust saved values that still look like something this app would have saved.
function loadChosen() {
  return cleanStatus(store.get('chosen', null));
}
// One of your own statuses is looked up, so it shows its latest name and color. If it was deleted,
// its color stays.
function cleanStatus(c) {
  if (!c || !isOwn(c.id)) return sanitizeChosen(c);
  const s = statuses.find(x => x.id === c.id);
  return s ? { id: s.id, name: s.name, cmd: s.cmd } : sanitizeChosen({ ...c, id: 'custom' });
}

// ---- log & errors ---------------------------------------------------------
function log(msg) {
  const t = new Date().toLocaleTimeString([], { timeZone: zone });
  const el = $('log');
  el.textContent = (`${t}  ${msg}\n` + el.textContent).split('\n').slice(0, 60).join('\n');
}
function showError(msg) {
  const b = $('error');
  b.textContent = msg || '';
  b.hidden = !msg;
  $('lightsSaid').textContent = msg || '';   // Preferences covers the page
}
window.addEventListener('unhandledrejection', e => log('error: ' + ((e.reason && e.reason.message) || e.reason)));
document.addEventListener('securitypolicyviolation', e => console.warn('blocked by the page security policy:', e.violatedDirective, e.blockedURI));

// ---- a dot on the installed app's icon while the light is on ------------------
// The icon itself can't change. Only the app's own window sets the dot: a tab would be speaking for a light it may not have.
let badged = false;
function showBadge() {
  setBadge(!!port && !!lastSent && steadyColor(lastSent) !== '#000000');   // what the light took, not what it was asked for
}
function setBadge(on) {
  if (on === badged || !navigator.setAppBadge || matchMedia('(display-mode: browser)').matches) return;
  badged = on;
  (on ? navigator.setAppBadge() : navigator.clearAppBadge()).catch(() => {});   // only a nicety
}
window.addEventListener('pagehide', () => setBadge(false));    // nothing keeps it true once the app is closed
window.addEventListener('pageshow', e => { if (e.persisted) showBadge(); });

// ---- live favicon and title (mirror the light) ------------------------------
const favicon = $('favicon');
const DEFAULT_FAVICON = favicon.href;
const faviconCache = new Map();
let faviconNow = DEFAULT_FAVICON;

// The browser keeps the last icon it saw for this page's bookmarks. So the dark step of a blink is a dimmer
// version of the status's color, not grey: closing the page in the middle of one still leaves its color.
function faviconFor(color, ring, dim = false) {
  const key = `${color} ${ring} ${dim}`;
  if (faviconCache.has(key)) return faviconCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.beginPath();
  if (ring) {                                         // blinking, like the mark on the page
    g.globalAlpha = dim ? .45 : 1;
    g.arc(32, 32, 21, 0, Math.PI * 2);
    g.lineWidth = 14;
    g.strokeStyle = screen(color);
    g.stroke();
  } else if (color === '#000000') drawLight(g, 64, color);   // unlit: a dark dot with a rim
  else {                                              // the same plain dot as the one on the page
    g.arc(32, 32, 26, 0, Math.PI * 2);
    g.fillStyle = screen(color);
    g.fill();
  }
  const url = cv.toDataURL('image/png');
  faviconCache.set(key, url);
  return url;
}
function setFavicon(url) {
  if (url === faviconNow) return;
  faviconNow = url;
  favicon.href = url;
}

// ---- the light's color on screen: the dial, the dot, the tab icon and the pop-out ---------------
// They all follow one clock (pulse.js), started when the light itself starts on the command.
let playing = null;                          // { cmd, sent, at }
let pulseTimer = null;
function preview(cmd, sent) {
  // Without `sent` nothing was sent just now, so a blink that's already going keeps its rhythm.
  if (!cmd) playing = null;
  else if (sent || !playing || playing.cmd !== cmd) playing = { cmd, sent: sent || cmd, at: performance.now() };
  pulse();
}
function pulse() {
  clearTimeout(pulseTimer);
  const hidden = document.visibilityState === 'hidden';
  if (!playing) { paintLight(null); setFavicon(DEFAULT_FAVICON); return; }
  const still = steadyColor(playing.cmd);
  // In the background, browsers slow a tab's timers to once a second or less, so a blinking tab icon
  // could sit on its dark step and look like "off". There the icon holds the steady color; the
  // pop-out, if open, still blinks. With reduced motion nothing does.
  const animate = !REDUCED_MOTION.matches && (!hidden || !!pipWin);
  const { color, left } = animate ? frameAt(playing.sent, performance.now() - playing.at) : { color: still, left: Infinity };
  paintLight(color);
  const dark = color === '#000000';
  setFavicon(faviconFor(hidden || dark ? still : color, blinks(playing.cmd), dark && !hidden && still !== color));
  if (left !== Infinity) pulseTimer = setTimeout(pulse, left + 1);
}
// Without the time in it, the dial looks like the small marks: filled when solid, a ring when blinking.
function paintDial(color) {
  // The ring has already filled with this color, so it's there at once instead of fading in.
  const shown = painting ? brush : playing;
  $('disc').classList.toggle('now', !!shown && dial.landed(shown.cmd));
  if (painting) {                            // the dial shows the brush, not the light
    $('disc').classList.remove('filled');
    $('disc').style.backgroundColor = brush && brush.id !== 'off' ? screen(steadyColor(brush.cmd)) : '';
    return;
  }
  $('disc').classList.toggle('filled', $('clock').hidden && !(playing && blinks(playing.cmd)));
  $('disc').style.backgroundColor = color && color !== '#000000' ? screen(color) : '';
}
function paintLight(color) {
  paintDial(color);
  const lit = color && color !== '#000000' ? screen(color) : '';
  // A blinking status is a ring everywhere, so it's still clear when nothing on screen may move.
  for (const el of [$('dot'), pipWin && pipWin.document.getElementById('bulb')]) {
    if (!el) continue;
    el.style.setProperty('--lit', lit || 'var(--off)');
    el.classList.toggle('dark', !lit);
    el.classList.toggle('ring', !!playing && blinks(playing.cmd));
  }
}
REDUCED_MOTION.addEventListener('change', pulse);
document.addEventListener('visibilitychange', pulse);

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
    async forget() {},
  };
}

// Writes are queued so two quick clicks can't overlap on the port.
let queue = Promise.resolve();
const newest = new WeakMap();    // port -> its latest change; older ones still waiting are dropped
const showing = new WeakMap();   // port -> the last command sent to it
function writeLight(cmd, p = port) {
  const id = {};
  if (p) newest.set(p, id);
  const job = queue.then(async () => {
    const wanted = () => !p || newest.get(p) === id;
    if (!wanted()) return;
    // A light not used yet on this page probably shows what the page sent last time.
    const from = showing.get(p) ?? store.get('showing', null);
    if (!await writeToPort(p, cmd, { from, wanted, onSent: sent => { if (p === port) preview(cmd, sent); } })) return;
    showing.set(p, cmd);
    store.set('showing', cmd);
    if (!p.demo) log('light <- ' + cmd);
  });
  queue = job.catch(() => {});
  return job;
}

// Each light keeps its own status: { now, on }, where `on` is what "turn on" goes back to. Between
// visits they're remembered by position, like the light used last (see refreshLights).
const statusOf = new Map();                  // port -> { now, on }
let order = [];                              // the lights as the browser listed them
let choseWithoutLight = false;               // a status picked with no light connected is for the next one
function saveStatuses() {
  if (!order.length || DEMO) return;
  store.set('lightStatuses', order.map(p => statusOf.get(p) || null));
  store.set('lightNames', { ...savedNames(), [order.length]: order.map(p => nameOf.get(p) || '') });
}
function loadStatuses() {
  const saved = store.get('lightStatuses', null);
  if (!Array.isArray(saved) || saved.length !== order.length) return;
  order.forEach((p, i) => {
    const now = cleanStatus(saved[i] && saved[i].now);
    if (now) statusOf.set(p, { now, on: cleanStatus(saved[i].on) });
  });
}

// Names you gave your lights, also by position. There's one list for each number of lights, so
// unplugging one doesn't lose the names for when it's back.
const MAX_LIGHT_NAME = 24;
const nameOf = new Map();                    // port -> name
const tidyName = s => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, MAX_LIGHT_NAME) : '');
function savedNames() {
  const v = store.get('lightNames', null);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
function loadNames() {
  const saved = DEMO ? null : savedNames()[order.length];
  if (!Array.isArray(saved)) return;
  order.forEach((p, i) => {
    const name = tidyName(saved[i]);
    if (name && !nameOf.has(p) && !order.some(x => nameOf.get(x) === name)) nameOf.set(p, name);
  });
}
const lightLabel = p => nameOf.get(p) || `Light ${lightNumber(p)}`;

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
  return lights.length > 1 || nameOf.has(p) ? lightLabel(p) : hardware(p)[0];
}
// What a light is, as [model, USB ID]. The browser tells a page these two numbers and nothing else:
// not the COM port, nor anything that tells two lights of one model apart.
function hardware(p) {
  if (p.demo) return ['Demo light'];
  const i = p.getInfo ? p.getInfo() : {};
  if (!i.usbVendorId) return ['Serial device'];
  const id = [i.usbVendorId, i.usbProductId].map(n => (n || 0).toString(16).toUpperCase().padStart(4, '0')).join(':');
  return [id === '2047:03DF' ? 'fit-statUSB' : 'USB device', id];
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
  showBadge();
}

// ---- the light menu, under the dot: which light, adding one, and on or off ----
const canConnect = DEMO || 'serial' in navigator;
let ready = false;                           // until the light used last has had its chance to reconnect
function addLight() {
  if (DEMO) { const p = demoPort(); lights.push(p); usePort(p, 'Connected'); } else connect();
}
const isOff = () => !chosen || chosen.id === 'off';
const lastOn = () => (statusOf.get(port) || {}).on || cleanStatus(store.get('lastOn', null)) || STATUSES.find(s => s.id === 'available');
function renderLights() {
  const row = (label, act, { mark, current, peek, does } = {}) => {
    const b = h(document, 'button', { type: 'button' }, mark || h(document, 'span', { className: 'gap' }),
      h(document, 'span', { className: 'name' }, label), ...(peek ? [h(document, 'span', { className: 'peek' }, peek)] : []),
      ...(does ? [h(document, 'span', { className: 'peek does' }, does)] : []));
    if (current) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => { openMenu('light', false, true); act(); });
    return h(document, 'li', {}, b);
  };
  const rule = () => h(document, 'li', { className: 'rule', attrs: { role: 'separator' } });
  // Clicking another light switches to it; clicking the one in use turns it off, or back on.
  const flip = () => choose(isOff() ? lastOn() : STATUSES.find(s => s.id === 'off'));
  const paired = lights.map(p => row(lightLabel(p).toLowerCase(), () => (p === port ? flip() : usePort(p, 'Switched')), {
    current: p === port, does: p === port ? (isOff() ? 'turn on' : 'turn off') : '', peek: statusOf.has(p) ? crumbWord(statusOf.get(p).now) : '',
    mark: paintMark(h(document, 'span'), statusOf.has(p) ? statusOf.get(p).now.cmd : null),
  }));
  // On a phone the site's name is hidden, so its pages are reached from here.
  const pages = row('site pages', () => $('siteNav').showPopover());
  pages.className = 'narrow';
  $('lightMenu').replaceChildren(
    ...(paired.length ? paired : [h(document, 'li', { className: 'note' }, connState.text.toLowerCase())]),
    ...(canConnect && !lights.length ? [row('connect light', addLight)] : []),
    rule(),
    pages,
    row('manage', () => openLink('lights')));
  $('lightBtn').setAttribute('aria-label', `Light menu. ${connState.text}`);
  $('lightBtn').title = connState.text;
  // Until a light is connected, the way to do it is in the bar too.
  $('connectBtn').hidden = !ready || !canConnect || !!port;
  $('connectBtn').textContent = lights.length ? 'Choose light' : 'Connect light';
  renderLightList();
}

// ---- Preferences > Lights: name, find, use, add and remove ----
const lightRows = new Map();                 // port -> { li, update }, kept so a name being typed isn't disturbed
const FIND_MS = 3000;
function renderLightList() {
  for (const p of [...lightRows.keys()]) if (!lights.includes(p)) lightRows.delete(p);
  for (const p of lights) if (!lightRows.has(p)) lightRows.set(p, lightRow(p));
  const rows = lights.map(p => lightRows.get(p));
  const list = $('lightList');
  if (rows.length !== list.children.length || rows.some((r, i) => r.li !== list.children[i])) list.replaceChildren(...rows.map(r => r.li));
  for (const r of rows) r.update();
  $('lightsNote').textContent = !canConnect ? "This browser can't talk to USB lights. Use Chrome or Edge on a computer."
    : rows.length ? 'The page controls the light in use. Each one keeps its own status.' : 'No light yet. Plug one in, then add it here.';
  $('lightsHelp').hidden = !rows.length;
  $('prefsAddLight').hidden = !canConnect;
}
function lightRow(p) {
  const mark = h(document, 'span');
  const name = h(document, 'input', { type: 'text', maxLength: MAX_LIGHT_NAME, autocomplete: 'off' });
  const state = h(document, 'span', { className: 'state' });
  const button = text => h(document, 'button', { type: 'button', className: 'btn quiet' }, text);
  const use = button('Use'), find = button('Find'), remove = button('Remove');
  name.addEventListener('change', () => {
    const next = tidyName(name.value);
    const taken = next && lights.some(x => x !== p && lightLabel(x).toLowerCase() === next.toLowerCase());
    if (taken) showError(`Another light is already called ${next}.`);
    else {
      if (next) nameOf.set(p, next); else nameOf.delete(p);
      showError('');
      saveStatuses();
    }
    name.value = nameOf.get(p) || '';
    if (p === port) setConn(connState.state, `Connected: ${portName(p)}`); else renderLights();
  });
  use.addEventListener('click', () => usePort(p, 'Switched'));
  find.addEventListener('click', async () => {
    find.disabled = true;
    await findLight(p);
    find.disabled = false;
  });
  remove.addEventListener('click', () => {
    if (remove.textContent === 'Remove') remove.textContent = 'Remove this light?'; else removeLight(p);
  });
  remove.addEventListener('blur', () => { remove.textContent = 'Remove'; });
  const [model, id] = hardware(p);
  const made = h(document, 'p', { className: 'hardware' }, model, ...(id ? [' ', h(document, 'span', {}, `USB ${id}`)] : []));
  const li = h(document, 'li', {}, mark, name, state, made, h(document, 'div', { className: 'buttons' }, use, find, remove));
  return { li, update() {
    const label = lightLabel(p), s = statusOf.get(p);
    paintMark(mark, s ? s.now.cmd : null);
    state.textContent = s ? s.now.name : 'Not used yet';
    name.placeholder = `Light ${lightNumber(p)}`;
    if (document.activeElement !== name) name.value = nameOf.get(p) || '';
    name.setAttribute('aria-label', `Name of ${label}`);
    use.disabled = p === port;
    use.textContent = p === port ? 'In use' : 'Use';
    use.setAttribute('aria-label', p === port ? `${label} is in use` : `Use ${label}`);
    find.setAttribute('aria-label', `Find ${label}`);
    remove.hidden = !p.forget;
  } };
}
// Blink one light white, then give it back its own status. One that was never used here goes off.
async function findLight(p) {
  try {
    await writeLight(pulseCmd('#FFFFFF'), p);
    showError('');
    await new Promise(r => setTimeout(r, FIND_MS));
    if (!lights.includes(p)) return;
    if (p === port) await apply({ force: true });
    else await writeLight(statusOf.has(p) ? statusOf.get(p).now.cmd : '#000000', p);
  } catch (e) {
    showError(`Couldn't reach ${lightLabel(p)}: ${e.message}.`);
    if (p === port) pulse();
  }
}
// Everything this page has saved, and its permission to use the lights. Then it starts afresh.
async function deleteEverything() {
  store.deleted = true;                      // nothing is saved again on the way out
  for (const k of Object.keys(localStorage)) if (k.startsWith('statuslight.')) localStorage.removeItem(k);
  await queue;
  for (const p of lights) { try { if (p.forget) await p.forget(); } catch (e) { log('error: ' + e.message); } }
  location.replace(location.pathname);
}

// Take back the browser's permission for a light. It keeps showing what it shows now.
async function removeLight(p) {
  const label = lightLabel(p);
  try {
    await queue;
    await p.forget();
  } catch (e) {
    showError(`Couldn't remove ${label}: ${e.message}.`);
    return;
  }
  lights = lights.filter(x => x !== p);
  statusOf.delete(p);
  nameOf.delete(p);
  const current = p === port;
  if (current) { port = null; lastSent = null; }
  await refreshLights();
  saveStatuses();
  if (current) setConn('', lights.length ? 'Choose a light' : 'No light connected');
  else if (port) setConn('ok', `Connected: ${portName(port)}`);
  log(`removed ${label}`);
  $('prefsAddLight').focus();
}

async function refreshLights() {
  const found = DEMO ? lights : (await navigator.serial.getPorts()).filter(p => p.connected !== false);
  lights = [...found];
  order = found;
  for (const p of [...lightNumbers.keys()]) if (!lights.includes(p)) lightNumbers.delete(p);
  lights.forEach(lightNumber);
  loadNames();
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
  // Switching to a light brings back its own status. A new one takes the current status.
  const own = statusOf.get(p);
  if (own && (how === 'Switched' || how === 'Connected') && !choseWithoutLight) {
    if (own.now.cmd !== (chosen && chosen.cmd) || own.now.name !== chosen.name) setChosen(own.now);
  } else if (chosen) statusOf.set(p, { on: own && own.on, now: chosen });
  choseWithoutLight = false;
  saveStatuses();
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
  if (!want || !port || (!force && want.cmd === lastSent)) { preview(want && want.cmd); return; }
  // The screen changes when the light does. If the light can't be reached, it doesn't wait for long.
  const late = setTimeout(() => { const w = effective(); if (w && w.cmd === want.cmd) preview(want.cmd); }, 3000);
  try {
    await writeLight(want.cmd);
    lastSent = want.cmd;
    showError('');
  } catch (e) {
    const w = effective();
    preview(w && w.cmd);
    lastSent = null;
    showError(/timed out/.test(e.message) ? `${lights.length > 1 ? lightLabel(port) : 'The light'} isn't responding. Unplug it for 5 seconds, then plug it back in.`
      : `Couldn't change the light: ${e.message}. If it was unplugged, plug it back in; if another program is using it, try again.`);
    log('error: ' + e.message);
  } finally {
    clearTimeout(late);
    showBadge();
  }
}

function choose(s) {
  if (!s || !isValidCmd(s.cmd)) return;
  const on = chosen && chosen.id !== 'off' ? chosen : null;         // what "turn on" goes back to
  if (on) store.set('lastOn', on);
  const now = { id: s.id, name: clip(s.name, MAX_NAME), cmd: s.cmd };
  if (port) { statusOf.set(port, { now, on: on || (statusOf.get(port) || {}).on }); saveStatuses(); }
  else choseWithoutLight = true;
  setChosen(now);
  apply({ force: true });   // a click always resends, in case something else changed the light
}
// Make this the page's status, without sending it.
function setChosen(status) {
  chosen = status;
  store.set('chosen', chosen);
  store.set('today', addEntry(store.get('today', []), chosen, Date.now(), zone));
  showChosen();
}

// ---- the trail at the top: iamwork.ing / dnd, which is also the status's own short link ----
function crumbWord(s) {
  if (STATUSES.some(x => x.id === s.id)) return s.id;
  const own = statuses.find(x => x.id === s.id);
  return (own && own.word) || s.name.toLowerCase();
}
function renderCrumb(want) {
  $('crumbName').textContent = want ? crumbWord(want) : 'set status';
  $('crumb').classList.toggle('unset', !want);
  $('crumb').setAttribute('aria-label', want ? `Status: ${[...new Set([crumbWord(want), want.name.toLowerCase()])].join(', ')}. Change it` : 'Set status');   // starts with what's on screen, for voice control
  for (const b of $('crumbMenu').querySelectorAll('button')) {
    b.disabled = !!chosen && chosen.id === b.dataset.id;
    if (b.disabled) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  }
}
// The bar's menus. Each opens just below the bar, the first two with their rows straight under what opened them.
const MENUS = {
  light: { button: 'lightBtn', menu: 'lightMenu', from: 'dot', to: 'li:last-child button > :first-child' },
  status: { button: 'crumb', menu: 'crumbMenu', from: 'crumbName', to: '.name' },
  share: { button: 'shareBtn', menu: 'shareMenu', fill: fillShareMenu },
};
function openMenu(which, open, moveFocus = false) {
  const button = $(MENUS[which].button), menu = $(MENUS[which].menu);
  if (open === !menu.hidden) return;
  if (open) for (const other of Object.keys(MENUS)) if (other !== which) openMenu(other, false);
  if (open) MENUS[which].fill?.();
  menu.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  if (!open) { if (moveFocus) button.focus(); return; }
  if (MENUS[which].from) {
    menu.style.left = '0px';
    const nav = menu.parentElement.getBoundingClientRect();
    const left = $(MENUS[which].from).getBoundingClientRect().left - menu.querySelector(MENUS[which].to).getBoundingClientRect().left;
    const room = document.documentElement.clientWidth - nav.left - menu.offsetWidth - 12;
    menu.style.left = `${Math.round(Math.min(left, room))}px`;
  }
  menu.querySelector('button:enabled').focus({ preventScroll: true });
}
// A link to the status you're on, made each time the menu opens.
function fillShareMenu() {
  const word = chosen ? shareWord(chosen) : '', url = new URL(word || '/', location.href).href;
  const row = (text, act) => {
    const name = h(document, 'span', { className: 'name' }, text), b = h(document, 'button', { type: 'button' }, h(document, 'span', { className: 'gap' }), name);
    b.addEventListener('click', () => act(name));
    return h(document, 'li', {}, b);
  };
  const copy = row('Copy link', async name => {
    try { await navigator.clipboard.writeText(url); name.textContent = 'Copied'; } catch { name.textContent = "Couldn't copy. Select the link above"; }
  });
  const send = row('Send with an app', () => {
    openMenu('share', false, true);
    navigator.share({ title: chosen ? chosen.name : 'iamwork.ing', url }).catch(() => {});   // closed without sending
  });
  const note = !chosen ? 'Set a status to share it.'
    : word === null ? "This one can't be a link. Only built-in statuses and solid colors can, so this opens the site."
    : 'Opening it sets the light of whoever opens it. It stays the same when your status changes.';
  $('shareMenu').replaceChildren(
    h(document, 'li', { className: 'link' }, paintMark(h(document, 'span'), word ? chosen.cmd : null), h(document, 'span', {}, url.replace(/^https?:\/\/|\/$/g, ''))),
    copy, ...(navigator.share ? [send] : []),
    h(document, 'li', { className: 'rule', attrs: { role: 'separator' } }), h(document, 'li', { className: 'note' }, note));
}
function fillStatusMenu() {
  const add = h(document, 'button', { type: 'button' }, $('addStatus').firstElementChild.cloneNode(true), h(document, 'span', { className: 'name' }, 'new status'));
  add.addEventListener('click', () => { openMenu('status', false, true); openEditor(); });
  $('crumbMenu').replaceChildren(...statuses.map(s => {
    const b = h(document, 'button', { type: 'button', dataset: { id: s.id } },
      paintMark(h(document, 'span'), s.cmd), h(document, 'span', { className: 'name' }, crumbWord(s)),
      ...(s.name.toLowerCase() === crumbWord(s) ? [] : [h(document, 'span', { className: 'peek' }, s.name.toLowerCase())]));
    b.addEventListener('click', () => { openMenu('status', false, true); choose(s); });
    return h(document, 'li', {}, b);
  }), h(document, 'li', { className: 'rule', attrs: { role: 'separator' } }), h(document, 'li', {}, add));
}
function buildMenus() {
  for (const [which, { button, menu }] of Object.entries(MENUS)) {
    $(button).addEventListener('click', () => openMenu(which, $(menu).hidden));
    $(menu).addEventListener('keydown', e => {
      const all = [...$(menu).querySelectorAll('button:enabled')].filter(b => b.offsetParent), i = all.indexOf(document.activeElement);
      const to = { ArrowDown: i + 1, ArrowUp: i - 1 + all.length, Home: 0, End: all.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      all[to % all.length].focus();
    });
  }
  const inside = el => ['lightMenu', 'shareMenu'].some(id => $(id).parentElement.contains(el)) && !$('prefsBtn').contains(el) && !$('connectBtn').contains(el);
  const close = moveFocus => { for (const which of Object.keys(MENUS)) openMenu(which, false, moveFocus); };
  document.querySelector('header').addEventListener('focusout', e => { if (e.relatedTarget && !inside(e.relatedTarget)) close(false); });
  document.addEventListener('pointerdown', e => { if (!inside(e.target)) close(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(true); });
  $('siteNav').addEventListener('beforetoggle', e => { if (e.newState === 'open') close(false); });
  $('connectBtn').addEventListener('click', () => { if (lights.length) openMenu('light', true); else addLight(); });
  const stuck = () => document.querySelector('header').classList.toggle('stuck', scrollY > 0);
  document.addEventListener('scroll', stuck, { passive: true });
  stuck();
}

const showTitle = createTitle(REDUCED_MOTION);
function renderNow() {
  const want = effective();
  renderCrumb(want);
  renderLights();
  if (want) showTitle(want.name);   // until there's a status, the tab keeps the page's own title
  // An installed app's window reads "iamwork.ing - Busy", and holds still: the browser adds the app's name itself.
  document.querySelector('meta[name=application-title]').content = want ? want.name : '';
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
  stage: $('stage'), knob: $('knob'), sweep: $('sweep'), ticks: $('ticks'), list: $('dial'),
  reducedMotion: REDUCED_MOTION,
  onPick: pick,
  onTap: () => openPane($('pane').hidden),
});

// While a day is being planned, the dial, its keys and the color pane pick what to paint with.
let painting = false, brush = null;          // brush: a status, or null to erase
function pick(s) { if (painting) setBrush(s); else choose(s); }
const picked = () => (painting ? brush : chosen);
const chosenIndex = () => (picked() ? statuses.findIndex(s => s.id === picked().id) : -1);
function showChosen() {
  dial.show(chosenIndex());
  renderPane();
  renderToday();
}

// The time inside the light, hours over minutes, in this computer's 12 or 24-hour style.
let clockTimer = null;
function renderClock() {
  clearTimeout(clockTimer);
  $('clock').hidden = painting || store.get('showClock', true) === false;
  pulse();
  if ($('clock').hidden) return;
  const now = new Date();
  const format = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', timeZone: zone });
  const { minute } = wallTime(now, zone);
  const parts = format.formatToParts(now);
  const part = type => (parts.find(p => p.type === type) || { value: '' }).value.padStart(2, '0');
  $('clockH').textContent = part('hour');
  $('clockM').textContent = part('minute');
  $('ampm').hidden = !format.resolvedOptions().hour12;
  $('clockAM').classList.toggle('lit', minute < 720);
  $('clockPM').classList.toggle('lit', minute >= 720);
  clockTimer = setTimeout(renderClock, 60_000 - now.getTime() % 60_000 + 20);   // just after the minute changes
}

let blink = false;   // what the color pane offers; nothing is sent until a color is picked
const swatches = COLORS.map(c => {
  const b = h(document, 'button', { type: 'button', className: 'swatch' });
  b.addEventListener('click', () => pick(colorStatus(c.hex, blink, statuses)));
  return { ...c, b };
});

function renderPane() {
  const chosen = picked();
  for (const { b, name, hex } of swatches) {
    const s = colorStatus(hex, blink, statuses);
    b.replaceChildren(paintMark(h(document, 'span'), s.cmd), name);
    if (s.id !== 'custom' && s.name !== name) b.append(h(document, 'small', {}, s.name));
    b.setAttribute('aria-pressed', String(!!chosen && s.cmd === chosen.cmd));
  }
  for (const b of $('mode').children) b.setAttribute('aria-pressed', String((b.value === 'blink') === blink));
  $('keepColor').hidden = !chosen || !isOwnCmd(chosen.cmd);
  // With a custom color no status on the dial is current, so this button names it.
  const custom = !!chosen && chosen.id === 'custom';
  $('colorsMark').hidden = !custom;
  if (custom) paintMark($('colorsMark'), chosen.cmd);
  $('colorsText').textContent = custom ? chosen.name : 'Colors';
}

function openPane(open, moveFocus = false) {
  if (open) {
    const chosen = picked();
    blink = !!chosen && blinks(chosen.cmd);
    if (chosen && chosen.id === 'custom') $('customColor').value = parseCmd(chosen.cmd)[0].color.toLowerCase();
    renderPane();
  }
  $('pane').hidden = !open;
  $('colors').setAttribute('aria-expanded', String(open));
  if (moveFocus) (open ? $('pane').querySelector('.swatch[aria-pressed=true]') || swatches[0].b : $('colors')).focus();
}

// ---- your own statuses, their order and their keys (statuses.js) ----
function changeStatuses(change) {
  store.set('statuses', change(store.get('statuses', null)));   // read again, in case another tab changed it
  statusesChanged();
}
function statusesChanged() {
  statuses = listStatuses(store.get('statuses', null));
  if (brush && isOwn(brush.id)) brush = cleanStatus(brush) || brush;
  for (const [p, s] of statusOf) statusOf.set(p, { now: cleanStatus(s.now), on: cleanStatus(s.on) });
  saveStatuses();
  const was = chosen;
  chosen = cleanStatus(chosen);
  fillStatusMenu();
  fillOrder();
  dial.setStatuses(statuses, chosenIndex());
  if (pipWin) fillPip();
  if (chosen && (chosen.id !== was.id || chosen.name !== was.name || chosen.cmd !== was.cmd)) setChosen(chosen);
  else renderPane();
  apply();                        // sends only if the light's color changed
}
window.addEventListener('storage', e => { if (e.key === 'statuslight.statuses') statusesChanged(); });

function fillKeys(select, id, key) {
  const owner = k => statuses.find(s => s.key === k && s.id !== id);
  select.replaceChildren(h(document, 'option', { value: '' }, 'No key'), ...KEYS.map(k =>
    h(document, 'option', { value: k }, k.toUpperCase() + (owner(k) ? ` (${owner(k).name})` : ''))));
  select.value = key;
}

// The list in Preferences.
function fillOrder() {
  const at = $('order').contains(document.activeElement) ? document.activeElement : null;
  const focused = at && [at.closest('li').dataset.id, at.dataset.part];
  $('order').replaceChildren(...statuses.map(orderRow));
  if (focused) $('order').querySelector(`[data-id="${focused[0]}"] [data-part="${focused[1]}"]`)?.focus();
  $('resetOrder').hidden = statuses.filter(s => !s.own).every((s, i) => s.id === STATUSES[i].id && s.key === STATUSES[i].key);
}
function orderRow(s) {
  const grip = h(document, 'button', { type: 'button', className: 'grip', title: 'Drag to reorder', dataset: { part: 'grip' },
    attrs: { 'aria-label': `Move ${s.name} with the up and down arrows` } });
  const key = h(document, 'select', { className: 'key', dataset: { part: 'key' }, attrs: { 'aria-label': `Key for ${s.name}` } });
  fillKeys(key, s.id, s.key);
  key.addEventListener('change', () => changeStatuses(saved => setKey(saved, s.id, key.value)));
  const li = h(document, 'li', { dataset: { id: s.id } }, grip, paintMark(h(document, 'span'), s.cmd), h(document, 'span', { className: 'name' }, s.name));
  if (s.own) {
    const edit = h(document, 'button', { type: 'button', className: 'btn quiet', dataset: { part: 'edit' }, attrs: { 'aria-label': `Edit ${s.name}` } }, 'Edit');
    edit.addEventListener('click', () => openEditor(s));
    li.append(edit);
  }
  li.append(key);
  grip.addEventListener('keydown', e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const next = e.key === 'ArrowUp' ? li.previousElementSibling : li.nextElementSibling;
    if (!next) return;
    if (e.key === 'ArrowUp') li.after(next); else li.before(next);
    keepOrder();
    $('orderSaid').textContent = `${s.name}, ${statuses.findIndex(x => x.id === s.id) + 1} of ${statuses.length}`;
  });
  // Dragging moves the neighbors around this row, so the row being held never leaves the page.
  grip.addEventListener('pointerdown', e => {
    if (e.button) return;
    grip.setPointerCapture(e.pointerId);
    li.classList.add('held');
    const middle = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
    const move = ev => {
      let next;
      while ((next = li.previousElementSibling) && ev.clientY < middle(next)) li.after(next);
      while ((next = li.nextElementSibling) && ev.clientY > middle(next)) li.before(next);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', () => {
      grip.removeEventListener('pointermove', move);
      li.classList.remove('held');
      keepOrder();
    }, { once: true });
  });
  return li;
}
function keepOrder() {
  const order = [...$('order').children].map(li => li.dataset.id);
  if (order.some((id, i) => id !== statuses[i].id)) changeStatuses(saved => setOrder(saved, order));
}

// The form for a new status, or for changing one of yours.
let editing = { id: null, hex: '#00FF66', blink: false, current: false };
const editCmd = () => (editing.blink ? pulseCmd(editing.hex) : editing.hex);
const editSwatches = COLORS.map(c => {
  const b = h(document, 'button', { type: 'button', title: c.name, attrs: { 'aria-label': c.name } });
  b.addEventListener('click', () => { editing.hex = c.hex; renderEditor(); });
  return { ...c, b };
});
// `s` is the status to change; `cmd` is the current color, to save as a new one.
function openEditor(s = null, cmd = null) {
  const from = s ? s.cmd : cmd || '#00FF66';
  editing = { id: s && s.id, hex: parseCmd(from)[0].color, blink: blinks(from), current: !!cmd };
  openPane(false);
  $('editorTitle').textContent = s ? 'Edit status' : 'New status';
  $('editName').value = s ? s.name : '';
  $('editWord').value = s ? s.word : '';
  fillKeys($('editKey'), editing.id, s ? s.key : freeKey(store.get('statuses', null)));
  $('editUse').hidden = !!s || !!cmd;               // the current color is already in use
  $('editSave').classList.toggle('main', !!s || !!cmd);
  $('editDelete').hidden = !s;
  $('editDelete').textContent = 'Delete';
  $('editProblem').textContent = '';
  renderEditor();
  $('editor').showModal();
  $('editName').focus();
}
function renderEditor() {
  const word = toWord($('editWord').value) || toWord($('editName').value);
  $('editWord').placeholder = toWord($('editName').value) || 'onair';
  $('editLink').textContent = word ? `Opens with ${location.host}/${word}` : 'A short word for links, like onair.';
  paintMark($('editMark'), editCmd());
  for (const { b, hex } of editSwatches) {
    paintMark(b, editing.blink ? pulseCmd(hex) : hex);
    b.setAttribute('aria-pressed', String(hex === editing.hex));
  }
  $('editColor').value = editing.hex.toLowerCase();
  for (const b of $('editMode').children) b.setAttribute('aria-pressed', String((b.value === 'blink') === editing.blink));
}
function saveEditor(use) {
  const status = { id: editing.id, name: $('editName').value, word: $('editWord').value, cmd: editCmd(), key: $('editKey').value };
  const saved = store.get('statuses', null);
  let done;
  try {
    done = saveStatus(saved, status);
  } catch (e) {
    $('editProblem').textContent = e.message;
    if (nameProblem(saved, status.name, status.id)) $('editName').focus();
    else if (wordProblem(saved, status.word, status.id)) $('editWord').focus();
    return;
  }
  changeStatuses(() => done.saved);
  $('editor').close();
  const s = statuses.find(x => x.id === done.id);
  if (!s) { showError("Couldn't save the status: this browser isn't letting the page store anything."); return; }
  log(`${editing.id ? 'changed' : 'added'} status: ${s.name}`);
  if (!editing.id && (use || editing.current)) pick(s);
}
function buildStatuses() {
  fillStatusMenu();
  fillOrder();
  dial.setStatuses(statuses, chosenIndex());
  $('editSwatches').append(...editSwatches.map(x => x.b));
  $('addStatus').addEventListener('click', () => openEditor());
  $('prefsAdd').addEventListener('click', () => openEditor());
  $('resetOrder').addEventListener('click', () => { changeStatuses(resetBuiltIns); $('prefsAdd').focus(); });
  $('keepColor').addEventListener('click', () => openEditor(null, picked().cmd));
  for (const id of ['editName', 'editWord']) $(id).addEventListener('input', () => { $('editProblem').textContent = ''; renderEditor(); });
  $('editColor').addEventListener('input', e => { editing.hex = e.target.value.toUpperCase(); renderEditor(); });
  for (const b of $('editMode').children) b.addEventListener('click', () => { editing.blink = b.value === 'blink'; renderEditor(); });
  $('editorForm').addEventListener('submit', e => { e.preventDefault(); saveEditor(!!e.submitter && e.submitter.value === 'use'); });
  $('editDelete').addEventListener('click', () => {
    if ($('editDelete').textContent === 'Delete') { $('editDelete').textContent = 'Delete for good?'; return; }
    changeStatuses(saved => removeStatus(saved, editing.id));
    $('editor').close();
    log('deleted a status');
  });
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

// The timeline is one long line. The current block sits in the first place, beside the date, and
// past blocks fade out underneath the date. Scrolling brings them back; after a while without any
// scrolling or pointing, it returns to the current block.
const RETURN_MS = 8000;
let browsing = false, pointing = false, returnTimer = null, stripGoal = null;
function goToNow(smooth) {
  const block = $('blocks').querySelector('.current');
  if (expanded()) return;
  stripGoal = null;
  // Outside working hours no block is current, so the line rests at the start of the workday.
  $('strip').scrollTo({ left: block ? block.offsetLeft - $('blocks').firstElementChild.offsetLeft : 0, behavior: smooth && !REDUCED_MOTION.matches ? 'smooth' : 'instant' });
}
const expanded = () => $('day').classList.contains('expanded');
// Every block at once, wrapped over several lines with nothing faded, or the one-line strip.
function expandDay(on, keep = true) {
  if (keep) store.set('wholeDay', on);
  clearTimeout(returnTimer);
  browsing = false;
  $('tip').hidden = true;
  $('day').classList.toggle('expanded', on);
  $('expand').textContent = on ? 'Show one line' : 'Expand';
  $('expand').setAttribute('aria-expanded', String(on));
  goToNow(false);
  renderScroller();
}
function browse() {
  if (expanded() || stripSize().max < 1) return;
  browsing = true;
  $('tip').hidden = true;
  clearTimeout(returnTimer);
  returnTimer = setTimeout(() => {
    if (pointing) { browse(); return; }
    browsing = false;
    goToNow(true);
  }, RETURN_MS);
}
// The scroll bar covers the blocks only, not the part of the line underneath the date.
function stripSize() {
  const strip = $('strip'), first = $('blocks').firstElementChild, lead = first ? first.offsetLeft - strip.offsetLeft : 0;
  return { lead, total: strip.scrollWidth - lead, shown: strip.clientWidth - lead, max: strip.scrollWidth - strip.clientWidth };
}
function renderScroller() {
  const { lead, total, shown, max } = stripSize();
  $('scroller').hidden = expanded() || max < 1;
  if ($('scroller').hidden) return;
  $('thumb').style.left = `${$('strip').scrollLeft / total * 100}%`;
  $('thumb').style.width = `${shown / total * 100}%`;
  const dot = $('blocks').querySelector('.now');
  $('scrollNow').hidden = !dot;
  if (dot) $('scrollNow').style.left = `${(dot.getBoundingClientRect().left + dot.offsetWidth / 2 - $('blocks').getBoundingClientRect().left - lead) / total * 100}%`;
}
// The scroll bar shows while someone scrolls, but not when the line moves by itself.
let activeTimer = null;
function showScroller() {
  if (!browsing) return;
  $('scroller').classList.add('active');
  clearTimeout(activeTimer);
  activeTimer = setTimeout(() => $('scroller').classList.remove('active'), 800);
}
function buildScroller(onWheel) {
  const bar = $('scroller'), strip = $('strip');
  bar.addEventListener('wheel', onWheel, { passive: false });
  bar.addEventListener('pointerenter', e => { pointing = e.pointerType === 'mouse'; });
  bar.addEventListener('pointerleave', () => { pointing = false; });
  bar.addEventListener('pointerdown', e => {
    if (e.button) return;
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('drag');
    const thumb = $('thumb').getBoundingClientRect();
    // Grab the handle where it was pressed; pressing elsewhere on the line brings its middle there.
    const held = e.clientX >= thumb.left && e.clientX <= thumb.right ? e.clientX - thumb.left : thumb.width / 2;
    const move = ev => {
      const r = bar.getBoundingClientRect();
      browse();
      stripGoal = null;
      strip.scrollTo({ left: (ev.clientX - held - r.left) / r.width * stripSize().total, behavior: 'instant' });
    };
    const end = () => {
      bar.classList.remove('drag');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', end);
      bar.removeEventListener('pointercancel', end);
    };
    move(e);
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  });
}
function buildStrip() {
  const strip = $('strip');
  const onWheel = e => {
    if (expanded()) return;
    if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { browse(); return; }   // already sideways
    const max = strip.scrollWidth - strip.clientWidth;
    const delta = e.deltaMode ? e.deltaY * 40 : e.deltaY;
    const from = stripGoal ?? strip.scrollLeft;
    const to = Math.max(0, Math.min(max, from + delta));
    if (Math.abs(to - from) < 1) return;                  // at either end the page scrolls as usual
    e.preventDefault();
    browse();
    const notch = Math.abs(delta) >= 50 && !REDUCED_MOTION.matches;   // a mouse wheel, not a trackpad
    stripGoal = notch ? to : null;
    strip.scrollTo({ left: to, behavior: notch ? 'smooth' : 'instant' });
  };
  strip.addEventListener('wheel', onWheel, { passive: false });
  buildScroller(onWheel);
  strip.addEventListener('scrollend', () => { stripGoal = null; });
  strip.addEventListener('scroll', () => { $('tip').hidden = true; renderScroller(); showScroller(); }, { passive: true });
  strip.addEventListener('touchmove', browse, { passive: true });
  strip.addEventListener('keydown', e => { if (/^(Arrow|Home|End|Page)/.test(e.key)) browse(); });
  strip.addEventListener('pointerenter', e => { pointing = e.pointerType === 'mouse'; });
  strip.addEventListener('pointerleave', () => { pointing = false; $('tip').hidden = true; });
  new ResizeObserver(() => { if (!browsing) goToNow(false); renderScroller(); }).observe(strip);
}

// The wheel and the list of totals point at each other. The middle shows the one pointed at, or all of today.
let dayTotals = [], pointedAt = null;
function pointAt(name) {
  const x = dayTotals.find(t => t.name === name);
  const all = dayTotals.reduce((n, t) => n + t.ms, 0);
  pointedAt = x ? name : null;
  for (const el of document.querySelectorAll('#wheel g, #totals li')) el.classList.toggle('dim', !!x && el.dataset.name !== name);
  const share = x && all ? x.ms / all * 100 : 0;
  $('wheelName').textContent = x ? x.name : viewed ? 'Planned' : 'Today';
  $('wheelTime').textContent = duration(x ? x.ms : all);
  $('wheelShare').textContent = !x ? '' : share < 1 ? 'under 1%' : `${Math.round(share)}%`;
}

let shownBlock = null;
const workday = () => cleanWorkday(store.get('workday', null));
let allHours = false;   // the Now button was used outside working hours: show the full day, without changing the setting
const workdayShown = () => workday().on && !allHours;
const timeOf = min => new Date(2000, 0, 1, 0, min).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function setWorkday(change) {
  store.set('workday', cleanWorkday({ ...workday(), ...change }));
  clearTimeout(returnTimer);
  browsing = allHours = false;
  shownBlock = null;
  renderWorkday();
  renderToday();
}
// Time zones by region, with the city first so that typing it finds it.
function fillZones() {
  const select = $('zone');
  const own = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const groups = new Map();
  for (const z of new Set([...Intl.supportedValuesOf('timeZone'), 'UTC', ...(zone ? [zone] : [])])) {
    const parts = z.replaceAll('_', ' ').split('/');
    const region = parts.length > 1 ? parts.shift() : 'Other';
    if (!groups.has(region)) groups.set(region, []);
    groups.get(region).push(h(document, 'option', { value: z }, parts.reverse().join(', ')));
  }
  select.replaceChildren(h(document, 'option', { value: '' }, `Automatic (${own.replaceAll('_', ' ')})`),
    ...[...groups].map(([label, options]) => h(document, 'optgroup', { label }, ...options.sort((a, b) => a.text.localeCompare(b.text)))));
  select.value = zone || '';
}
function setZone(name) {
  zone = cleanZone(name);
  store.set('zone', zone || null);
  clearTimeout(returnTimer);
  browsing = allHours = false;
  shownBlock = null;
  renderWorkday();
  renderClock();
  startToday();
}
function showNow() {
  clearTimeout(returnTimer);
  browsing = false;
  if (viewed) goToDay(null);
  if (!$('blocks').querySelector('.current')) {
    allHours = true;
    renderWorkday();
    renderToday();
  }
  if (expanded()) $('blocks').querySelector('.current')?.scrollIntoView({ block: 'center', behavior: REDUCED_MOTION.matches ? 'instant' : 'smooth' });
  else goToNow(true);
}
function renderWorkday() {
  const w = workday();
  const fill = (select, from, to, value) => {
    const options = [];
    for (let m = from; m <= to; m += 30) options.push(h(document, 'option', { value: String(m) }, timeOf(m)));
    select.replaceChildren(...options);
    select.value = String(value);
  };
  fill($('workdayStart'), 0, w.end - 30, w.start);        // the start is always before the end
  fill($('workdayEnd'), w.start + 30, 24 * 60, w.end);
  $('workdayOn').checked = w.on;
  $('workdayBtn').setAttribute('aria-pressed', String(workdayShown()));
  $('workdayBtn').title = `${workdayShown() ? 'Showing' : 'Show'} only ${timeOf(w.start)} to ${timeOf(w.end)}. Change the hours in Preferences.`;
}
// What the marks on the timeline show: the status then, or a smaller mark for what's planned.
function dressDot(dot, entry, planned) {
  paintMark(dot, entry ? entry.cmd : planned ? planned.cmd : null);
  dot.classList.toggle('planned', !!planned);
}
function renderToday() {
  $('tip').hidden = true;
  const now = Date.now();
  const today = todayKey();
  if (viewed && viewed <= today) viewed = null;      // the day being planned has begun
  const key = viewed || today, plan = planFor(key);
  const day = cleanDay(store.get('today', []), now, zone);
  const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: zone });
  const wall = wallTime(now, zone);
  const work = { ...workday(), on: workdayShown() };
  const shown = blocks(day, now, work.on ? work : undefined, zone, { plan, date: viewed ? parseDay(viewed) : undefined });
  const current = `${key} ${shown.findIndex(b => b.isNow)}`;
  const date = parseDay(key);
  const set = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };   // it's read aloud when it changes
  set('dateDay', String(date.day));
  set('dateMonth', dayText(key, { month: 'long' }));
  set('dateWeekday', dayText(key, { weekday: 'short' }));
  set('dateYear', String(date.year));
  $('prevDay').disabled = !viewed;
  $('nextDay').disabled = key === addDays(today, MAX_AHEAD);
  $('nowBtn').textContent = viewed ? 'Today' : 'Now';
  $('nowBtn').title = viewed ? 'Back to today' : 'Go to the current time';
  $('blocks').replaceChildren(...shown.map(block => h(document, 'div', { className: block.isNow ? 'block current' : 'block' },
    h(document, 'p', {}, clock(block.t)),
    h(document, 'div', {}, ...block.slots.map(slot => {
      const dot = h(document, 'span', { dataset: { min: String(slot.min) } });
      dressDot(dot, slot.entry, slot.planned);
      dot.classList.toggle('now', slot.isNow);
      dot.classList.toggle('later', slot.later);
      dot.classList.toggle('past', !!slot.entry && !slot.isNow);
      dot.addEventListener('pointerenter', () => {
        if (stroke) return;
        const p = slot.later && plannedAt(planFor(key), slot.min);
        showTip(dot, clock(slot.t), slot.entry ? slot.entry.name : p ? `${p.name} (planned)` : slot.later ? 'Nothing planned' : 'Nothing recorded');
      });
      return dot;
    })))));
  dayTotals = viewed ? plannedTotals(plan) : totals(day, now);
  $('wheel').hidden = !dayTotals.length;
  drawWheel($('wheel').querySelector('svg'), dayTotals);
  $('totals').replaceChildren(...dayTotals.map(x =>
    h(document, 'li', { dataset: { name: x.name } }, paintMark(h(document, 'span'), x.cmd), x.name, h(document, 'b', {}, duration(x.ms)))));
  pointAt(pointedAt);
  const { minute } = wall;
  renderLine(day, planFor(today), minute);
  const on = plannedAt(plan, minute), next = nextPlanned(plan, minute);
  const followed = on && chosen && on.cmd === chosen.cmd && on.name === chosen.name;
  const coming = next ? `${followed && next.from === on.to ? 'Then' : 'Next:'} ${next.name} at ${timeOf(next.from)}.` : '';
  if (painting) renderPainter(key, plan);
  else $('read').textContent = viewed ? (plan.length ? 'The light follows this plan while the page is open.' : 'Nothing planned. Use the pencil to paint this day.')
    : followed ? `${on.name} until ${timeOf(on.to)}. ${coming}`
    : coming || (work.on && minute >= work.end ? `Your workday ended at ${timeOf(work.end)}.`
    : work.on && minute < work.start ? `Your workday starts at ${timeOf(work.start)}.`
    : day.length ? 'Each dot is five minutes, each column half an hour. Rings are blinking.' : 'Choose a status to start your day.');
  $('clearDay').hidden = viewed ? !plan.length : !day.length;
  $('clearDay').textContent = viewed ? 'Clear plan' : 'Clear today';
  if (current !== shownBlock) {
    if (!browsing) goToNow(shownBlock !== null);
    shownBlock = current;
  }
  renderScroller();
}

// On a phone, opening the day scrolls just enough to show all of the date and its buttons, but never
// so far that the day's own heading goes under the bar.
function revealDay() {
  const date = $('date').getBoundingClientRect(), strip = $('strip').getBoundingClientRect();
  const bottom = (expanded() ? date.bottom : Math.max(date.bottom, strip.bottom)) + 12;
  const top = $('dayBar').getBoundingClientRect().top - document.querySelector('header').offsetHeight;
  const by = Math.min(bottom - innerHeight, top);
  if (by > 0) scrollBy({ top: by, behavior: REDUCED_MOTION.matches ? 'instant' : 'smooth' });
}
// ---- the day in one line: what it has shown, what's planned (fainter), and what's next ----
// The rest of the day opens under it.
function openDay(open) {
  if (open === !$('dayBody').hidden) return;
  if (!open) setPainting(false);
  store.set('dayOpen', open);
  $('dayBody').hidden = !open;
  $('day').classList.toggle('open', open);
  $('dayBar').setAttribute('aria-expanded', String(open));
  if (!open) { if (viewed) goToDay(null); return; }
  browsing = false;
  goToNow(false);
  renderScroller();
}
function renderLine(day, plan, minute) {
  const w = workday().on ? workday() : { start: 0, end: DAY };
  const past = day.map((x, i) => ({ cmd: x.cmd, from: wallTime(x.t, zone).minute, to: i + 1 < day.length ? wallTime(day[i + 1].t, zone).minute : minute }));
  // The workday, stretched to fit anything before or after it.
  const all = [w.start, w.end, minute, ...past.map(x => x.from), ...plan.map(x => x.to)];
  const start = Math.min(...all), length = Math.max(...all) - start;
  const part = (from, to, cmd, className) => {
    const el = h(document, 'span', { className });
    el.style.left = `${(from - start) / length * 100}%`;
    el.style.width = `${(to - from) / length * 100}%`;
    const color = cmd && (parseCmd(cmd).map(s => s.color).find(c => c !== '#000000') || '#000000');
    if (color) el.style.backgroundColor = screen(color);
    return el;
  };
  $('line').replaceChildren(
    ...past.filter(x => x.to > x.from).map(x => part(x.from, x.to, x.cmd, '')),
    ...plan.filter(x => x.to > minute).map(x => part(Math.max(x.from, minute), x.to, x.cmd, 'planned')),
    part(minute, minute, null, 'here'));
  const on = plannedAt(plan, minute), next = nextPlanned(plan, minute), last = day.at(-1);
  const followed = on && chosen && on.cmd === chosen.cmd && on.name === chosen.name;
  $('lineText').textContent = followed ? `${on.name} until ${timeOf(on.to)}`
    : next ? `Next: ${next.name} at ${timeOf(next.from)}`
    : last ? `${last.name} for ${duration(Date.now() - last.t)}` : 'Nothing yet';
}

// The first visit of a day starts it with the status the light already has.
function startToday() {
  if (chosen && !cleanDay(store.get('today', []), Date.now(), zone).length) store.set('today', addEntry([], chosen, Date.now(), zone));
  renderToday();
}

// ---- planning: other days, painting statuses on them, and following the plan ----
// A day being looked at, or null for today. Days gone by aren't kept, so there's only forward.
let viewed = null;
const todayKey = () => dayKey(wallTime(Date.now(), zone));
const planFor = key => cleanPlans(store.get('plans', {}), todayKey())[key] || [];
const minuteNow = () => wallTime(Date.now(), zone).minute;
function savePlan(key, plan) {
  store.set('plans', cleanPlans({ ...cleanPlans(store.get('plans', {}), todayKey()), [key]: plan }, todayKey()));
}
window.addEventListener('storage', e => { if (e.key === 'statuslight.plans') renderToday(); });
function goToDay(key) {
  const today = todayKey();
  if (key) openDay(true);
  viewed = key && key > today ? (key > addDays(today, MAX_AHEAD) ? addDays(today, MAX_AHEAD) : key) : null;
  undo = [];
  redo = [];
  lastMin = null;
  clearTimeout(returnTimer);
  browsing = allHours = false;
  shownBlock = null;
  renderWorkday();
  renderToday();
}

let stroke = null;         // { from, to, plan } while dragging
let undo = [], redo = [];  // what the day looked like before each change, and after the ones taken back
let lastBrush = null;      // what to go back to after erasing
let lastMin = null;        // where shift-click starts from
function setBrush(s) {
  brush = s && { id: s.id, name: clip(s.name, MAX_NAME), cmd: s.cmd };
  if (brush) lastBrush = brush;
  $('eraser').setAttribute('aria-pressed', String(!brush));
  showChosen();
  pulse();
}
function setPainting(on) {
  if (on === painting) return;
  if (on) openDay(true);
  painting = on;
  stroke = null;
  undo = [];
  redo = [];
  lastMin = null;
  $('day').classList.toggle('painting', on);
  $('brushIcon').hidden = !on;
  for (const id of ['paintButtons', 'paintTimes']) $(id).hidden = !on;
  $('dayButtons').hidden = on;
  $('toolRow').scrollLeft = 0;
  $('paintBtn').setAttribute('aria-pressed', String(on));
  // The whole day at once, so a stroke can run as far as it needs to.
  expandDay(on || store.get('wholeDay', false) === true, false);
  renderClock();
  if (on) setBrush(chosen && chosen.id !== 'off' ? chosen : STATUSES.find(s => s.id === 'meeting'));
  else { brush = null; showChosen(); followPlan(); }
  fadeTools();
}
const viewedKey = () => viewed || todayKey();
const firstMinute = () => (viewed ? 0 : Math.floor(minuteNow() / STEP) * STEP);   // the past can't be planned
function changePlan(change) {
  const key = viewedKey(), was = planFor(key), next = change(was);
  if (JSON.stringify(next) === JSON.stringify(was)) return false;
  undo.push(was);
  redo = [];
  savePlan(key, next);
  renderToday();
  return true;
}
function paintSpan(from, to) {
  from = Math.max(from, firstMinute());
  if (from >= to) return;
  if (!changePlan(p => paint(p, from, to, brush))) renderToday();
  $('read').textContent = `${brush ? brush.name : 'Nothing'}, ${timeOf(from)} to ${timeOf(to)}.`;
}
// The tools fade at an edge only when there's more to see past it.
function fadeTools() {
  const row = $('toolRow'), after = row.scrollWidth - row.clientWidth - row.scrollLeft;
  row.style.setProperty('--before', `${Math.min(28, row.scrollLeft)}px`);
  row.style.setProperty('--after', `${Math.max(0, Math.min(28, after))}px`);
}
function renderPainter(key, plan) {
  $('read').textContent = brush ? `Painting ${brush.name}. Drag across the dots; pick another status on the dial.` : 'Erasing. Drag across the dots.';
  $('undoPaint').disabled = !undo.length;
  $('redoPaint').disabled = !redo.length;
  $('clearPlan').disabled = $('copyPlan').disabled = !plan.length;
  fadeTools();
  const first = firstMinute(), w = workday();
  const fill = (select, from, to, start) => {
    const value = select.value === '' ? start : Number(select.value);
    select.replaceChildren(...Array.from({ length: Math.max(0, (to - from) / STEP) + 1 }, (_, i) => h(document, 'option', { value: String(from + i * STEP) }, timeOf(from + i * STEP))));
    select.value = String(Math.min(to, Math.max(from, value)));
  };
  if (document.activeElement !== $('paintFrom')) fill($('paintFrom'), first, DAY - STEP, Math.max(first, w.start));
  if (document.activeElement !== $('paintTo')) fill($('paintTo'), Number($('paintFrom').value) + STEP, DAY, Number($('paintFrom').value) + 60);
}
function buildPainter() {
  const row = $('toolRow');
  row.addEventListener('scroll', fadeTools, { passive: true });
  row.addEventListener('wheel', e => {         // an ordinary mouse wheel slides it too
    if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const was = row.scrollLeft;
    row.scrollLeft += e.deltaMode ? e.deltaY * 40 : e.deltaY;
    if (row.scrollLeft !== was) e.preventDefault();
  }, { passive: false });
  new ResizeObserver(fadeTools).observe(row);
  const dots = $('blocks');
  const minuteAt = e => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return el && dots.contains(el) && el.dataset.min !== undefined ? Number(el.dataset.min) : null;
  };
  const span = (a, b) => [Math.max(Math.min(a, b), firstMinute()), Math.max(a, b) + STEP];
  const preview = e => {
    const [from, to] = span(stroke.from, stroke.to);
    const next = paint(stroke.plan, from, to, brush), now = minuteNow();
    for (const dot of dots.querySelectorAll('.later')) dressDot(dot, null, plannedAt(next, Number(dot.dataset.min)));
    const at = dots.querySelector(`[data-min="${stroke.to}"]`);
    if (at) showTip(at, from < to ? `${timeOf(from)} to ${timeOf(to)}` : '', from < to ? (brush ? brush.name : 'Erase') : stroke.to < now ? "That's already past" : '');
  };
  dots.addEventListener('pointerdown', e => {
    if (!painting || e.button) return;
    const min = minuteAt(e);
    if (min === null) return;
    e.preventDefault();
    dots.setPointerCapture(e.pointerId);
    stroke = { from: e.shiftKey && lastMin !== null ? lastMin : min, to: min, plan: planFor(viewedKey()) };
    preview();
    const move = ev => {
      const m = minuteAt(ev);
      if (stroke && m !== null && m !== stroke.to) { stroke.to = m; preview(); }
    };
    const end = ev => {
      dots.removeEventListener('pointermove', move);
      dots.removeEventListener('pointerup', end);
      dots.removeEventListener('pointercancel', end);
      const s = stroke;
      stroke = null;
      if (!s) return;
      $('tip').hidden = true;
      lastMin = s.to;
      if (ev.type === 'pointerup') paintSpan(...span(s.from, s.to)); else renderToday();
    };
    dots.addEventListener('pointermove', move);
    dots.addEventListener('pointerup', end);
    dots.addEventListener('pointercancel', end);
  });
  const step = (from, to) => {
    if (stroke || !from.length) return;
    to.push(planFor(viewedKey()));
    savePlan(viewedKey(), from.pop());
    renderToday();
  };
  const undoLast = () => step(undo, redo), redoLast = () => step(redo, undo);
  const erase = () => setBrush(brush ? null : lastBrush);
  const cycle = by => {                      // the next or previous status on the dial
    const i = brush ? chosenIndex() : -1, n = statuses.length;
    setBrush(!brush ? lastBrush : statuses[i < 0 ? (by > 0 ? 0 : n - 1) : (i + by + n) % n]);
  };
  $('paintBtn').addEventListener('click', () => setPainting(!painting));
  $('paintDone').addEventListener('click', () => { setPainting(false); $('paintBtn').focus(); });
  $('eraser').addEventListener('click', erase);
  $('undoPaint').addEventListener('click', undoLast);
  $('redoPaint').addEventListener('click', redoLast);
  $('clearPlan').addEventListener('click', () => changePlan(() => []));
  $('paintFrom').addEventListener('change', () => renderPainter(viewedKey(), planFor(viewedKey())));
  $('paintRange').addEventListener('click', () => paintSpan(Number($('paintFrom').value), Number($('paintTo').value)));
  $('copyPlan').addEventListener('click', async () => {
    const key = viewedKey();
    try { await navigator.clipboard.writeText(location.origin + location.pathname + planToLink(key, planFor(key))); $('copyPlan').textContent = 'Copied'; }
    catch { $('copyPlan').textContent = 'Copy failed'; }
    setTimeout(() => { $('copyPlan').textContent = 'Copy link'; }, 1500);
  });
  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || e.target.closest?.('input, textarea')) return;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    // Keys by what they type or their place on the keyboard, and none that could be a status's own letter or number.
    const is = (code, ...typed) => e.code === code || typed.includes(key);
    if (is('Backslash', '\\') && !mod && !e.altKey && !e.repeat && !/^[a-z0-9]$/.test(key)) { e.preventDefault(); setPainting(!painting); return; }
    if (!painting) return;
    if (e.key === 'Escape' && $('pane').hidden && $('crumbMenu').hidden && $('lightMenu').hidden && $('shareMenu').hidden && !$('siteNav').matches(':popover-open')) setPainting(false);
    let act = null;
    if (mod && !e.altKey) act = key === 'z' ? (e.shiftKey ? redoLast : undoLast) : key === 'y' && !e.shiftKey ? redoLast : null;
    else if (!mod && !e.altKey && !/^[a-z0-9]$/.test(key)) {
      if ((key === 'backspace' || key === 'delete') && !e.repeat) act = erase;
      const by = is('BracketRight', ']', '}') ? 1 : is('BracketLeft', '[', '{') ? -1 : 0;
      if (by) act = () => cycle(by);
    }
    if (act) { e.preventDefault(); act(); }
  }, true);                // before the menus and the color pane close themselves on Escape

  // Days: the arrows, the calendar, and the link back to today
  $('prevDay').addEventListener('click', () => goToDay(addDays(viewedKey(), -1)));
  $('nextDay').addEventListener('click', () => goToDay(addDays(viewedKey(), 1)));
  $('pickDay').addEventListener('click', () => {
    const input = $('dayInput'), today = todayKey();
    Object.assign(input, { min: today, max: addDays(today, MAX_AHEAD), value: viewedKey() });
    input.showPicker();
  });
  $('dayInput').addEventListener('change', () => { if (parseDay($('dayInput').value)) goToDay($('dayInput').value); });
  $('sharedUse').addEventListener('click', useShared);
  $('sharedDay').addEventListener('change', renderShared);
}

// Change the light when the plan says so, while the page is open. See follow() in plan.js.
function followPlan() {
  if (painting) return;                      // half a plan isn't one yet
  const key = todayKey();
  const { state, set } = follow(planFor(key), key, minuteNow(), chosen, store.get('following', null));
  store.set('following', state);
  if (!set) return;
  const s = cleanStatus(set);
  if (s) { log(`plan: ${s.name}`); choose(s); }
}
let planTimer = null;
function watchPlan() {
  clearTimeout(planTimer);
  followPlan();
  planTimer = setTimeout(watchPlan, 60_000 - Date.now() % 60_000 + 50);
}

// A plan that came in a link. It's shown first and used only when you say so.
let shared = null;
function openShared(link) {
  shared = link;
  const today = todayKey(), max = addDays(today, MAX_AHEAD);
  Object.assign($('sharedDay'), { min: today, max, value: link.key && link.key >= today && link.key <= max ? link.key : today });
  $('sharedList').replaceChildren(...link.plan.map(p => h(document, 'li', {}, paintMark(h(document, 'span'), p.cmd), p.name, h(document, 'b', {}, `${timeOf(p.from)} to ${timeOf(p.to)}`))));
  renderShared();
  $('shared').showModal();
}
function renderShared() {
  const key = $('sharedDay').value, today = todayKey();
  const ok = !!parseDay(key) && key >= today && key <= addDays(today, MAX_AHEAD);
  $('sharedUse').disabled = !ok;
  $('sharedNote').textContent = !ok ? `Pick a day within the next ${MAX_AHEAD} days.` : planFor(key).length ? 'This replaces what you planned for that day.' : '';
}
function useShared() {
  const key = $('sharedDay').value;
  // Your own version of a status is used when it has the same name and color.
  savePlan(key, shared.plan.map(p => ({ ...p, id: (statuses.find(s => s.name === p.name && s.cmd === p.cmd) || p).id })));
  $('shared').close();
  goToDay(key);
  followPlan();
}

// ---- commands from links, the address bar and app shortcuts ------------------
// resolveCommand (core.js) accepts a status word, a CSS color name or a hex code.
function runCommand(text, source) {
  const shown = clip(String(text), 32);
  const s = findOwn(store.get('statuses', null), text) || resolveCommand(text);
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
function statusButton(doc, s) {
  const sw = paintMark(h(doc, 'span'), s.cmd);
  const b = h(doc, 'button', { type: 'button', className: 'status', title: s.key ? `${s.name} (${s.key.toUpperCase()})` : s.name }, sw, h(doc, 'span', {}, s.short));
  b.dataset.id = s.id;
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => choose(s));
  return b;
}

function onKey(e) {
  const t = e.target;
  if ((t.closest && t.closest('input, textarea, select')) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (document.querySelector('dialog[open]')) return;
  const s = statuses.find(x => x.key && x.key === e.key.toLowerCase());
  if (!s) return;
  e.preventDefault();
  if (e.view === window) pick(s); else choose(s);   // the pop-out always sets the light
}

function fillPip() {
  const d = pipWin.document;
  d.getElementById('pipgrid').replaceChildren(...statuses.map(s => statusButton(d, s)));
}

// ---- pop-out (Document Picture-in-Picture) --------------------------------------
function labelPip() {
  const b = $('pipBtn');
  b.title = pipWin ? 'Close the pop-out' : 'A small window that stays on top';
  b.setAttribute('aria-pressed', String(!!pipWin));
}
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
  d.body.append(
    h(d, 'div', { className: 'top' },
      h(d, 'div', { id: 'bulb', className: 'bulb', attrs: { 'aria-hidden': 'true' } }),
      h(d, 'div', { id: 'nowLabel' }),
      h(d, 'span', { id: 'conn', className: 'conn' }, h(d, 'span', { className: 'dot' }))),
    h(d, 'div', { id: 'pipgrid', className: 'pipgrid' }));
  d.addEventListener('keydown', onKey);
  win.addEventListener('pagehide', () => {
    pipWin = null;
    labelPip();
  });
  pipWin = win;
  setTheme();
  fillPip();
  labelPip();
  setConn(connState.state, connState.text);
  renderNow();
  pulse();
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
    $('watchInfo').textContent = `Last checked ${new Date().toLocaleTimeString([], { timeZone: zone })}: ${description}.`;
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

// ---- preferences: light or dark, and the tabs ----
// theme.js applies what's saved, here and before the page is first drawn.
function setTheme(choice) {
  if (choice) store.set('theme', choice);
  const theme = globalThis.applyTheme();
  for (const r of document.getElementsByName('theme')) r.checked = r.value === theme;
  if (pipWin) pipWin.document.documentElement.style.colorScheme = theme === 'auto' ? '' : theme;
}
window.addEventListener('storage', e => { if (e.key === 'statuslight.theme') setTheme(); });

function showTab(tab, moveFocus = false) {
  for (const t of $('tabs').children) {
    t.setAttribute('aria-selected', String(t === tab));
    t.tabIndex = t === tab ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = t !== tab;
  }
  $('prefs').scrollTop = 0;
  if (moveFocus) tab.focus();
}
function buildPrefs() {
  setTheme();
  $('theme').addEventListener('change', e => setTheme(e.target.value));
  const tabs = [...$('tabs').children];
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => showTab(t));
    t.addEventListener('keydown', e => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1 + tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      showTab(tabs[to % tabs.length], true);
    });
  });
  $('prefsAddLight').addEventListener('click', addLight);
  window.addEventListener('hashchange', () => openLink(location.hash));
}

// ---- links into the page: a word after # opens one part of it, such as iamwork.ing/#lights ----
const PARTS = {
  preferences: ['tabGeneral'], appearance: ['tabGeneral', 'partAppearance'], clock: ['tabGeneral', 'partClock'], workday: ['tabGeneral', 'partWorkday'],
  statuses: ['tabStatuses'], lights: ['tabLights'],
  setup: ['tabSetup'], shortcuts: ['tabSetup', 'partShortcuts'], install: ['tabSetup', 'partInstall'], outages: ['tabSetup', 'partOutages'], privacy: ['tabSetup', 'partPrivacy'], activity: ['tabSetup', 'partActivity'],
};
// The word leaves the address once it's read, so a reload doesn't open the same part again.
function openLink(hash) {
  const plan = planFromLink(hash);
  if (plan || hash.startsWith('#plan=')) {
    history.replaceState(null, '', location.pathname + location.search);
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
    if (plan) openShared(plan); else showError("That link's plan couldn't be read.");
    return;
  }
  const word = hash.replace(/^#/, '').toLowerCase();
  const part = Object.hasOwn(PARTS, word) ? PARTS[word] : null;
  if (!part && !['colors', 'new-status', 'day', 'plan'].includes(word)) return;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  for (const d of document.querySelectorAll('dialog[open]')) if (!part || d.id !== 'prefs') d.close();
  if (word === 'colors') { openPane(true, true); return; }
  if (word === 'new-status') { openEditor(); return; }
  if (word === 'day') { openDay(true); $('dayBar').scrollIntoView({ block: 'start' }); return; }
  if (word === 'plan') { setPainting(true); $('tools').scrollIntoView({ block: 'center' }); return; }
  if (!$('prefs').open) $('prefs').showModal();
  showTab($(part[0]), true);
  // Below the bar, which stays in place while the rest scrolls.
  if (part[1]) $('prefs').scrollTop = $(part[1]).offsetTop - $('prefs').querySelector('.bar').offsetHeight;
}

// ---- setup ------------------------------------------------------------------
function build() {
  $('swatches').append(...swatches.map(x => x.b));
  for (const b of $('mode').children) b.addEventListener('click', () => { blink = b.value === 'blink'; renderPane(); });
  $('customColor').addEventListener('change', e => {
    const hex = e.target.value.toUpperCase();
    if (HEX_RE.test(hex)) pick(colorStatus(hex, blink, statuses));
  });
  $('colors').addEventListener('click', () => openPane($('pane').hidden, true));
  $('paneClose').addEventListener('click', () => openPane(false, true));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('pane').hidden) openPane(false, true); });
  document.addEventListener('pointerdown', e => { if (!$('pane').hidden && !e.target.closest('#pane, #knob, #colors')) openPane(false); });

  buildMenus();
  buildStatuses();
  buildPrefs();
  buildStrip();
  buildPainter();
  for (const el of [$('wheel'), $('totals')]) {
    el.addEventListener('pointerover', e => pointAt(e.target.closest('[data-name]')?.dataset.name));
    el.addEventListener('pointerleave', () => pointAt(null));
  }
  renderWorkday();
  fillZones();
  $('zone').addEventListener('change', e => setZone(e.target.value));
  $('showClock').checked = store.get('showClock', true) !== false;
  $('showClock').addEventListener('change', e => { store.set('showClock', e.target.checked); renderClock(); });
  $('nowBtn').addEventListener('click', showNow);
  $('workdayBtn').addEventListener('click', () => setWorkday({ on: !workdayShown() }));
  $('workdayOn').addEventListener('change', e => setWorkday({ on: e.target.checked }));
  $('workdayStart').addEventListener('change', e => setWorkday({ start: Number(e.target.value) }));
  $('workdayEnd').addEventListener('change', e => setWorkday({ end: Number(e.target.value) }));
  $('expand').addEventListener('click', () => expandDay(!expanded()));
  expandDay(store.get('wholeDay', false) === true);
  openDay(store.get('dayOpen', false) === true);
  $('dayBar').addEventListener('click', () => {
    openDay($('dayBody').hidden);
    if (!$('dayBody').hidden && matchMedia('(max-width: 640px), (pointer: coarse)').matches) revealDay();
  });
  $('clearDay').addEventListener('click', () => {
    if (viewed) { savePlan(viewed, []); renderToday(); } else { store.set('today', []); startToday(); }
  });
  renderClock();
  setInterval(() => { if (document.visibilityState !== 'hidden') startToday(); }, 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden') { renderClock(); watchPlan(); startToday(); } });

  for (const id of ['prefs', 'editor', 'shared']) {
    $(`${id}Btn`)?.addEventListener('click', () => $(id).showModal());
    $(`${id}Close`).addEventListener('click', () => $(id).close());
    $(id).addEventListener('pointerdown', e => { if (e.target === $(id)) $(id).close(); });   // outside it
  }

  document.addEventListener('keydown', onKey);

  $('deleteAll').addEventListener('click', e => {
    if (e.target.textContent.startsWith('Delete everything')) e.target.textContent = "Really delete? It can't be undone"; else deleteEverything();
  });
  $('deleteAll').addEventListener('blur', e => { e.target.textContent = 'Delete everything saved here'; });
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
    labelPip();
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
      openLink(new URL(p.targetURL).hash);
    });
  }

  renderNow();
  startToday();
  showChosen();
  preview(chosen && chosen.cmd);
  document.documentElement.classList.remove('starting');
  registerServiceWorker();

  if (DEMO) {
    $('demoTools').hidden = false;
    $('simOutage').addEventListener('click', () => setOutage({ description: 'Major System Outage (simulated)' }));
    $('simClear').addEventListener('click', () => setOutage(null));
    log('demo mode: nothing is sent to a real light');
  } else if ('serial' in navigator) {
    // Reconnect to a light this site was allowed to use before.
    await refreshLights();
    loadStatuses();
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

  ready = true;
  watchPlan();
  renderLights();
  openLink(location.hash);
  if ($('watch').checked) setWatch(true);
}

init();
