// The status dial: labels around the edge of a big round light.
// Clicking a label picks it at once. Turning the dial (scroll, drag or arrow keys) picks whatever
// it stops on, but only after it has been still for a second, so the light doesn't flash through
// every status on the way.
import { paintMark, markColor } from './colors.js';

export const SETTLE_MS = 1000;
const STEP = 20;            // degrees between statuses, and between the bold marks, so they line up
const SVG = 'http://www.w3.org/2000/svg';

export function createDial({ stage, knob, sweep, ticks, list, reducedMotion, onPick, onTap }) {
  let statuses = [], opts = [], N = 1;   // see setStatuses
  const mod = n => ((n % N) + N) % N;
  let current = -1;         // the chosen status, or -1 for none (a custom color, or nothing yet)
  let pos = 0;              // counts statuses, and keeps growing as the dial turns
  let target = 0;
  let rest = 0;             // where the dial was when the status was chosen
  let frame = 0;
  let timer = 0;
  let R = 230, X = 0, mid = 280, grow = 1, most = 9, dot = 14, lift = 14;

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

  stage.style.setProperty('--settle', `${SETTLE_MS}ms`);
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
      // The highest and lowest fade a little: any more and their contrast drops under 4.5 to 1.
      const ends = Math.max(0, Math.min(1, (Math.abs(Math.sin(a)) - .86) / .12));
      const shown = Math.max(0, Math.min(1, (Math.min(N, most) / 2 - Math.abs(off)) * 2.5)) * (1 - .1 * ends);
      b.style.opacity = keys[i].style.opacity = shown;
      const between = (R * .99 + reach - 6 * size) / 2;      // from the mark's end to the dot's edge
      keys[i].style.transform = `translate(${X + between * Math.cos(a)}px, ${mid + between * Math.sin(a)}px) translate(-50%, -50%)`;
      b.style.pointerEvents = shown ? '' : 'none';
    });
    ring.setAttribute('transform', `rotate(${-pos * STEP})`);
  }

  const EASE = .18, GLIDE = .11;   // how much of the way it goes each frame; a flick slows more gently
  function animate(ease = EASE) {
    cancelAnimationFrame(frame);
    const move = () => {
      const d = target - pos;
      pos = reducedMotion.matches || Math.abs(d) < .002 ? target : pos + d * ease;
      draw();
      if (pos !== target) frame = requestAnimationFrame(move);
    };
    move();
  }

  // The name under the pointer of the dial fills in from left to right while it waits, so the
  // light changes just as the name is full. The light's ring fills with it, in the status's color:
  // from where it leaves the screen, along the top and the bottom, to meet at the name.
  function fill(i) {
    for (const b of opts) b.classList.remove('fill', 'quick');
    endSweep();
    if (i < 0 || i === current) return;
    const edge = (stage.getBoundingClientRect().left + X) / (R * .82);   // .82: #disc's share of the dial
    sweep.style.setProperty('--from', `${Math.acos(-Math.max(0, Math.min(1, edge))) * 180 / Math.PI + 10}deg`);
    sweep.style.setProperty('--next', markColor(statuses[i].cmd));
    sweep.hidden = false;
    void opts[i].offsetWidth;                // start over if the same name was already filling
    opts[i].classList.add('fill');
  }

  // A full ring stays until the light itself has changed, which can take a moment: a blink finishes
  // first. If the light never changes, the ring goes back to showing what it was.
  let sweepTimer = 0, sweepCmd = null;       // sweepCmd: the status the full ring is waiting for
  function endSweep() {
    clearTimeout(sweepTimer);
    sweepCmd = null;
    sweep.hidden = true;
  }
  function landed(cmd) {
    if (cmd !== sweepCmd) return false;
    endSweep();
    return true;
  }

  function settleSoon() {
    clearTimeout(timer);
    fill(mod(Math.round(target)));
    timer = setTimeout(() => onPick(statuses[mod(Math.round(target))]), SETTLE_MS);
  }

  function turnBy(n, ease) {
    target = Math.round(target) + n;
    animate(ease);
    settleSoon();
  }

  // Show the chosen status (an index, or -1). Any turn still waiting to settle is dropped.
  function show(i) {
    clearTimeout(timer);
    const filled = i >= 0 && opts[i].classList.contains('fill');
    const picked = i >= 0 && i !== current && !filled;
    if (filled && !sweep.hidden) {
      opts[i].classList.remove('fill');
      sweepCmd = statuses[i].cmd;
      sweepTimer = setTimeout(endSweep, 3000);
    } else if (!sweepCmd || i !== current) fill(-1);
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
    let vars;
    ({ R, X, mid, grow, most, dot, lift, vars } = globalThis.dialSize(w, innerWidth, innerHeight));   // start.js
    for (const [k, v] of Object.entries(vars)) stage.style.setProperty(k, `${v}px`);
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
  // The names turn with the light, so a drag can start on them too. A touch gets more slack than a
  // mouse before it counts as a drag, so tapping a name with a rolling finger still picks it.
  let held = false, dragged = false;
  function grab(e) {
    if (e.button || held) return;
    held = true;
    dragged = false;
    const touch = e.pointerType === 'touch', id = e.pointerId;
    const box = stage.getBoundingClientRect();
    const at = ev => ({ x: ev.clientX - box.left - X, y: ev.clientY - box.top - mid });
    const from = pos, start = at(e);
    const onLight = knob.contains(e.target) && Math.hypot(start.x, start.y) <= R;
    const waiting = target !== rest;
    clearTimeout(timer);
    if (onLight) {
      knob.setPointerCapture(id);
      knob.classList.add('drag');
    }
    let last = start, turned = 0, speed = 0, movedAt = e.timeStamp;   // speed: statuses per millisecond
    const move = ev => {
      if (ev.pointerId !== id) return;
      const p = at(ev);
      if (!dragged) {
        if (Math.hypot(p.x - start.x, p.y - start.y) <= (touch ? 8 : 4)) return;
        dragged = true;
        last = p;                             // turn from here, so the slack isn't a jump
        knob.setPointerCapture(id);
        knob.classList.add('drag');
        fill(-1);
      }
      const by = around(last, p) / (STEP * Math.PI / 180);
      last = p;
      turned += by;
      speed = speed * .4 - by / Math.max(4, ev.timeStamp - movedAt) * .6;
      movedAt = ev.timeStamp;
      pos = target = from - turned;
      cancelAnimationFrame(frame);
      draw();
    };
    const end = ev => {
      if (ev.pointerId !== id) return;
      held = false;
      knob.classList.remove('drag');
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', end);
      stage.removeEventListener('pointercancel', end);
      if (dragged) {
        // A flick keeps turning. The first frame (16 ms) covers GLIDE of the way, so aiming this far
        // ahead carries on at the finger's own speed.
        const flick = touch && ev.type === 'pointerup' && ev.timeStamp - movedAt < 60;
        if (flick) target += speed * 16 / GLIDE;
        turnBy(0, flick ? GLIDE : EASE);
      } else {
        if (waiting) settleSoon();
        if (onLight && ev.type === 'pointerup') onTap();
      }
    };
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
  }
  knob.addEventListener('pointerdown', grab);
  list.addEventListener('pointerdown', grab);
  // Letting go over a name after a drag isn't a click on it. (A key press has no detail.)
  list.addEventListener('click', e => { if (dragged && e.detail) e.stopPropagation(); dragged = false; }, true);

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

  measure();                               // now, so the names are in place when they first show
  new ResizeObserver(measure).observe(stage);
  return { show, setStatuses, landed };
}
