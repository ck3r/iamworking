// Opened by the address-bar keyword ("status dnd"): sets the light, saves the status, closes.
import { resolveCommand, mainColor, writeToPort, isValidCmd, sanitizeChosen } from './core.js';

const $ = id => document.getElementById(id);
const done = (label, detail, ok) => {
  $('nowLabel').textContent = label;
  $('detail').textContent = detail || '';
  if (ok) setTimeout(() => window.close(), 700);
  else $('close').classList.remove('hidden');
};
$('close').addEventListener('click', () => window.close());

async function run() {
  const r = resolveCommand(new URLSearchParams(location.search).get('s'));
  if (!r || !isValidCmd(r.cmd)) return done('Unknown status', 'Type dnd, busy, available, meeting, away, off, a color name or a hex code.');
  const color = mainColor(r.cmd);
  $('bulb').style.backgroundColor = color;
  $('bulb').style.boxShadow = color === '#000000' ? 'none' : `0 0 18px ${color}`;
  if (!('serial' in navigator)) return done('Not supported', "This browser can't talk to USB serial devices.");
  const ports = await navigator.serial.getPorts();
  if (!ports.length) return done('Connect the light first', 'Click the iamwork.ing icon in the toolbar, then Connect light.');
  try {
    const last = sanitizeChosen((await chrome.storage.local.get('chosen')).chosen);
    await writeToPort(ports[0], r.cmd, { from: last && last.cmd });
  } catch (e) {
    return done("Couldn't change the light", `${e.message}. If another program is using it, try again.`);
  }
  await chrome.storage.local.set({ chosen: { id: r.id, name: r.name, cmd: r.cmd } });
  done(r.name, 'Light updated', true);
}

run();
