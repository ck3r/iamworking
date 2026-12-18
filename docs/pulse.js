// One clock for everything that shows the light's color: the dial, the dot, the tab icon and the
// pop-out. It counts from the moment a command reached the light, so they keep the light's time
// however late a timer fires. No DOM here, so it can be tested on its own.
import { parseCmd, FADE_MS } from './core.js';

// The light fades into each step on top of the step's own time. That also keeps every step long
// enough for a large area on screen: at most two flashes a second, where three can trigger seizures.
export const beat = cmd => parseCmd(cmd).map(s => ({ color: s.color, ms: s.ms + FADE_MS }));

// The color showing some time after a command started, and how long until the next one.
export function frameAt(cmd, elapsed) {
  const steps = beat(cmd);
  if (steps.length < 2) return { color: steps[0].color, left: Infinity };
  const period = steps.reduce((ms, s) => ms + s.ms, 0);
  let t = ((elapsed % period) + period) % period;
  for (const s of steps) {
    if (t < s.ms) return { color: s.color, left: s.ms - t };
    t -= s.ms;
  }
  return { color: steps[0].color, left: steps[0].ms };
}

// The color that stands for a command when it can't blink.
export function steadyColor(cmd) {
  const steps = parseCmd(cmd);
  return (steps.find(s => s.color !== '#000000') || steps[0]).color;
}
