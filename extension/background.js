// Status light extension: background service worker.
// It can't reach the light (browsers don't offer Web Serial to extension service workers),
// so it keeps the toolbar icon in step with the saved status, runs the address-bar keyword,
// and watches for Claude outages. The popup and set.html do the actual writing.
import { STATUSES, mainColor, drawLight, resolveCommand, sanitizeChosen, fetchClaudeStatus } from './core.js';

const ALARM = 'claude-status';
const NOTE_ID = 'claude-outage';

async function getState() {
  const s = await chrome.storage.local.get(['chosen', 'watch', 'outage']);
  return {
    chosen: sanitizeChosen(s.chosen),
    watch: s.watch === true,
    outage: s.outage && typeof s.outage.description === 'string' ? s.outage : null,
  };
}

// ---- toolbar icon ---------------------------------------------------------
function iconData(colors) {
  // colors: one color, or two for a split icon (outage: red / blue)
  const out = {};
  for (const size of [16, 32]) {
    const c = new OffscreenCanvas(size, size);
    const g = c.getContext('2d');
    if (colors.length === 1) {
      drawLight(g, size, colors[0]);
    } else {
      drawLight(g, size, colors[0]);
      const right = new OffscreenCanvas(size, size);
      drawLight(right.getContext('2d'), size, colors[1]);
      g.drawImage(right, size / 2, 0, size / 2, size, size / 2, 0, size / 2, size);
    }
    out[size] = g.getImageData(0, 0, size, size);
  }
  return out;
}

async function refreshIcon() {
  const { chosen, watch, outage } = await getState();
  if (watch && outage) {
    await chrome.action.setIcon({ imageData: iconData(['#FF0000', '#0000FF']) });
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#d33' });
    await chrome.action.setTitle({ title: `Claude outage: ${outage.description}` });
    return;
  }
  if (!chosen) {
    await chrome.action.setIcon({ path: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png' } });
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: 'iamwork.ing' });
    return;
  }
  const preset = STATUSES.find(s => s.id === chosen.id);
  await chrome.action.setIcon({ imageData: iconData([mainColor(chosen.cmd)]) });
  await chrome.action.setBadgeText({ text: preset ? preset.badge : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#444' });
  await chrome.action.setTitle({ title: `${chosen.name} · iamwork.ing` });
}

// The popup animates the icon while it's open; put the steady icon back when it closes.
chrome.runtime.onConnect.addListener(port => {
  if (port.name === 'popup') port.onDisconnect.addListener(() => { refreshIcon(); });
});

// ---- Claude outage watch ----------------------------------------------------
async function setupWatch() {
  const { watch } = await getState();
  if (watch) {
    await chrome.alarms.create(ALARM, { periodInMinutes: 5 });
    await checkClaude();
  } else {
    await chrome.alarms.clear(ALARM);
    await chrome.storage.local.set({ outage: null });
    await chrome.notifications.clear(NOTE_ID);
  }
}

async function checkClaude() {
  let result;
  try {
    result = await fetchClaudeStatus();
  } catch {
    return;   // offline or unreachable: keep the last known state, try again at the next check
  }
  const { outage: before } = await getState();
  if (result.outage) {
    await chrome.storage.local.set({ outage: { description: result.description } });
    if (!before) {
      chrome.notifications.create(NOTE_ID, {
        type: 'basic',
        iconUrl: 'icons/icon-128.png',
        title: 'Claude outage',
        message: `${result.description}. The iamwork.ing icon will go back to normal when it's over.`,
        priority: 1,
      });
    }
  } else if (before) {
    await chrome.storage.local.set({ outage: null });
    await chrome.notifications.clear(NOTE_ID);
  }
}

chrome.alarms.onAlarm.addListener(a => { if (a.name === ALARM) checkClaude(); });

// ---- address-bar keyword: "status dnd" --------------------------------------
const escapeXml = s => s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const HELP = 'Type dnd, busy, available, meeting, away, off, a color name or a hex code';

chrome.omnibox.onInputStarted.addListener(() => {
  chrome.omnibox.setDefaultSuggestion({ description: HELP });
});

chrome.omnibox.onInputChanged.addListener((text, suggest) => {
  const r = resolveCommand(text);
  chrome.omnibox.setDefaultSuggestion({
    description: r ? `Set the light to <match>${escapeXml(r.name)}</match>` : HELP,
  });
  const t = text.trim().toLowerCase().replace(/^\/\s*/, '');
  suggest(STATUSES
    .filter(s => t && (s.id.startsWith(t) || s.name.toLowerCase().startsWith(t) || s.also.some(a => a.startsWith(t))))
    .filter(s => !r || s.id !== r.id)
    .slice(0, 5)
    .map(s => ({ content: s.id, description: `Set the light to <match>${escapeXml(s.name)}</match> <dim>(${escapeXml(s.hint)})</dim>` })));
});

chrome.omnibox.onInputEntered.addListener(async text => {
  const r = resolveCommand(text);
  if (!r) {
    chrome.notifications.create({
      type: 'basic', iconUrl: 'icons/icon-128.png', title: 'iamwork.ing',
      message: `Unknown status. ${HELP}.`,
    });
    return;
  }
  // The background can't reach the light, so a tiny window does it and closes itself.
  await chrome.windows.create({
    url: chrome.runtime.getURL('set.html') + '?s=' + encodeURIComponent(r.id === 'custom' ? r.cmd : r.id),
    type: 'popup', width: 300, height: 150, focused: true,
  });
});

// ---- startup ------------------------------------------------------------------
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if ('watch' in changes) setupWatch();
  if ('chosen' in changes || 'outage' in changes || 'watch' in changes) refreshIcon();
});
chrome.runtime.onInstalled.addListener(() => { setupWatch(); refreshIcon(); });
chrome.runtime.onStartup.addListener(() => { setupWatch(); refreshIcon(); });
