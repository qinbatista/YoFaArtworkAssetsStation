/* Presentation only: no resource requests, saved preferences, or application state. */
(() => {
  'use strict';
  const root = document.documentElement;
  root.dataset.yofaTheme = 'aurora';
  root.dataset.yofaPage = location.pathname;

  let stylesheet = document.getElementById('yofa-glass-theme');
  if (!stylesheet) {
    stylesheet = document.createElement('link');
    stylesheet.id = 'yofa-glass-theme';
    stylesheet.rel = 'stylesheet';
    document.head.appendChild(stylesheet);
  }
  const themeUrl = '/shared/glass.css?v=transparent-bar-20261124';
  if (stylesheet.getAttribute('href') !== themeUrl) stylesheet.href = themeUrl;

  // Embedded planning shares its parent's atmosphere and must stay transparent.
  const embedded = new URLSearchParams(location.search).get('embedded') === '1' && /^\/planning(?:\/|$)/.test(location.pathname);
  if (embedded) return;
  const existing = document.getElementById('yofa-aurora');
  if (existing) {
    if (existing.parentElement !== root) root.appendChild(existing);
    return;
  }
  const atmosphere = document.createElement('div');
  atmosphere.id = 'yofa-aurora';
  atmosphere.className = 'yofa-aurora';
  atmosphere.setAttribute('aria-hidden', 'true');
  atmosphere.setAttribute('inert', '');
  for (const tone of ['blue', 'rose', 'mint']) {
    const field = document.createElement('span');
    field.className = 'yofa-aurora-field yofa-aurora-' + tone;
    atmosphere.appendChild(field);
  }
  // Keep fixed positioning independent of every page body and its clipping/transform.
  root.appendChild(atmosphere);
  const updateVisibility = () => { atmosphere.dataset.paused = String(document.hidden); };
  updateVisibility();
  document.addEventListener('visibilitychange', updateVisibility);
})();
