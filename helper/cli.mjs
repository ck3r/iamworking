#!/usr/bin/env node
// iamworking: set the status light from the command line. Run "iamworking help" for usage.
import { STATUSES, resolveCommand } from './core.js';
import { DEFAULT_HTTP_PORT, getToken, lastStatus, readConfig, saveConfig, setStatus } from './helper.mjs';
import { findLights, isPortName, LightError, normalizePort } from './light.mjs';
import { createHelperServer, listen } from './server.mjs';

const HELP = `Usage: iamworking <command>

  <status>           set the light: a status, a color name or a hex code
  list               show the statuses you can use
  status             show the last status set by this helper
  lights             show the lights attached to this computer
  use <port|auto>    choose a light when there are several (for example COM5)
  serve [number]     let other programs change the light at http://127.0.0.1:${DEFAULT_HTTP_PORT}
  url <status>       print the address that sets a status, secret token included
  new-token          replace the secret token; old addresses stop working
  help               show this

Set a different light just once with --light, as in: iamworking dnd --light COM5`;

class UsageError extends Error {}

function httpPort(text) {
  const n = Number(text);
  if (!/^\d+$/.test(text) || n < 1024 || n > 65535) throw new UsageError('the port number must be from 1024 to 65535');
  return n;
}

const savedHttpPort = async () => {
  const { httpPort: n } = await readConfig();
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : DEFAULT_HTTP_PORT;
};

const COMMANDS = {
  async set(words, { light }) {
    if (!words.length) throw new UsageError('say which status, for example: iamworking set dnd');
    const s = await setStatus(words.join(' '), { port: light });
    console.log(`${s.name} (${s.port})`);
  },
  async list() {
    for (const s of STATUSES) console.log(`${s.id.padEnd(11)}${s.hint.padEnd(14)}${s.also.length ? `also: ${s.also.join(', ')}` : ''}`.trimEnd());
    console.log('Or any color: orange, "hot pink", ff8800');
  },
  async status() {
    const s = await lastStatus();
    console.log(s ? `${s.name}${s.at ? `, set ${new Date(s.at).toLocaleString()}` : ''}` : 'nothing set yet');
  },
  async lights() {
    const { light } = await readConfig();
    const found = await findLights();
    if (!found.length) console.log('no lights found');
    for (const p of found) console.log(p + (p === light ? '  (in use)' : ''));
    if (light && !found.includes(light)) console.log(`${light}  (chosen, but not found)`);
  },
  async use([port]) {
    if (!port) throw new UsageError('say which light, for example: iamworking use COM5');
    if (port.toLowerCase() === 'auto') {
      await saveConfig({ light: undefined });
      console.log('using whichever light is attached');
      return;
    }
    const name = normalizePort(port);
    if (!isPortName(name)) throw new UsageError(`"${port}" isn't a serial port name`);
    await saveConfig({ light: name });
    console.log(`using ${name}`);
  },
  async serve([number]) {
    const port = number === undefined ? await savedHttpPort() : httpPort(number);
    const server = createHelperServer({
      token: await getToken(),
      log: msg => console.log(`${new Date().toLocaleTimeString()}  ${msg}`),
    });
    await listen(server, port);
    if (number !== undefined) await saveConfig({ httpPort: port });   // so "url" prints the right address
    console.log(`Listening on http://127.0.0.1:${port}, for this computer only. Press Ctrl+C to stop.`);
    console.log('For an address to paste into another program, run: iamworking url dnd');
  },
  async url(words) {
    const text = words.join(' ');
    if (!resolveCommand(text)) throw new UsageError('say which status, for example: iamworking url dnd');
    const q = new URLSearchParams({ s: text, token: await getToken() });
    console.log(`http://127.0.0.1:${await savedHttpPort()}/set?${q}`);
  },
  async 'new-token'() {
    await getToken({ renew: true });
    console.log('New token made. Restart "iamworking serve" and update any saved addresses.');
  },
  async help() { console.log(HELP); },
};

function parseArgs(argv) {
  const words = [];
  let light;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--light') {
      light = argv[++i];
      if (!light) throw new UsageError('--light needs a port, for example COM5');
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      return { name: 'help', words: [], light };
    } else if (argv[i].startsWith('--')) {
      throw new UsageError(`unknown option ${argv[i]}`);
    } else words.push(argv[i]);
  }
  return { name: words.shift() || 'help', words, light };
}

try {
  const { name, words, light } = parseArgs(process.argv.slice(2));
  if (Object.hasOwn(COMMANDS, name)) await COMMANDS[name](words, { light });
  else if (resolveCommand([name, ...words].join(' '))) await COMMANDS.set([name, ...words], { light });   // "iamworking dnd"
  else throw new UsageError(`unknown command "${name}"; see: iamworking help`);
} catch (e) {
  if (!(e instanceof UsageError || e instanceof LightError)) throw e;
  console.error(`iamworking: ${e.message}`);
  // exit(), not exitCode: a write to a light that stopped responding may still be pending.
  process.exit(e instanceof UsageError ? 2 : 1);
}
