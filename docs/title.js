// The tab's title: "Busy · iamwork.ing". When the status changes, the old name folds away and the new
// one unfurls from a cursor in front of the site's name. Then it rests, so it can always be read.
const SITE = 'iamwork.ing';
const CURSOR = '▐';
const FOLD_MS = 45, UNFURL_MS = 90, SPACE_MS = 140, HOLD_MS = 350;

export const fullTitle = name => (name ? `${name} · ${SITE}` : SITE);

// Every step from one name to another, as { text, name, ms }: what to show, and for how long.
// The last one is the plain title. `random` makes the typing a little uneven.
export function titleSteps(from, to, random = Math.random) {
  const step = (name, ms) => ({ text: CURSOR + (name ? fullTitle(name) : SITE), name, ms });
  const was = [...from], next = [...to], steps = [];
  for (let i = 1; i <= was.length; i++) steps.push(step(was.slice(i).join(''), FOLD_MS));
  for (let i = next.length - 1; i >= 0; i--) {
    steps.push(step(next.slice(i).join(''), UNFURL_MS + random() * 60 + (next[i] === ' ' ? SPACE_MS : 0)));
  }
  if (steps.length) steps.at(-1).ms = HOLD_MS;
  return [...steps, { text: fullTitle(to), name: to, ms: 0 }];
}

// Returns show(name). It changes at once in a background tab or with reduced motion.
export function createTitle(reducedMotion) {
  let goal = null, shown = '', timer = 0;
  const finish = () => {
    clearTimeout(timer);
    if (goal === null) return;
    shown = goal;
    document.title = fullTitle(goal);
  };
  const still = () => reducedMotion.matches || document.visibilityState === 'hidden';
  document.addEventListener('visibilitychange', () => { if (still()) finish(); });
  return name => {
    if (name === goal) return;
    goal = name;
    clearTimeout(timer);
    if (still()) { finish(); return; }
    const steps = titleSteps(shown, name);
    const play = () => {
      const s = steps.shift();
      document.title = s.text;
      shown = s.name;
      if (steps.length) timer = setTimeout(play, s.ms);
    };
    play();
  };
}
