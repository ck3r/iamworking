// The local web address: lets a Stream Deck, hotkey tool or agent change the light.
// Only this computer can reach it, and every request needs the secret token.
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { STATUSES } from './core.js';
import { lastStatus, setStatus } from './helper.mjs';
import { LightError } from './light.mjs';

const HOST = '127.0.0.1';
const digest = s => createHash('sha256').update(String(s)).digest();

export function createHelperServer({ token, set = setStatus, last = lastStatus, log = () => {} }) {
  if (!token) throw new Error('the server needs a token');
  const want = digest(token);
  let queue = Promise.resolve();   // one change at a time, in the order they arrive

  async function answer(req) {
    // A website could point its own domain at 127.0.0.1; its requests would carry that name here.
    const port = req.socket.localPort;
    if (![`${HOST}:${port}`, `localhost:${port}`].includes(req.headers.host)) return [403, { error: 'wrong host' }];
    // Browsers add Origin to requests made by a website's code. None has business here.
    if (req.headers.origin !== undefined) return [403, { error: 'not available to websites' }];

    const url = new URL(req.url, `http://${HOST}`);
    const bearer = /^Bearer (\S+)$/i.exec(req.headers.authorization || '');
    const given = bearer ? bearer[1] : url.searchParams.get('token') || '';
    if (!timingSafeEqual(digest(given), want)) return [401, { error: 'missing or wrong token' }];

    // Changing the light with GET is deliberate: many button tools can only open an address.
    const isGet = req.method === 'GET';
    if (url.pathname === '/set') {
      if (!isGet && req.method !== 'POST') return [405, { error: 'use GET or POST' }];
      const text = url.searchParams.get('s');
      if (!text) return [400, { error: 'say which status: /set?s=dnd' }];
      const change = queue.then(() => set(text));
      queue = change.catch(() => {});
      const { id, name, cmd } = await change;
      log(`set ${name}`);
      return [200, { id, name, cmd }];
    }
    if (url.pathname === '/status') return isGet ? [200, { status: await last() }] : [405, { error: 'use GET' }];
    if (url.pathname === '/statuses') {
      return isGet ? [200, { statuses: STATUSES.map(({ id, name, cmd }) => ({ id, name, cmd })) }] : [405, { error: 'use GET' }];
    }
    return [404, { error: 'try /set?s=dnd, /status or /statuses' }];
  }

  return createServer(async (req, res) => {
    req.resume();   // bodies aren't used
    let code, body;
    try {
      [code, body] = await answer(req);
    } catch (e) {
      const known = e instanceof LightError;
      [code, body] = [known ? (e.code === 'UNKNOWN_STATUS' ? 400 : 503) : 500, { error: known ? e.message : 'something went wrong' }];
      log(`error: ${e.message}`);
    }
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
    });
    res.end(JSON.stringify(body) + '\n');
  });
}

export function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', e => reject(e.code === 'EADDRINUSE'
      ? new LightError(`port ${port} is taken; the helper may already be running. To use another: iamworking serve 4827`) : e));
    server.listen(port, HOST, () => resolve(server.address().port));
  });
}
