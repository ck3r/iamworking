// Colors as the page shows them, and the marks used for statuses: a dot is solid, a ring blinks.
import { STATUSES, parseCmd, pulseCmd } from './core.js';

const DARK = '#000000';

// The LED's pure colors are harsh on a screen, and some look different there: what the light
// shows as purple is sent as a pinkish red. These are the on-screen stand-ins.
const SCREEN = {
  '#FF0000': '#f0443a', '#FF3300': '#f5742a', '#FF6600': '#f5a623', '#00FF00': '#2fc862', '#00FF66': '#1fc4a8',
  '#00FFFF': '#2f9bff', '#0000FF': '#3d50e6', '#FF0066': '#a868f5', [DARK]: '#6b757d',
};
export const screen = hex => SCREEN[hex] || hex;

// Quick colors for the color pane, as sent to the light.
export const COLORS = [
  { name: 'Red', hex: '#FF0000' }, { name: 'Orange', hex: '#FF3300' }, { name: 'Yellow', hex: '#FF6600' },
  { name: 'Green', hex: '#00FF00' }, { name: 'Teal', hex: '#00FF66' }, { name: 'Blue', hex: '#00FFFF' },
  { name: 'Deep blue', hex: '#0000FF' }, { name: 'Purple', hex: '#FF0066' }, { name: 'White', hex: '#FFFFFF' },
];

// A color, solid or blinking. One that already means a status gives that status.
export function colorStatus(hex, blink) {
  const cmd = blink ? pulseCmd(hex) : hex;
  const s = STATUSES.find(x => x.cmd === cmd);
  if (s) return { id: s.id, name: s.name, cmd };
  const quick = COLORS.find(c => c.hex === hex);
  return { id: 'custom', name: `${blink ? 'Blinking' : 'Solid'} ${quick ? quick.name.toLowerCase() : hex}`, cmd };
}

export const blinks = cmd => cmd.startsWith('B');

// Paint a .mark element for a command, or as an empty slot when there's none.
export function paintMark(el, cmd) {
  const lit = cmd ? [...new Set(parseCmd(cmd).map(s => s.color))].filter(c => c !== DARK).map(screen) : [];
  el.classList.add('mark');
  el.classList.toggle('ring', !!cmd && blinks(cmd));
  el.classList.toggle('multi', lit.length > 1);
  el.classList.toggle('empty', !cmd);
  if (cmd) el.style.setProperty('--m', lit[0] || screen(DARK));
  if (lit.length > 1) el.style.setProperty('--mix', `conic-gradient(${lit.map((c, i) => `${c} ${i / lit.length}turn ${(i + 1) / lit.length}turn`)})`);
  return el;
}

// Show a command on a large area. Police and party flash several times a second, which is fine
// for a small LED, but flashing a large area that fast can trigger seizures. So on screen every
// step lasts at least half a second, and the very short dark gaps are skipped.
const MIN_STEP_MS = 500;
export function createGlow(el) {
  let timer;
  const show = c => { el.style.backgroundColor = c === DARK ? '' : screen(c); };
  return (cmd, animate) => {
    clearTimeout(timer);
    if (!cmd) return show(DARK);
    const all = parseCmd(cmd);
    const steps = all.filter(s => s.color !== DARK || s.ms >= 100);
    if (!animate || steps.length < 2) return show((all.find(s => s.color !== DARK) || all[0]).color);
    let i = 0;
    const tick = () => {
      show(steps[i].color);
      timer = setTimeout(tick, Math.max(MIN_STEP_MS, steps[i].ms));
      i = (i + 1) % steps.length;
    };
    tick();
  };
}
