// Finds fit-statUSB lights and writes commands to them, using only what Node includes.
import { constants } from 'node:fs';
import { open, readdir, readFile, realpath } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { isValidCmd } from './core.js';

const USB_VENDOR = '2047';
const USB_PRODUCT = '03df';

// An error whose message is meant for the person using the helper.
export class LightError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

// Only serial devices: a port name must never lead to writing into an ordinary file.
export function isPortName(name, platform = process.platform) {
  if (typeof name !== 'string') return false;
  return platform === 'win32'
    ? /^COM[1-9]\d{0,2}$/.test(name)
    : /^\/dev\/(?:cu\.|tty)[A-Za-z0-9._-]+$/.test(name);
}

export const normalizePort = (name, platform = process.platform) =>
  (platform === 'win32' ? String(name).toUpperCase() : String(name));

// ---- finding lights ---------------------------------------------------------
// "    PortName    REG_SZ    COM5" -> COM5. Only the values are read, so it works in any language.
export function portsFromReg(text) {
  return [...text.matchAll(/REG_SZ\s+(COM\d+)\s*$/gm)].map(m => m[1]);
}

function regQuery(args) {
  const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
  return new Promise(resolve => {
    // A missing key makes reg.exe fail; that just means no such device.
    execFile(exe, ['query', ...args], { windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? '' : out));
  });
}

async function findWindows() {
  // The first list has every light this computer has ever seen; the second, the ports present now.
  const [known, present] = await Promise.all([
    regQuery([`HKLM\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_${USB_VENDOR}&PID_${USB_PRODUCT}`, '/s', '/v', 'PortName']),
    regQuery(['HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM']),
  ]);
  const now = new Set(portsFromReg(present));
  return portsFromReg(known).filter(p => now.has(p));
}

async function findLinux() {
  const found = [];
  for (const tty of await readdir('/sys/class/tty').catch(() => [])) {
    if (!tty.startsWith('ttyACM')) continue;
    try {
      const usb = join(await realpath(`/sys/class/tty/${tty}/device`), '..');
      const id = async f => (await readFile(join(usb, f), 'utf8')).trim().toLowerCase();
      if (await id('idVendor') === USB_VENDOR && await id('idProduct') === USB_PRODUCT) found.push(`/dev/${tty}`);
    } catch { /* unplugged while looking */ }
  }
  return found;
}

// macOS doesn't show USB IDs in /dev, so this lists every USB modem-style device.
async function findMac() {
  return (await readdir('/dev')).filter(f => f.startsWith('cu.usbmodem')).map(f => `/dev/${f}`);
}

export async function findLights(platform = process.platform) {
  const find = { win32: findWindows, linux: findLinux, darwin: findMac }[platform];
  const ports = find ? await find() : [];
  return [...new Set(ports)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

// The chosen port, or the only light attached.
export async function pickPort(chosen, find = findLights) {
  if (chosen) {
    const port = normalizePort(chosen);
    if (!isPortName(port)) throw new LightError(`"${chosen}" isn't a serial port name`);
    return port;
  }
  const lights = await find();
  if (lights.length === 1) return lights[0];
  if (!lights.length) throw new LightError('no light found; is it plugged in?');
  throw new LightError(`${lights.length} lights found (${lights.join(', ')}). Choose one with: iamworking use ${lights[0]}`);
}

// ---- writing ------------------------------------------------------------------
async function writeOnce(port, cmd) {
  const win = process.platform === 'win32';
  // Elsewhere: don't wait for a modem signal, and don't make the light this program's terminal.
  const flags = win ? 'r+' : constants.O_WRONLY | constants.O_NOCTTY | constants.O_NONBLOCK;
  const file = await open(win ? `\\\\.\\${port}` : port, flags);
  try { await file.write(cmd + '\n'); } finally { await file.close(); }
}

// Windows reports a port that another program has open as EPERM, EACCES or EBUSY.
const BUSY = new Set(['EBUSY', 'EAGAIN', ...(process.platform === 'win32' ? ['EPERM', 'EACCES'] : [])]);

function explain(e, port) {
  if (e.code === 'ENOENT' || e.code === 'ENXIO' || e.code === 'ENODEV') return `${port} isn't there; is the light plugged in?`;
  if (BUSY.has(e.code)) return `${port} is in use by another program`;
  if (e.code === 'EACCES' || e.code === 'EPERM') return `no permission to use ${port}; on Linux, add yourself to the dialout group`;
  return `couldn't write to ${port}: ${e.message}`;
}

// The port is open only for the moment of writing, so other programs can share the light. The web
// app may hold it for a second or two while a blink finishes, so a busy port is retried that long.
export async function writeLight(port, cmd, { attempts = 16, waitMs = 150, timeoutMs = 3000, write = writeOnce } = {}) {
  if (!isValidCmd(cmd)) throw new LightError('refusing to send an invalid command');
  if (!isPortName(port)) throw new LightError(`"${port}" isn't a serial port name`);
  for (let i = 1; ; i++) {
    let timer;
    try {
      await Promise.race([
        write(port, cmd),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new LightError(`${port} didn't respond; unplug the light and plug it back in`)), timeoutMs);
        }),
      ]);
      return;
    } catch (e) {
      if (e instanceof LightError) throw e;
      if (!BUSY.has(e.code) || i >= attempts) throw new LightError(explain(e, port));
      await new Promise(r => setTimeout(r, waitMs));
    } finally {
      clearTimeout(timer);
    }
  }
}
