// Tests for the clock that keeps the page in time with the light (docs/pulse.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beat, frameAt, steadyColor } from '../docs/pulse.js';
import { STATUSES, writeToPort } from '../docs/core.js';

const cmd = id => STATUSES.find(s => s.id === id).cmd;

test('a blink keeps the light\'s own time, fades included, without drifting', () => {
  const dnd = cmd('dnd');                     // 0.6 s red and 0.2 s dark, plus two fades: 1.4 s
  for (const start of [0, 1400, 1400 * 100_000]) {
    assert.deepEqual(frameAt(dnd, start), { color: '#FF0000', left: 900 });
    assert.deepEqual(frameAt(dnd, start + 899), { color: '#FF0000', left: 1 });
    assert.deepEqual(frameAt(dnd, start + 900), { color: '#000000', left: 500 });
  }
});
test('a solid color never changes', () => {
  assert.deepEqual(frameAt('#00FF00', 12345), { color: '#00FF00', left: Infinity });
});
test('no status flashes more than twice a second on screen', () => {
  for (const s of STATUSES) for (const step of beat(s.cmd)) assert.ok(beat(s.cmd).length < 2 || step.ms >= 250, s.id);
});
test('a command that can\'t blink shows its lit color', () => {
  assert.equal(steadyColor('B#000000-0200#FF0000-0600'), '#FF0000');
  assert.equal(steadyColor(cmd('off')), '#000000');
});
test('the page is told exactly what was sent, once, after it was sent', async () => {
  const events = [];
  const port = { writable: null,
    async open() { this.writable = { getWriter: () => ({ write: async b => { events.push('write ' + new TextDecoder().decode(b).trim()); }, releaseLock() {} }) }; },
    async close() { this.writable = null; } };
  await writeToPort(port, '#00FF00', { onSent: sent => events.push('sent ' + sent) });
  assert.deepEqual(events, ['write #00FF00', 'sent #00FF00']);
});
