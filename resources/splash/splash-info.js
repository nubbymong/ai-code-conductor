// Build identity on the boot splash (#384).
//
// The main process passes the one-line build identity
// ("v2.1.0-beta.17 · beta · build 3a1b2e2 · 2026-08-22", formatted by
// src/shared/build-identity.ts and handed over via splashBuildQuery) as the
// `build` query parameter of the file:// URL it loads. This classic script
// reads it back and prints it. It is deliberately separate from splash.js:
// that one is a module that imports three.js, and if WebGL or the import
// fails the build line must still show — identifying the build is the point.
//
// textContent only — the value is never interpreted as markup. No network,
// no inline script (the page's own CSP forbids both).

// The line's light runs on the clock (WAIT42 PR 6, design 8.2): it starts at minus (Date.now() mod 1600) ms, 1600 being its cycle in the page
// (index.html, .wt-light). The Restoring cover's light starts the same way, so the two are at the same place of their travel when the mark
// docks, with no message between the pages. Here, in the classic script, so that it runs at parse time, before the first frame, and does not
// wait for three.js (nor fail with it).
(function () {
  var light = document.querySelector('.wt-light');
  if (light) light.style.animationDelay = '-' + (Date.now() % 1600) + 'ms';
})();

(function () {
  var el = document.getElementById('buildinfo');
  if (!el) return;
  var line = '';
  try {
    line = new URLSearchParams(location.search).get('build') || '';
  } catch (e) {
    line = '';
  }
  el.textContent = line;
  if (line) el.removeAttribute('hidden');
  else el.setAttribute('hidden', '');
})();
