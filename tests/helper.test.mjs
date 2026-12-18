// Tests for the local helper (helper/). No light needed: writes go to a stand-in.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveCommand, STATUSES } from '../helper/core.js';
import { getToken, lastStatus, readConfig, saveConfig, setStatus } from '../helper/helper.mjs';
import { isPortName, LightError, normalizePort, pickPort, portsFromReg, writeLight } from '../helper/light.mjs';
import { createHelperServer, listen } from '../helper/server.mjs';

// Use a throwaway settings folder, never the real one.
before(async () => {
  process.env.IAMWORKING_HOME = await mkdtemp(join(tmpdir(), 'iamworking-'));
  delete process.env.IAMWORKING_LIGHT;
});
after(() => rm(process.env.IAMWORKING_HOME, { recursive: true, force: true }));

const PORT = process.platform === 'win32' ? 'COM5' : '/dev/ttyACM0';

describe('finding a light', () => {
  test('only serial device names are accepted', () => {
    for (const p of ['COM5', 'COM12']) assert.ok(isPortName(p, 'win32'), p);
    for (const p of ['COM0', 'COM', 'C:\\x', 'COM5\\..\\x', '..\\COM5', '', null]) assert.ok(!isPortName(p, 'win32'), String(p));
    for (const p of ['/dev/ttyACM0', '/dev/cu.usbmodem1101']) assert.ok(isPortName(p, 'linux'), p);
    for (const p of ['/dev/sda', '/dev/tty/../sda', '/etc/passwd', 'COM5']) assert.ok(!isPortName(p, 'linux'), p);
    assert.equal(normalizePort('com5', 'win32'), 'COM5');
  });

  test('reads port names from registry output', () => {
    const out = 'HKEY_LOCAL_MACHINE\\X\\Device Parameters\r\n    PortName    REG_SZ    COM5\r\n\r\n    \\Device\\USBSER000    REG_SZ    COM16\r\n';
    assert.deepEqual(portsFromReg(out), ['COM5', 'COM16']);
    assert.deepEqual(portsFromReg(''), []);
  });

  test('uses the chosen light, or the only one', async () => {
    assert.equal(await pickPort(PORT, () => assert.fail('should not look')), PORT);
    assert.equal(await pickPort(undefined, async () => [PORT]), PORT);
  });

  test('explains when there are none, several, or a bad name', async () => {
    await assert.rejects(pickPort(undefined, async () => []), /no light found/);
    await assert.rejects(pickPort(undefined, async () => ['COM5', 'COM6']), /2 lights found \(COM5, COM6\).*iamworking use/);
    await assert.rejects(pickPort('notes.txt'), /isn't a serial port/);
  });
});

describe('writing to a light', () => {
  const failing = (code, times) => {
    const write = async () => { write.calls++; if (write.calls <= times) throw Object.assign(new Error(code), { code }); };
    write.calls = 0;
    return write;
  };

  test('retries while another program has the light', async () => {
    const write = failing('EBUSY', 2);
    await writeLight(PORT, '#00FF00', { write, waitMs: 1 });
    assert.equal(write.calls, 3);
  });

  test('gives up with a clear message', async () => {
    const write = failing('EBUSY', 99);
    await assert.rejects(writeLight(PORT, '#00FF00', { write, waitMs: 1, attempts: 3 }), /in use by another program/);
    assert.equal(write.calls, 3);
  });

  test('an unplugged light is reported at once', async () => {
    const write = failing('ENOENT', 99);
    await assert.rejects(writeLight(PORT, '#00FF00', { write }), /plugged in/);
    assert.equal(write.calls, 1);
  });

  test('a light that never responds times out', async () => {
    await assert.rejects(writeLight(PORT, '#00FF00', { write: () => new Promise(() => {}), timeoutMs: 20 }), /didn't respond/);
  });

  test('never writes a bad command or to a bad port', async () => {
    const write = () => assert.fail('should not write');
    await assert.rejects(writeLight(PORT, '#00FF00\n#FF0000', { write }), /invalid command/);
    await assert.rejects(writeLight('notes.txt', '#00FF00', { write }), /isn't a serial port/);
  });
});

describe('settings and statuses', () => {
  test('color names work without a browser', () => {
    assert.equal(resolveCommand('hot pink').cmd, '#FF69B4');
    assert.equal(resolveCommand('yellow').id, 'yellow');
    for (const t of ['notacolor', 'constructor', 'toString']) assert.equal(resolveCommand(t), null, t);
  });

  test('settings are kept, and the token stays the same until renewed', async () => {
    await saveConfig({ light: PORT });
    const token = await getToken();
    assert.match(token, /^[0-9a-f]{48}$/);
    assert.equal(await getToken(), token);
    assert.notEqual(await getToken({ renew: true }), token);
    assert.equal((await readConfig()).light, PORT);
    assert.deepEqual((await readdir(process.env.IAMWORKING_HOME)).filter(f => f.endsWith('.tmp')), []);
  });

  test('setting a status writes it and remembers it', async () => {
    const sent = [];
    const s = await setStatus('/dnd', { port: PORT, write: async (...a) => { sent.push(a); } });
    assert.equal(s.id, 'dnd');
    assert.deepEqual(sent, [[PORT, s.cmd]]);
    assert.equal((await lastStatus()).id, 'dnd');
  });

  test('a failed or unknown status leaves the remembered one alone', async () => {
    const write = async () => { throw new LightError('unplugged'); };
    await assert.rejects(setStatus('off', { port: PORT, write }), /unplugged/);
    await assert.rejects(setStatus('nonsense', { port: PORT, write }), /unknown status/);
    assert.equal((await lastStatus()).id, 'dnd');
  });

  test('a damaged settings file is reported, not overwritten', async () => {
    const real = await readConfig();
    await writeFile(join(process.env.IAMWORKING_HOME, 'config.json'), '{oops');
    await assert.rejects(getToken(), /damaged/);
    await writeFile(join(process.env.IAMWORKING_HOME, 'config.json'), JSON.stringify(real));
  });
});

describe('the command', () => {
  // A port that doesn't exist: the command gets as far as the light without changing a real one.
  const missing = process.platform === 'win32' ? 'COM255' : '/dev/ttyACM255';
  const cli = fileURLToPath(new URL('../helper/cli.mjs', import.meta.url));
  const run = (...args) => {
    const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  test('a status works with or without "set"', () => {
    for (const args of [['set', 'dnd'], ['dnd'], ['/brb'], ['hot', 'pink']]) {
      const r = run(...args, '--light', missing);
      assert.equal(r.code, 1, args.join(' '));
      assert.match(r.err, /isn't there/, args.join(' '));
    }
  });

  test('commands come first, and unknown words are refused', () => {
    assert.match(run('list').out, /^busy +solid red/m);
    const r = run('nonsense', '--light', missing);
    assert.deepEqual([r.code, /unknown command "nonsense"/.test(r.err)], [2, true]);
  });

  test('no command is also a status, which would hide it', () => {
    for (const c of ['set', 'list', 'status', 'lights', 'use', 'serve', 'url', 'new-token', 'help']) assert.equal(resolveCommand(c), null, c);
  });
});

describe('local web address', () => {
  const token = 'test-token';
  let server, port, sets, fail;

  before(async () => {
    server = createHelperServer({
      token,
      set: async text => {
        if (fail) throw fail;
        sets.push(text);
        return { ...resolveCommand(text), port: PORT };
      },
      last: async () => resolveCommand('away'),
    });
    port = await listen(server, 0);
  });
  after(() => server.close());
  beforeEach(() => { sets = []; fail = null; });

  const call = (path, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers, agent: false }, res => {
      let text = '';
      res.on('data', d => { text += d; });
      res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, body: JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end();
  });

  test('listens on this computer only', () => assert.equal(server.address().address, '127.0.0.1'));

  test('sets a status with the token in the address or a header', async () => {
    const r = await call(`/set?s=dnd&token=${token}`);
    assert.equal(r.code, 200);
    assert.deepEqual(r.body, { id: 'dnd', name: 'Do not disturb', cmd: 'B#FF0000-0600#000000-0200' });
    assert.equal((await call('/set?s=hot+pink', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })).code, 200);
    assert.deepEqual(sets, ['dnd', 'hot pink']);
  });

  test('refuses a missing or wrong token', async () => {
    for (const path of ['/set?s=dnd', '/set?s=dnd&token=nope', '/status', '/statuses']) assert.equal((await call(path)).code, 401, path);
    assert.deepEqual(sets, []);
  });

  test('refuses websites, even with the token', async () => {
    const path = `/set?s=dnd&token=${token}`;
    assert.equal((await call(path, { headers: { Origin: 'https://example.com' } })).code, 403);
    assert.equal((await call(path, { headers: { Host: `example.com:${port}` } })).code, 403);
    assert.equal((await call(path)).headers['access-control-allow-origin'], undefined);
    assert.equal(sets.length, 1);
  });

  test('reports the last status and the list', async () => {
    assert.equal((await call(`/status?token=${token}`)).body.status.id, 'away');
    assert.equal((await call(`/statuses?token=${token}`)).body.statuses.length, STATUSES.length);
  });

  test('explains mistakes', async () => {
    assert.equal((await call(`/set?token=${token}`)).code, 400);
    assert.equal((await call(`/nope?token=${token}`)).code, 404);
    assert.equal((await call(`/set?s=dnd&token=${token}`, { method: 'DELETE' })).code, 405);
    fail = new LightError('unknown status', 'UNKNOWN_STATUS');
    assert.equal((await call(`/set?s=x&token=${token}`)).code, 400);
  });

  test('a light problem is explained, and the next request still works', async () => {
    fail = new LightError('COM5 is in use by another program');
    const r = await call(`/set?s=dnd&token=${token}`);
    assert.deepEqual([r.code, r.body.error], [503, 'COM5 is in use by another program']);
    fail = new Error('secret detail');
    const r2 = await call(`/set?s=dnd&token=${token}`);
    assert.deepEqual([r2.code, r2.body.error], [500, 'something went wrong']);
    fail = null;
    assert.equal((await call(`/set?s=dnd&token=${token}`)).code, 200);
  });

  test('says so when the port number is taken', async () => {
    await assert.rejects(listen(createHelperServer({ token }), port), /taken/);
  });
});
