// Makes the small page behind each status link, such as docs/dnd.html for iamwork.ing/dnd. It gives the
// link its own preview when it's shared, and 404.js sends whoever opens it on to the app.
//   node tools/make-status-pages.mjs    run it after changing a built-in status in docs/core.js
// The pictures come from tools/share-cards.html.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STATUSES } from '../docs/core.js';

const LOOKS = {
  dnd: 'Blinking red', busy: 'Solid red', available: 'Solid green', meeting: 'Solid blue', away: 'Solid purple',
  yellow: 'Blinking yellow', party: 'Cycling red, green and blue', police: 'Flashing red and blue', off: 'No light',
};
// The site's own picture already shows Available.
export const picture = id => (id === 'available' ? 'share.png' : `status-${id}.png`);

const page = (word, { id, name }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<!-- Made by tools/make-status-pages.mjs. 404.js opens the app as /?s=${word}. -->
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types 'none'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${name} · iamwork.ing</title>
<meta name="description" content="${LOOKS[id]} on a status light for your desk. Opening this link sets your own light to it, if you have one connected.">
<meta property="og:type" content="website">
<meta property="og:site_name" content="iamwork.ing">
<meta property="og:url" content="https://iamwork.ing/${word}">
<meta property="og:title" content="${name}">
<meta property="og:description" content="${LOOKS[id]} on a status light for your desk. Opening this link sets your own light to it, if you have one connected.">
<meta property="og:image" content="https://iamwork.ing/media/${picture(id)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="A dial with a big light, set to ${name}: ${LOOKS[id].toLowerCase()}.">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/icons/icon-192.png" type="image/png">
<script src="/404.js"></script>
<script src="/theme.js"></script>
<link rel="stylesheet" href="/app.css">
</head>
<body>
<main class="plain">
  <h1>${name}</h1>
  <p><a href="/?s=${word}">Set your light to this</a>, or <a href="/">open the status light</a>.</p>
</main>
</body>
</html>
`;

// Every word that works as a link: the status's own, and its other names.
export const pages = () => STATUSES.flatMap(s => [s.id, ...s.also.filter(w => !w.includes(' '))].map(word => ({ file: `${word}.html`, id: s.id, html: page(word, s) })));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const { file, html } of pages()) writeFileSync(new URL(`../docs/${file}`, import.meta.url), html);
  console.log(`wrote ${pages().length} pages`);
}
