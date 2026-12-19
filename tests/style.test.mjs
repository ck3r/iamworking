// Keeps the look to one small set of text sizes, weights, corners, borders and colors, all named at
// the top of docs/app.css. The pop-out (docs/pip.css) can't share that file, so it repeats the values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../docs/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
const root = css => css.slice(css.indexOf(':root'), css.indexOf('}') + 1);
const tokens = css => Object.fromEntries([...root(css).matchAll(/(--[\w-]+): ([^;]+);/g)].map(m => [m[1], m[2]]));
const rules = css => css.replace(root(css), '');
const all = (css, re) => [...css.matchAll(re)].map(m => (m[1] ?? '').trim());

for (const file of ['app.css', 'pip.css']) {
  const css = rules(read(file));
  test(`${file}: text uses the named sizes and two weights`, () => {
    // The clock is sized by the dial it sits in.
    const sizes = all(css, /[^-]font-size: ([^;}]+)/g).filter(v => !/--digits|\.18em/.test(v));
    const short = all(css, /[^-]font: ([^;}]+)/g).filter(v => v !== 'inherit');
    for (const v of sizes) assert.match(v, /^var\(--text-(xs|s|m|l|xl|display)\)$/);
    for (const v of short) assert.match(v, /^(600 )?var\(--text-(xs|s|m|l|xl)\)(\/[\d.]+)? var\(--(sans|mono)\)$/);
    for (const v of all(css, /font-weight: ([^;}]+)/g)) assert.match(v, /^(400|600)$/);
  });
  test(`${file}: corners are round, large, pill or circle, and borders are 1 or 2 pixels`, () => {
    for (const v of all(css, /border-radius: ([^;}]+)/g)) assert.match(v, /^(var\(--(round|round-l|pill)\)|50%)$/);
    for (const v of all(css, /(?:border(?:-\w+)?|outline): (?:calc\([^;}]*|([\d.]+px)[^;}]*)/g).filter(Boolean)) assert.match(v, /^[12]px$/);
  });
  test(`${file}: colors are named`, () => {
    assert.deepEqual(all(css, /(#[0-9a-f]{6}\b)/gi), []);
  });
}
test('the pop-out uses the same values as the page', () => {
  const page = tokens(read('app.css')), pip = tokens(read('pip.css'));
  for (const [name, value] of Object.entries(pip)) assert.equal(value, page[name], name);
});
