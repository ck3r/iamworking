// Status light extension: toolbar popup (also opens in a tab as the options page).
// Extension pages can use Web Serial, so this is where the light gets changed.
import { STATUSES, HEX_RE, MAX_NAME, isValidCmd, clip, parseCmd, drawLight, sanitizeChosen, writeToPort } from './core.js';

const $ = id => document.getElementById(id);
const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)');

// Tell the background we're open, so it restores the steady icon when we close.
chrome.runtime.connect({ name: 'popup' });

let port = null;          // the light (Web Serial port)
let chosen = null;        // { id, name, cmd }
let outage = null;        // { description } during a Claude outage
let watch = false;

// ---- small helpers ----------------------------------------------------------
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  Object.assign(el, props);
  el.append(...children);
  return el;
}
function showError(msg) {
  $('error').textContent = msg || '';
  $('error').classList.toggle('show', !!msg);
}
function portName(p) {
  const i = p.getInfo ? p.getInfo() : {};
  const hex = n => (n || 0).toString(16).padStart(4, '0');
  return i.usbVendorId ? `USB ${hex(i.usbVendorId)}:${hex(i.usbProductId)}` : 'serial device';
}
function setConn(state, text) {
  $('conn').classList.toggle('ok', state === 'ok');
  $('conn').classList.toggle('err', state === 'err');
  $('connText').textContent = text;
  $('connectBtn').textContent = state === 'ok' ? 'Change' : 'Connect light';
  $('connectBtn').classList.toggle('primary', state !== 'ok');
}

// ---- preview: bulb here, and the toolbar icon while the popup is open ----------
const iconCache = new Map();
function iconFor(color) {
  if (!iconCache.has(color)) {
    const data = {};
    for (const size of [16, 32]) {
      const c = new OffscreenCanvas(size, size);
      const g = c.getContext('2d');
      drawLight(g, size, color);
      data[size] = g.getImageData(0, 0, size, size);
    }
    iconCache.set(color, data);
  }
  return iconCache.get(color);
}

let previewTimer = null;
function preview() {
  clearTimeout(previewTimer);
  const bulb = $('bulb');
  if (!chosen) { bulb.style.backgroundColor = '#000'; bulb.style.boxShadow = 'none'; return; }
  const steps = parseCmd(chosen.cmd);
  const animate = steps.length > 1 && !REDUCED_MOTION.matches;
  const still = steps.find(s => s.color !== '#000000') || steps[0];
  const ownsIcon = !(watch && outage);   // during an outage alert the icon shows the outage
  let i = 0;
  const tick = () => {
    const c = animate ? steps[i].color : still.color;
    bulb.style.backgroundColor = c;
    bulb.style.boxShadow = c === '#000000' ? 'none' : `0 0 18px ${c}`;
    if (ownsIcon && animate) chrome.action.setIcon({ imageData: iconFor(c) });
    if (animate) { previewTimer = setTimeout(tick, steps[i].ms); i = (i + 1) % steps.length; }
  };
  tick();
}

// ---- render -----------------------------------------------------------------
function render() {
  $('nowLabel').textContent = chosen ? chosen.name : 'No status set';
  for (const b of document.querySelectorAll('.status')) {
    b.setAttribute('aria-pressed', String(!!chosen && chosen.id === b.dataset.id));
  }
  const ob = $('outage');
  const showOutage = watch && outage;
  ob.textContent = showOutage ? `Claude outage: ${outage.description}` : '';
  ob.classList.toggle('show', !!showOutage);
  $('watch').checked = watch;
  if (chosen && chosen.id === 'custom') $('customColor').value = chosen.cmd.toLowerCase();
  preview();
}

function setSwatch(el, cmd) {
  const steps = parseCmd(cmd).filter(s => s.color !== '#000000');
  el.style.background = !steps.length ? '#000'
    : steps.length === 1 ? steps[0].color
    : `conic-gradient(${steps.map(s => s.color).join(',')},${steps[0].color})`;
}

// ---- changing the light ---------------------------------------------------------
let queue = Promise.resolve();
function choose(s) {
  if (!s || !isValidCmd(s.cmd)) return;
  if (!port) { showError('Connect the light first.'); return; }
  const next = { id: s.id, name: clip(s.name, MAX_NAME), cmd: s.cmd };
  queue = queue.then(async () => {
    try {
      await writeToPort(port, next.cmd, { from: chosen && chosen.cmd });
      showError('');
      await chrome.storage.local.set({ chosen: next });   // background updates the icon
    } catch (e) {
      showError(`Couldn't change the light: ${e.message}. If another program is using it, try again.`);
    }
  });
}

async function usePort(p) {
  port = p;
  setConn('ok', `Connected (${portName(p)})`);
  showError('');
}

async function connect() {
  try {
    const p = await navigator.serial.requestPort();
    await usePort(p);
    if (chosen) choose(chosen);   // bring a newly picked light in line with the status
  } catch (e) {
    if (e.name !== 'NotFoundError') showError('Could not connect: ' + e.message);   // NotFoundError = picker closed
  }
}

// ---- setup --------------------------------------------------------------------
function build() {
  for (const s of STATUSES) {
    const sw = h('span', { className: 'swatch' });
    setSwatch(sw, s.cmd);
    const b = h('button', { type: 'button', className: 'status', title: `${s.name} (${s.key})` },
      sw, h('span', { className: 'name' }, s.short));
    b.dataset.id = s.id;
    b.addEventListener('click', () => choose(s));
    $('statuses').append(b);
  }
  $('customBtn').addEventListener('click', () => {
    const hex = $('customColor').value.toUpperCase();
    if (HEX_RE.test(hex)) choose({ id: 'custom', name: `Custom ${hex}`, cmd: hex });
  });
  $('connectBtn').addEventListener('click', connect);
  $('watch').addEventListener('change', e => chrome.storage.local.set({ watch: e.target.checked }));
  $('openTab').addEventListener('click', e => {
    e.preventDefault();
    chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') });
    window.close();
  });
  document.addEventListener('keydown', e => {
    if ((e.target.closest && e.target.closest('input')) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const s = STATUSES.find(x => x.key === e.key);
    if (s) { e.preventDefault(); choose(s); }
  });
}

async function init() {
  build();
  const tab = await chrome.tabs.getCurrent();   // set when opened as a tab instead of the popup
  if (tab) { document.body.classList.add('in-tab'); $('openTab').classList.add('hidden'); }

  const s = await chrome.storage.local.get(['chosen', 'watch', 'outage']);
  chosen = sanitizeChosen(s.chosen);
  watch = s.watch === true;
  outage = s.outage && typeof s.outage.description === 'string' ? s.outage : null;
  render();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if ('chosen' in changes) chosen = sanitizeChosen(changes.chosen.newValue);
    if ('watch' in changes) watch = changes.watch.newValue === true;
    if ('outage' in changes) {
      const o = changes.outage.newValue;
      outage = o && typeof o.description === 'string' ? o : null;
    }
    render();
  });
  REDUCED_MOTION.addEventListener('change', preview);

  if (!('serial' in navigator)) {
    setConn('err', 'Not supported in this browser');
    $('connectBtn').disabled = true;
    return;
  }
  const ports = await navigator.serial.getPorts();
  if (ports.length) await usePort(ports[0]);
  navigator.serial.addEventListener('connect', e => { if (!port) usePort(e.target); });
  navigator.serial.addEventListener('disconnect', e => {
    if (e.target === port) { port = null; setConn('err', 'Light unplugged'); }
  });
}

init();
