// Keep the extension's copy of the shared core in step with the web app's.
//   node tools/sync-core.mjs          copy docs/core.js -> extension/core.js
//   node tools/sync-core.mjs --check  exit 1 if they differ (for CI or before packaging)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'docs', 'core.js');
const dst = join(root, 'extension', 'core.js');

const want = readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
const have = existsSync(dst) ? readFileSync(dst, 'utf8').replace(/\r\n/g, '\n') : null;

if (process.argv.includes('--check')) {
  if (have !== want) {
    console.error('extension/core.js is out of date. Run: node tools/sync-core.mjs');
    process.exit(1);
  }
  console.log('extension/core.js matches docs/core.js');
} else if (have === want) {
  console.log('extension/core.js already up to date');
} else {
  writeFileSync(dst, want);
  console.log('copied docs/core.js -> extension/core.js');
}
