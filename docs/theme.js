// Light or dark, as chosen in Preferences; otherwise the page follows the computer. A plain script
// in the page's head, so the right colors are there before anything is drawn.
{
  const bars = document.querySelectorAll('meta[name=theme-color]');   // the light one, then the dark one
  const own = [...bars].map(m => m.content);
  globalThis.applyTheme = () => {
    let theme;
    try { theme = JSON.parse(localStorage.getItem('statuslight.theme')); } catch { /* nothing usable saved */ }
    if (theme !== 'light' && theme !== 'dark') theme = '';
    document.documentElement.style.colorScheme = theme;
    bars.forEach((m, i) => { m.content = own[theme ? (theme === 'dark' ? 1 : 0) : i]; });
    return theme || 'auto';
  };
  globalThis.applyTheme();
}
// Coming back to a page with the Back button shouldn't find its pages pane still open.
addEventListener('pagehide', () => document.getElementById('siteNav')?.hidePopover?.());
