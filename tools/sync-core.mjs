// Keep the extension's and the helper's copies of the shared core in step with the web app's.
//   node tools/sync-core.mjs          copy docs/core.js to extension/core.js and helper/core.js
//   node tools/sync-core.mjs --check  exit 1 if they differ (for CI or before packaging)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const want = read(join(root, 'docs', 'core.js'));
const check = process.argv.includes('--check');

for (const copy of ['extension/core.js', 'helper/core.js']) {
  const dst = join(root, copy);
  if (existsSync(dst) && read(dst) === want) {
    console.log(`${copy} matches docs/core.js`);
  } else if (check) {
    console.error(`${copy} is out of date. Run: node tools/sync-core.mjs`);
    process.exitCode = 1;
  } else {
    writeFileSync(dst, want);
    console.log(`copied docs/core.js -> ${copy}`);
  }
}
