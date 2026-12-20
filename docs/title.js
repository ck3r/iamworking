// The tab's title, as a slow marquee on a loop: "Busy · iamwork.ing ·" rests so it can be read, then each
// letter that leaves the front joins the end, "usy · iamwork.ing · B", with another rest when the site's
// name is in front. Every letter is always there exactly once, so the title never grows, shrinks or
// shows the same thing at both ends. A tab has room for about 13 letters and the loop is always longer,
// so a letter is out of sight by the time it's back at the end.
const SITE = 'iamwork.ing';
const DOT = ' · ';
export const SCROLL_MS = 140;                               // for each letter
export const REST_MS = { status: 5000, site: 2500 };        // with each of them in front

export const fullTitle = name => (name ? name + DOT + SITE : SITE);

// What the reader sees as one letter, so that a flag or a family isn't taken apart into several.
const letters = s => (Intl.Segmenter ? [...new Intl.Segmenter().segment(s)].map(x => x.segment) : [...s]);
const loop = name => letters(fullTitle(name) + DOT);

// The title once `at` letters have moved from the front to the end. Browsers trim a space at either end.
export function titleAt(name, at) {
  const all = loop(name);
  return [...all.slice(at), ...all.slice(0, at)].join('').trim();
}
// The step after this one. Those with a space in front would only lose it, so they're skipped.
export function nextStep(name, at) {
  const all = loop(name);
  do at = (at + 1) % all.length; while (all[at] === ' ');
  return at;
}
export function stepMs(name, at) {
  return at === 0 ? REST_MS.status : at === letters(name + DOT).length ? REST_MS.site : SCROLL_MS;
}

// Returns show(name). The title holds still in a background tab, where browsers slow timers down, and
// with reduced motion. A new status starts the loop over, so it's in front right away.
export function createTitle(reducedMotion) {
  let name = null, at = 0, timer = 0;
  const write = () => {
    clearTimeout(timer);
    const still = !name || reducedMotion.matches || document.visibilityState === 'hidden';
    document.title = still ? fullTitle(name) : titleAt(name, at);
    if (!still) timer = setTimeout(() => { at = nextStep(name, at); write(); }, stepMs(name, at));
  };
  const restart = () => { at = 0; if (name !== null) write(); };
  document.addEventListener('visibilitychange', restart);
  reducedMotion.addEventListener('change', restart);
  return next => {
    if (next === name) return;
    name = next;
    restart();
  };
}
