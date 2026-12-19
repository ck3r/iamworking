// The share previews, and the words promised to agents (docs/llms.txt, docs/agents), must stay true.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolveCommand } from '../helper/core.js';
import '../helper/helper.mjs';   // color names
import { wordProblem } from '../docs/statuses.js';
import { pages } from '../tools/make-status-pages.mjs';

const url = f => new URL(`../docs/${f}`, import.meta.url);
const read = f => readFileSync(url(f), 'utf8').replace(/\r\n/g, '\n');
const meta = (html, name) => html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1];

for (const [file, address] of [['index.html', ''], ['agents/index.html', 'agents/'], ['delivery/index.html', 'delivery/'], ['privacy/index.html', 'privacy/']]) {
  test(`${file} has a complete share preview`, () => {
    const html = read(file);
    assert.ok(html.match(/<title>(.*)<\/title>/)[1].length <= 60);
    assert.ok(meta(html, 'description').length <= 160, `${meta(html, 'description').length} characters`);
    assert.equal(meta(html, 'og:url'), `https://iamwork.ing/${address}`);
    assert.ok(html.includes(`<link rel="canonical" href="https://iamwork.ing/${address}">`));
    for (const k of ['og:title', 'og:description', 'og:image:alt', 'twitter:card']) assert.ok(meta(html, k), k);
    const png = readFileSync(url(meta(html, 'og:image').replace('https://iamwork.ing/', '')));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
    assert.ok(png.length < 300_000);
    assert.ok(read('sitemap.xml').includes(`<loc>https://iamwork.ing/${address}</loc>`));
  });
}
test('every status link has its own up-to-date preview page', () => {
  assert.ok(pages().length >= 20);
  for (const { file, id, html } of pages()) {
    assert.equal(read(file), html, `${file}: run node tools/make-status-pages.mjs`);
    assert.equal(resolveCommand(file.replace('.html', '')).id, id);
    assert.ok(meta(html, 'description').length <= 160, file);
    const png = readFileSync(url(meta(html, 'og:image').replace('https://iamwork.ing/', '')));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
    assert.ok(png.length < 300_000);
  }
});
test('the structured data is valid and matches the description', () => {
  const html = read('index.html');
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.description, meta(html, 'description'));
});
test('every command and word given to agents works', () => {
  const text = read('llms.txt') + read('agents/index.html');
  const own = new Set(['status', 'lights', 'use', 'url']);
  const said = [...text.matchAll(/[`>]iamworking ([a-z]+)/g)].map(m => m[1]).filter(w => !own.has(w));
  const words = [...read('llms.txt').split('## Words')[1].split('## Pages')[0].matchAll(/`([a-z0-9]+)`/g)].map(m => m[1]);
  assert.ok(said.length >= 10 && words.length >= 12);
  for (const w of [...said, ...words]) assert.ok(resolveCommand(w), w);
});
test("a status can't take the link of a page on the site", () => {
  for (const page of ['agents', 'delivery', 'privacy']) {
    assert.match(wordProblem(null, `/${page}`), /page/);
    assert.ok(existsSync(url(`${page}/index.html`)));
  }
});
test('every file the page loads is kept for offline use', () => {
  const kept = read('sw.js');
  for (const [, file] of [...read('app.js').matchAll(/from '(\.\/\w+\.js)'/g)]) assert.ok(kept.includes(`'${file}'`), file);
  const here = new Set([...read('delivery/index.html').matchAll(/ id="(\w+)"/g)].map(m => m[1]));
  for (const [, id] of read('delivery/index.html').matchAll(/href="#(\w+)"/g)) assert.ok(here.has(id), id);
  const parts = read('app.js').match(/const PARTS = \{([\s\S]*?)\n\};/)[1];
  for (const [, word] of read('delivery/index.html').matchAll(/href="\/#(\w+)"/g)) assert.ok(parts.includes(`${word}:`), word);
});
