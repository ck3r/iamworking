// What the app's page needs before it's first drawn, so nothing moves when the app itself arrives.
// A plain script in the head, after the styles, like theme.js.

// The dial's size for a stage `w` wide, in a window `page` wide and `tall` high. dial.js uses it too.
globalThis.dialSize = (w, page, tall) => {
  const phone = w < 640;
  const low = tall < 500;                  // a phone on its side
  // The current name is enlarged, and the longest one must still fit.
  const grow = phone ? Math.max(.1, Math.min(.4, .25 + (w - 360) * .003)) : low ? .6 : 1;
  const most = phone || low ? 7 : 9;
  const dot = phone ? 10 : 14;             // from a name's left edge to the middle of its dot (.opt's padding + 6)
  const lift = phone ? 8 : 14;
  const name = 135 * (1 + grow);           // a phone's room for a name like Do not disturb, enlarged
  // The time in the middle starts on the page's left margin (--pad in app.css), right above the date:
  // half the digits' width in from it, less the blank space a numeral has on its left.
  const pad = Math.max(20, Math.min(64, page * .05)), size = .416, half = .443;   // digits: of R, and of their size
  // A phone keeps the same proportions, with the light as big as leaves that name its room.
  let R = phone ? Math.min(172, (w - pad - lift - 12 - name) / (1.09 + size * half)) : Math.max(120, Math.min(250, w * .27));
  if (low) R = Math.max(100, Math.min(R, (tall - 160) / 1.98));
  const digits = R * size;
  const X = pad + digits * half;
  const room = w - (X + R * 1.09 + lift) - 12;
  // Below the ticks there's always room for the buttons, which sit halfway down to the border.
  // A phone has no height to spare, so there the dial starts right under the bar.
  let h = Math.round(Math.max(R * 2.45 + 30, R * 1.98 + 112)), mid = h / 2;
  if (phone) {
    mid = Math.round(R * .99 + 24);
    h = Math.round(mid + R * .99 + 56);
  }
  const vars = {
    '--digits': digits,
    '--name': Math.round(room / (1 + grow) - (phone ? 25 : 46)),
    '--r': R,
    '--reach': Math.round(Math.min(w - X, R * 1.09 + lift + name)),   // to the names' far end
    '--x': X,
    '--mid': mid,
    '--h': h,
    '--under': Math.round((h - mid - R * .99) / 2),
  };
  return { R, X, mid, grow, most, dot, lift, vars };
};

{
  const html = document.documentElement;
  // The page's width doesn't leave out its scroll bar yet, so measure one.
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;width:100px;overflow-y:scroll';
  html.append(box);
  const w = Math.min(html.clientWidth, innerWidth - (100 - box.clientWidth));
  box.remove();
  const { vars } = globalThis.dialSize(Math.min(w, 1328), innerWidth, innerHeight);   // 1328: #app's widest
  for (const [k, v] of Object.entries(vars)) html.style.setProperty(k, `${v}px`);
  // The notice for browsers that can't reach the light is there from the start, not added above the dial later.
  if (!('serial' in navigator) && !new URLSearchParams(location.search).has('demo')) html.classList.add('no-serial');
  // Until the app is ready, what depends on your saved status and day stays out of sight (see .starting in app.css).
  html.classList.add('starting');
  try { if (localStorage.getItem('statuslight.dayOpen') === 'true') html.classList.add('day-open'); } catch { /* storage is off */ }
  addEventListener('load', () => html.classList.remove('starting'));   // in case the app never gets that far
}
