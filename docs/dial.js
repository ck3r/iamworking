// The status dial: labels around the edge of a big round light.
// Clicking a label picks it at once. Turning the dial (scroll, drag or arrow keys) picks whatever
// it stops on, but only after it has been still for a second, so the light doesn't flash through
// every status on the way.
import { paintMark } from './colors.js';

export const SETTLE_MS = 1000;
const STEP = 20;            // degrees between statuses, and between the bold marks, so they line up
const SVG = 'http://www.w3.org/2000/svg';

export function createDial({ stage, knob, ticks, list, reducedMotion, onPick, onTap }) {
  let statuses = [], opts = [], N = 1;   // see setStatuses
  const mod = n => ((n % N) + N) % N;
  let current = -1;         // the chosen status, or -1 for none (a custom color, or nothing yet)
  let pos = 0;              // counts statuses, and keeps growing as the dial turns
  let target = 0;
  let rest = 0;             // where the dial was when the status was chosen
  let frame = 0;
  let timer = 0;
  let R = 230, X = 0, grow = 1, most = 9, dot = 14, lift = 14;

  const ring = document.createElementNS(SVG, 'g');
  for (let i = 0; i < 90; i++) {
    const l = document.createElementNS(SVG, 'line');
    l.setAttribute('x1', i % 5 ? 95 : 93);
    l.setAttribute('x2', 99);
    l.setAttribute('transform', `rotate(${i * STEP / 5})`);
    if (i % 5 === 0) l.setAttribute('class', 'major');
    ring.append(l);
  }
  ticks.append(ring);

  list.style.setProperty('--settle', `${SETTLE_MS}ms`);
  let keys = [];            // each status's key, between its dot and its mark on the dial
  const option = s => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'opt';
    b.setAttribute('role', 'radio');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = s.name;
    b.append(paintMark(document.createElement('span'), s.cmd), name);
    if (s.key) b.setAttribute('aria-keyshortcuts', s.key.toUpperCase());
    b.addEventListener('click', () => onPick(s));
    name.addEventListener('animationend', () => b.classList.remove('quick'));
    return b;
  };

  // Change the list of statuses. `i` is the chosen one's place in it, or -1.
  function setStatuses(next, i) {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    statuses = next;
    N = next.length;
    opts = next.map(option);
    keys = next.map(s => {
      const k = document.createElement('kbd');
      k.textContent = s.key;
      k.setAttribute('aria-hidden', 'true');
      return k;
    });
    list.replaceChildren(...opts, ...keys);
    current = i;
    pos = target = rest = i < 0 ? mod(Math.round(target)) : i;   // already there, so nothing spins
    show(i);
  }

  function draw() {
    const mid = stage.clientHeight / 2;
    // With no current status, none is enlarged until the dial turns.
    const emphasis = current < 0 ? Math.min(1, Math.abs(pos - rest)) : 1;
    opts.forEach((b, i) => {
      const off = mod(i - pos + N / 2) - N / 2;
      const a = off * STEP * Math.PI / 180;
      const near = Math.max(0, 1 - Math.abs(off)) * emphasis;
      const size = 1 + near * grow;
      // The middle of the dot, not the name's left edge, sits on the line of its bold mark.
      const reach = R * 1.09 + dot * size + near * lift;
      b.style.transform = `translate(${X + reach * Math.cos(a) - dot * size}px, ${mid + reach * Math.sin(a)}px) translateY(-50%) scale(${size})`;
      // Only as many as fit around the light's edge show; the rest come around as it turns.
      // The highest and lowest fade, like the ends of the timeline.
      const ends = Math.max(0, Math.min(1, (Math.abs(Math.sin(a)) - .86) / .12));
      const shown = Math.max(0, Math.min(1, (Math.min(N, most) / 2 - Math.abs(off)) * 2.5)) * (1 - .55 * ends);
      b.style.opacity = keys[i].style.opacity = shown;
      const between = (R * .99 + reach - 6 * size) / 2;      // from the mark's end to the dot's edge
      keys[i].style.transform = `translate(${X + between * Math.cos(a)}px, ${mid + between * Math.sin(a)}px) translate(-50%, -50%)`;
      b.style.pointerEvents = shown ? '' : 'none';
    });
    ring.setAttribute('transform', `rotate(${-pos * STEP})`);
  }

  function animate() {
    cancelAnimationFrame(frame);
    const move = () => {
      const d = target - pos;
      pos = reducedMotion.matches || Math.abs(d) < .002 ? target : pos + d * .18;
      draw();
      if (pos !== target) frame = requestAnimationFrame(move);
    };
    move();
  }

  // The name under the pointer of the dial fills in from left to right while it waits, so the
  // light changes just as the name is full.
  function fill(i) {
    for (const b of opts) b.classList.remove('fill', 'quick');
    if (i < 0 || i === current) return;
    void opts[i].offsetWidth;                // start over if the same name was already filling
    opts[i].classList.add('fill');
  }

  function settleSoon() {
    clearTimeout(timer);
    fill(mod(Math.round(target)));
    timer = setTimeout(() => onPick(statuses[mod(Math.round(target))]), SETTLE_MS);
  }

  function turnBy(n) {
    target = Math.round(target) + n;
    animate();
    settleSoon();
  }

  // Show the chosen status (an index, or -1). Any turn still waiting to settle is dropped.
  function show(i) {
    clearTimeout(timer);
    const picked = i >= 0 && i !== current && !opts[i].classList.contains('fill');
    fill(-1);
    current = i;
    target = Math.round(target);
    if (i >= 0) target += mod(i - target + Math.floor(N / 2)) - Math.floor(N / 2);   // the short way around
    rest = target;
    opts.forEach((b, j) => {
      b.classList.toggle('on', j === i);
      b.classList.toggle('quick', picked && j === i);   // clicked: the same wipe, but fast
      b.setAttribute('aria-checked', String(j === i));
      b.tabIndex = j === mod(target) ? 0 : -1;
    });
    animate();
  }

  function measure() {
    const w = stage.clientWidth;
    if (!w) return;
    const phone = w < 640, page = document.documentElement.clientWidth;
    const low = innerHeight < 500;           // a phone on its side
    // The current name is enlarged, and the longest one must still fit.
    grow = phone ? Math.max(.1, Math.min(.4, .25 + (w - 360) * .003)) : low ? .6 : 1;
    most = phone || low ? 7 : 9;
    dot = phone ? 10 : 14;                   // from a name's left edge to the middle of its dot (.opt's padding + 6)
    lift = phone ? 8 : 14;
    const name = 135 * (1 + grow);           // a phone's room for a name like Do not disturb, enlarged
    R = phone ? Math.min(210, w * .47, (w - lift - 12 - name) / 1.04) : Math.max(120, Math.min(250, w * .27));
    if (low) R = Math.max(100, Math.min(R, (innerHeight - 160) / 1.98));
    // The time in the middle starts on the page's left margin (--pad in app.css), right above the date:
    // half the digits' width in from it, less the blank space a numeral has on its left.
    const pad = Math.max(20, Math.min(64, page * .05));
    let digits = R * .416;                   // their font size
    X = pad + digits * .443;
    // A phone has no room for a big dial beside the names, so the light slides off the left edge, to about
    // half, until that name fits. The time stays on the margin, sized to leave AM and PM clear of the ring.
    if (phone) {
      X = Math.max(R * -.05, Math.min(X, w - (R * 1.09 + lift + 12) - name));
      digits = Math.min(digits, (X + R * .705 - pad - 20) / 1.335);
    }
    stage.style.setProperty('--digits', `${digits}px`);
    stage.style.setProperty('--shift', `${pad + digits * .443 - X}px`);
    const room = w - (X + R * 1.09 + lift) - 12;
    stage.style.setProperty('--name', `${Math.round(room / (1 + grow) - (phone ? 25 : 46))}px`);
    stage.style.setProperty('--r', `${R}px`);
    stage.style.setProperty('--x', `${X}px`);
    // Below the ticks there's always room for the buttons, which sit halfway down to the border.
    const h = Math.round(Math.max(R * 2.45 + 30, R * 1.98 + 112));
    stage.style.setProperty('--h', `${h}px`);
    stage.style.setProperty('--under', `${Math.round((h / 2 - R * .99) / 2)}px`);
    draw();
  }

  // ---- drag, or click the light itself ----
  // How far around the dial's middle, in radians, the pointer went from a to b (clockwise is more).
  // Close to the middle a tiny move is a big angle, so moves that pass there count for less.
  function around(a, b) {
    const cross = a.x * b.y - a.y * b.x, dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    if (!len) return 0;
    const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / len));
    const nearest = Math.hypot(a.x + t * dx, a.y + t * dy) / (R * .3);
    return Math.atan2(cross, a.x * b.x + a.y * b.y) * Math.min(1, nearest * nearest);
  }
  knob.addEventListener('pointerdown', e => {
    if (e.button) return;
    knob.setPointerCapture(e.pointerId);
    knob.classList.add('drag');
    const waiting = target !== rest;
    clearTimeout(timer);
    const box = stage.getBoundingClientRect();
    const at = ev => ({ x: ev.clientX - box.left - X, y: ev.clientY - box.top - stage.clientHeight / 2 });
    const from = target, start = at(e);
    let last = start, turned = 0;
    let moved = false;
    const move = ev => {
      const p = at(ev);
      turned += around(last, p);
      last = p;
      moved ||= Math.hypot(p.x - start.x, p.y - start.y) > 4;
      if (!moved) return;
      fill(-1);
      pos = target = from - turned / (STEP * Math.PI / 180);
      cancelAnimationFrame(frame);
      draw();
    };
    const end = ev => {
      knob.classList.remove('drag');
      knob.removeEventListener('pointermove', move);
      knob.removeEventListener('pointerup', end);
      knob.removeEventListener('pointercancel', end);
      if (moved) turnBy(0);
      else {
        if (waiting) settleSoon();
        if (ev.type === 'pointerup') onTap();
      }
    };
    knob.addEventListener('pointermove', move);
    knob.addEventListener('pointerup', end);
    knob.addEventListener('pointercancel', end);
  });

  // ---- scroll: over the light and the labels. To the right of them the page scrolls as usual. ----
  let wheel = 0, turnedAt = 0;
  stage.addEventListener('wheel', e => {
    if (e.ctrlKey || !e.deltaY || !(e.target === stage || knob.contains(e.target) || list.contains(e.target))) return;
    if (e.clientX > Math.max(...opts.map(b => b.getBoundingClientRect().right))) return;
    e.preventDefault();
    wheel += e.deltaMode ? e.deltaY * 40 : e.deltaY;
    if (Math.abs(wheel) < 50) return;
    const dir = Math.sign(wheel);
    wheel = 0;
    if (e.timeStamp - turnedAt < 60) return;   // keeps a trackpad flick from spinning it
    turnedAt = e.timeStamp;
    turnBy(dir);
  }, { passive: false });

  // ---- arrow keys ----
  list.addEventListener('keydown', e => {
    const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!dir || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    turnBy(dir);
    opts[mod(target)].focus({ preventScroll: true });
  });

  new ResizeObserver(measure).observe(stage);
  return { show, setStatuses };
}
