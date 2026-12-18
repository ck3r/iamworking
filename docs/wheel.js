// The wheel under the date: how today divides between the statuses used so far. The list of
// totals beside it is its key. As elsewhere, solid statuses are filled and blinking ones hollow.
import { parseCmd } from './core.js';
import { screen, blinks } from './colors.js';

const SVG = 'http://www.w3.org/2000/svg';
const OUT = 75, IN = 55;          // radii, in the wheel's own units (see the viewBox)
const GAP = 2;                    // between slices
const MIN = .018;                 // the smallest slice, as a share of the wheel, so a short status still shows

// Where each slice starts and ends, from 0 to 1. Short ones get the minimum, taken from the rest.
export function slices(list) {
  const total = list.reduce((n, x) => n + x.ms, 0);
  const min = Math.min(MIN, .5 / list.length);
  const raw = list.map(x => (total ? x.ms / total : 1 / list.length));
  const small = raw.filter(s => s < min);
  const scale = (1 - small.length * min) / (1 - small.reduce((a, b) => a + b, 0) || 1);
  let at = 0;
  return raw.map(s => {
    const from = at;
    at += s < min ? min : s * scale;
    return { from, to: at };
  });
}

// Part of a ring between two radii, with straight gaps either side, or the whole ring.
function sector(from, to, r0, r1, inset) {
  const p = (r, turn) => `${(r * Math.sin(turn * 2 * Math.PI)).toFixed(3)} ${(-r * Math.cos(turn * 2 * Math.PI)).toFixed(3)}`;
  if (to - from > .9999) return [r0, r1].map(r => `M${p(r, 0)}A${r} ${r} 0 0 1 ${p(r, .5)}A${r} ${r} 0 0 1 ${p(r, 1)}Z`).join('');
  const side = r => Math.min((GAP / 2 + inset) / (2 * Math.PI * r), (to - from) / 2 - .0005);
  const arc = r => (to - from - 2 * side(r) > .5 ? 1 : 0);
  return `M${p(r1, from + side(r1))}A${r1} ${r1} 0 ${arc(r1)} 1 ${p(r1, to - side(r1))}`
    + `L${p(r0, to - side(r0))}A${r0} ${r0} 0 ${arc(r0)} 0 ${p(r0, from + side(r0))}Z`;
}

const make = (tag, attrs) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

// Draw the slices; each is a group with data-name, to connect it with the list.
export function drawWheel(svg, list) {
  const at = slices(list);
  svg.replaceChildren(...list.map((x, i) => {
    const { from, to } = at[i];
    const g = make('g', { 'data-name': x.name });
    const colors = [...new Set(parseCmd(x.cmd).map(s => s.color))].filter(c => c !== '#000000').map(screen);
    if (!colors.length) colors.push(screen('#000000'));
    if (colors.length > 1) {                 // party and police: a band for each color
      const band = (OUT - IN) / colors.length;
      colors.forEach((c, j) => g.append(make('path', { d: sector(from, to, OUT - (j + 1) * band, OUT - j * band, 0), fill: c, 'fill-rule': 'evenodd' })));
    } else if (blinks(x.cmd)) {
      g.append(make('path', { d: sector(from, to, IN + 2, OUT - 2, 2), fill: 'none', stroke: colors[0], 'stroke-width': 4, 'stroke-linejoin': 'round' }));
    } else {
      g.append(make('path', { d: sector(from, to, IN, OUT, 0), fill: colors[0], 'fill-rule': 'evenodd', class: 'solid' }));
    }
    g.append(make('path', { d: sector(from, to, IN - 8, OUT + 5, -GAP / 2), fill: 'transparent', 'fill-rule': 'evenodd' }));   // easier to point at
    return g;
  }));
}
