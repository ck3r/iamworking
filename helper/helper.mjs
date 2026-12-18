// The helper's shared logic: saved settings, and turning text into a status on the light.
// Used by both the command (cli.mjs) and the local web address (server.mjs).
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { clip, MAX_INPUT, resolveCommand, sanitizeChosen } from './core.js';
import { LightError, pickPort, writeLight } from './light.mjs';
import { CSS_COLORS } from './colors.mjs';

export const DEFAULT_HTTP_PORT = 4826;

export const homeDir = () => process.env.IAMWORKING_HOME || join(homedir(), '.iamworking');

// ---- saved files --------------------------------------------------------------
async function readJson(name) {
  let text;
  try {
    text = await readFile(join(homeDir(), name), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* reported below */ }
  throw new LightError(`${join(homeDir(), name)} is damaged; fix or delete it`);
}

// Written to a temporary file first, so a reader never sees half a file.
async function writeJson(name, value) {
  const dir = homeDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = join(dir, `${name}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  await writeFile(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  await rename(tmp, join(dir, name));
  await chmod(join(dir, name), 0o600);
}

export const readConfig = () => readJson('config.json');

export async function saveConfig(changes) {
  const config = { ...await readConfig(), ...changes };
  await writeJson('config.json', config);
  return config;
}

// The secret that callers of the local web address must know. Made on first use.
export async function getToken({ renew = false } = {}) {
  const { token } = await readConfig();
  if (!renew && typeof token === 'string' && /^[0-9a-f]{32,}$/.test(token)) return token;
  return (await saveConfig({ token: randomBytes(24).toString('hex') })).token;
}

// ---- statuses -----------------------------------------------------------------
// core.js asks a canvas to turn color names into hex codes. Node has no canvas, so this stands in
// for one: a known name changes fillStyle, an unknown one leaves it alone, as in a browser.
globalThis.OffscreenCanvas ??= class {
  getContext() {
    let fill = '#000000';
    return {
      get fillStyle() { return fill; },
      set fillStyle(v) {
        if (/^#[0-9a-f]{6}$/.test(v)) fill = v;
        else if (Object.hasOwn(CSS_COLORS, v)) fill = '#' + CSS_COLORS[v];
      },
    };
  }
};

// Sets the light and remembers the status. Returns { id, name, cmd, port }.
export async function setStatus(text, { port, pick = pickPort, write = writeLight } = {}) {
  const status = resolveCommand(text);
  if (!status) throw new LightError(`unknown status "${clip(String(text), MAX_INPUT)}"; see: iamworking list`, 'UNKNOWN_STATUS');
  const target = await pick(port || process.env.IAMWORKING_LIGHT || (await readConfig()).light);
  await write(target, status.cmd);
  await writeJson('status.json', { ...status, at: new Date().toISOString() });
  return { ...status, port: target };
}

// The last status this helper set, or null. The light can't be asked what it's showing,
// so a change made by another program isn't seen here.
export async function lastStatus() {
  const saved = await readJson('status.json');
  const status = sanitizeChosen(saved);
  return status && { ...status, at: typeof saved.at === 'string' ? saved.at : null };
}
