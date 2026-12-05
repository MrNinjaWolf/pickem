// Appearance (Settings > Appearance): dark (the default), light, or "auto" to follow the phone. Loaded as a plain
// script at the end of <head>, before the page draws, so the app never flashes the wrong colors as it opens. The
// choice is kept on this phone only (localStorage 'nflpickem.theme', JSON like the app's other settings).
// app.js calls window.applyTheme() after a change and listens for the 'themechange' event to swap team logos.
(() => {
  const root = document.documentElement, phoneDark = matchMedia('(prefers-color-scheme: dark)');
  const chosen = () => {
    let v = null;
    try { v = JSON.parse(localStorage.getItem('nflpickem.theme')); } catch (e) {}
    return v === 'light' || v === 'auto' ? v : 'dark';
  };
  const meta = (name, content) => { const m = document.querySelector(`meta[name="${name}"]`); if (m) m.content = content; };
  const apply = () => {
    const v = chosen(), t = v === 'auto' ? (phoneDark.matches ? 'dark' : 'light') : v;
    if (root.dataset.theme === t) return;
    const first = !root.dataset.theme;
    root.dataset.theme = t;
    meta('theme-color', t === 'light' ? '#f3f4f7' : '#060d1a');
    meta('color-scheme', t);
    meta('apple-mobile-web-app-status-bar-style', t === 'light' ? 'default' : 'black-translucent');   // read when the app opens
    if (!first) dispatchEvent(new Event('themechange'));
  };
  apply();
  phoneDark.addEventListener('change', apply);
  addEventListener('storage', e => { if (e.key === 'nflpickem.theme') apply(); });   // changed in another tab
  window.applyTheme = apply;
})();
