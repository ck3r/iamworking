// Guardrails: these fail when a change loosens the site's protections or makes the privacy page untrue.
// If a change is deliberate, update docs/privacy/index.html along with the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8').replace(/\r\n/g, '\n');
const list = (dir, ext) => readdirSync(new URL(dir, root), { recursive: true }).map(f => `${dir}/${f}`.replaceAll('\\', '/')).filter(f => f.endsWith(ext));
const policy = text => Object.fromEntries(text.split(';').map(d => d.trim()).filter(Boolean).map(d => { const [k, ...v] = d.split(/\s+/); return [k, v.join(' ')]; }));
const pages = list('docs', '.html');
const scripts = [...list('docs', '.js'), ...list('extension', '.js')];

test('every page has a strict policy and sends no referrer', () => {
  assert.ok(pages.length >= 5);
  for (const f of pages) {
    const html = read(f), csp = policy(html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1]);
    assert.equal(csp['default-src'], "'none'", f);
    assert.equal(csp['script-src'], "'self'", f);
    assert.equal(csp['style-src'], "'self'", f);
    assert.equal(csp['base-uri'], "'none'", f);
    assert.equal(csp['form-action'], "'none'", f);
    assert.equal(csp['require-trusted-types-for'], "'script'", f);
    assert.equal(csp['connect-src'], f === 'docs/index.html' ? "'self' https://status.claude.com" : undefined, f);
    assert.doesNotMatch(Object.values(csp).join(' '), /unsafe|\*|http:/, f);
    assert.ok(html.indexOf('Content-Security-Policy') < html.search(/<script|<link/), `${f}: the policy comes first`);
    assert.ok(html.includes('<meta name="referrer" content="no-referrer">'), f);
  }
});
test('pages load only this site\'s own files, with no code in the HTML', () => {
  for (const f of pages) {
    const html = read(f);
    for (const [tag] of html.matchAll(/<(?:script|img|iframe|source|video|audio|embed|object)\b[^>]*>/g)) {
      assert.doesNotMatch(tag, /(?:src|data)="(?:https?:)?\/\//, f);
      if (tag.startsWith('<script')) assert.match(tag, / src="|type="application\/ld\+json"/, f);
    }
    for (const [tag] of html.matchAll(/<link\b[^>]*>/g)) if (/rel="(?:stylesheet|icon|manifest|preload|modulepreload|apple-touch-icon)"/.test(tag)) assert.doesNotMatch(tag, /href="(?:https?:)?\/\//, f);
    assert.doesNotMatch(html, /<[^>]+\s(?:on\w+|style)=/, f);
  }
});
test('scripts build no HTML from text, set no cookies and know no other hosts', () => {
  for (const f of scripts) {
    const js = read(f);
    assert.doesNotMatch(js, /\.(?:innerHTML|outerHTML|srcdoc)\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function|document\.cookie|sendBeacon|XMLHttpRequest|WebSocket|importScripts/, f);
    const code = js.replace(/^\s*\/\/.*$/gm, '');
    for (const [, host] of code.matchAll(/https?:\/\/([\w.-]+)/g)) assert.ok(['status.claude.com', 'www.w3.org'].includes(host), `${f}: ${host}`);
  }
});
test('everything the page saves is on the privacy page', () => {
  // The setting, and the words on the privacy page that cover it.
  const COVERED = {
    chosen: 'current status', lastOn: 'current status', showing: 'current status', following: 'Days you plan', statuses: 'statuses you add',
    today: 'timeline', plans: 'Days you plan', light: 'your lights', lightNames: 'your lights', lightStatuses: 'last status of each',
    theme: 'theme', workday: 'workday', zone: 'time zone', showClock: 'clock', wholeDay: 'settings', dayOpen: 'settings', watch: 'settings',
  };
  const page = read('docs/privacy/index.html');
  const js = list('docs', '.js').map(read).join('\n');
  const saved = new Set([...js.matchAll(/store\.set\('(\w+)'/g)].map(m => m[1]));
  assert.ok(saved.size >= 10);
  for (const k of saved) assert.ok(COVERED[k] && page.includes(COVERED[k]), `"${k}" is saved but not covered by the privacy page`);
  assert.equal([...js.matchAll(/localStorage\.setItem/g)].length, 1, 'everything is saved through store');
  assert.doesNotMatch(js, /sessionStorage|indexedDB/);
});
test('the service worker keeps status words off the network', async () => {
  const on = {}, asked = [];
  const scope = 'https://iamwork.ing/';
  const self = { registration: { scope }, addEventListener: (k, f) => { on[k] = f; } };
  const caches = { open: async () => ({ put() {} }) };
  const fetch = async req => { asked.push(req.url); return { ok: false }; };
  new Function('self', 'caches', 'fetch', 'Request', read('docs/sw.js'))(self, caches, fetch, class { constructor(url, o) { Object.assign(this, { url }, o); } });
  const open = async path => {
    let answer;
    on.fetch({ request: { method: 'GET', mode: 'navigate', url: scope + path }, respondWith: r => { answer = r; }, waitUntil() {} });
    return await answer;
  };
  await open('?s=dnd');
  assert.deepEqual(asked.splice(0), [scope]);
  assert.equal((await open('dnd')).headers.get('location'), `${scope}?s=dnd`);
  assert.equal((await open('dnd/?demo')).headers.get('location'), `${scope}?s=dnd&demo`);
  assert.equal((await open('hot%20pink')).headers.get('location'), `${scope}?s=hot%20pink`);
  assert.deepEqual(asked, []);
  for (const p of ['agents/', 'delivery', 'privacy/', 'llms.txt', '.well-known/security.txt']) { await open(p); assert.deepEqual(asked.splice(0), [scope + p]); }
});
test('the extension asks for no more than it needs', () => {
  const m = JSON.parse(read('extension/manifest.json'));
  assert.deepEqual(m.permissions, ['storage', 'alarms', 'notifications']);
  for (const k of ['host_permissions', 'optional_permissions', 'optional_host_permissions', 'content_scripts', 'externally_connectable', 'web_accessible_resources']) assert.equal(m[k], undefined, k);
  const csp = policy(m.content_security_policy.extension_pages);
  assert.equal(csp['default-src'], "'none'");
  assert.equal(csp['script-src'], "'self'");
  assert.equal(csp['connect-src'], 'https://status.claude.com');
});
test('GitHub Actions are pinned and get only the access they need', () => {
  for (const f of list('.github/workflows', '.yml')) {
    const yml = read(f);
    for (const [, ref] of yml.matchAll(/uses:\s*\S+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/, f);
    assert.match(yml, /^permissions:\n  contents: (?:read|write)\b.*\n\n/m, f);
    assert.doesNotMatch(yml, /pull_request_target/, f);
  }
});
test('security.txt is complete and not out of date', () => {
  const txt = read('docs/.well-known/security.txt');
  assert.match(txt, /^Contact: https:\/\//m);
  assert.ok(new Date(txt.match(/^Expires: (.*)$/m)[1]) > new Date(), 'renew the Expires date');
});
