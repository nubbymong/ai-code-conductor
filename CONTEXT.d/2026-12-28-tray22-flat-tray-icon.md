## 2026-12-28 -- the tray icon on Windows is a flat tile with a plain dot (#913)

- `helper/assets/tray/grey.ico`, `green.ico`, `amber.ico` and `red.ico` are drawn anew: a tile with round corners (radius 54 on a grid of 256), the app's mark large on it with the brand's own blue, and one plain dot with a ring in the tile's colour. No rim, glow, arrow or symbol.
- `scripts/export-tray-icons.mjs` reads the mark from the app's own brand drawing (`resources/splash/index.html`), so the four lights need no kit folder; only the notice's key still does (`--only key --kit`). Each file holds 16, 20, 24, 32, 40, 48 and 64 pixels, each drawn from the vector at its own size.
- What each colour means and what the tooltip says are as before (`helper/src/tray.rs` `Shown::light`, `tooltip`). The key in the notice's title bar and the taskbar, window, desktop and installer icons are as before too: `tests/unit/main/brand-identity-guard.test.ts` holds the sum of each file.
- The picture of a computer in the setup pages uses the same files, so the helper's mark there is the new one.
- The frames were looked at in every state at 16, 20, 24 and 32 pixels, on dark and on light, before they went in.
- The icons are inside the helper's program, so a computer gets them with the next build of the helper.

Lines for the 2.2.0-rc.1 entry:

- What is new (improvement): On Windows, the tray icon is a flat tile with a larger mark and one plain dot for the state, easier to read at small sizes. (#913)
- app-knowledge, tips, `docs/USER_GUIDE.md`: none (they name the colours, which stay).
- README: none.
