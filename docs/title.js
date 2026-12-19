// The tab's title, as a slow marquee: "Busy · iamwork.ing" rests so it can be read, then scrolls off to
// the left until the dot has gone, rests on "iamwork.ing · Busy", and so on around.
const SITE = 'iamwork.ing';
const DOT = ' · ';
export const SCROLL_MS = 140;                               // for each letter
export const REST_MS = { status: 5000, site: 2500 };        // with each of them in front

export const fullTitle = name => (name ? name + DOT + SITE : SITE);

// What to show: `front` is what's leading, 'status' or 'site', and `out` is the part of it (and the dot)
// still to scroll off, or null while resting. Everything behind that always has the latest name, so a
// new status slips in without disturbing the scroll.
export function titleText({ front, out }, name) {
  const [a, b] = front === 'status' ? [name, SITE] : [SITE, name];
  return out === null ? a + DOT + b : out.join('') + b + DOT + a;
}
// The state after this one. Browsers trim spaces in front, so steps that start with one are skipped.
export function nextState({ front, out }, name) {
  const rest = (out || [...(front === 'status' ? name : SITE) + DOT]).slice(1);
  while (rest[0] === ' ') rest.shift();
  return rest.length ? { front, out: rest } : { front: front === 'status' ? 'site' : 'status', out: null };
}

// Returns show(name). The title holds still in a background tab, where browsers slow timers down, and
// with reduced motion.
export function createTitle(reducedMotion) {
  let name = null, state, timer = 0;
  const write = () => {
    clearTimeout(timer);
    const still = !name || reducedMotion.matches || document.visibilityState === 'hidden';
    document.title = still ? fullTitle(name) : titleText(state, name);
    if (still) return;
    timer = setTimeout(() => { state = nextState(state, name); write(); }, state.out ? SCROLL_MS : REST_MS[state.front]);
  };
  const restart = () => { state = { front: 'status', out: null }; if (name !== null) write(); };
  restart();
  document.addEventListener('visibilitychange', restart);
  reducedMotion.addEventListener('change', restart);
  return next => {
    if (next === name) return;
    name = next;
    // Resting, the name is swapped where it stands. Scrolling, the next step brings it in.
    if (state.out === null || !name) write();
  };
}
