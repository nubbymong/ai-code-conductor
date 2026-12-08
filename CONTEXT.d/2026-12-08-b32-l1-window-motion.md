## 2026-12-08 -- beta.32 lane L1: no endless motion, and the window's two motion states (#555)

Plan v3.3, section 3.1 (D12 to D15, D58). Base c13fb10ef, the beta.32 integration branch with
L0 merged. With eight busy tabs on beta.30 the window drew a frame on nearly every screen
refresh (GPU process 61 to 73 % of a core, renderer 50 to 56 %); every sidebar and status
loop ran for ever. This lane makes the shell's motion still or finite, and stills the rest
while the window is hidden or has no focus.

### What changed

- Working is a still state (D12): the play chip holds at full strength and only eases in and
  out with its FadeSlot; the context bar's sweep is gone (`styles.css`, `sidebar/Badges.tsx`,
  `sidebar/SessionRow.tsx`).
- Needs-you pulses three times from its rest tint and ends on it (D13,
  `utils/injectAttentionStyles.ts`); the nav dot pulses three times.
- The update pill and "a page is waiting" pulse three times; the browser button's loading dot
  three times when loading starts; the pending meter sweeps six times, about 10 s, and rests
  on the faint glow reduced motion shows. The Live dot and the page-ready dot hold still
  (D14; `WebviewButton.tsx`, `LogsPane.tsx`).
- `src/renderer/lib/windowMotion.ts` (new) puts `data-window-motion` on `<html>` from the
  window's own events, no IPC: `hidden` while the page is hidden or minimised, `unfocused`
  while shown without focus. App.tsx starts it with one import line. `styles.css` pauses every
  animation under `hidden`, and sets `animation: none` under `unfocused` on the allow-listed
  loops and the three signals that ask for the user, which pulse again when focus returns
  (D15, D58). Progress signals and one-shots are not touched.
- The usage index spinner's inline animation became the class `.indexing-spin`
  (`tokenomics/IndexingState.tsx`), so the window rules reach it.
- Two unit tests: `motion-census.test.ts` (every loop and repeated signal is in a list, no
  animation set from code, the renderer's signals) and `window-motion.test.ts` (the two rules,
  the page's mark). Both red on the base, 18 tests, and green here. The two tests that pinned
  the old loops now pin the still chip and the three pulses.
- `tests/e2e/window-motion.spec.ts` (new): eight restored tabs on a CLI stand-in, part 1
  focused and part 2 shown without focus, each placing the window on the primary display and
  setting its own state first. Its mutants run in the same run (the chip's loop put back; v1's
  single pause).

### Decisions taken inside the lane

- The census lists live beside the rule in `windowMotion.ts`, so the two tests and the e2e
  read one source.
- The `hidden` rule uses `:not(#window-motion-none)` (an id no element has) to outrank any
  class rule whose `animation` shorthand would set the state back to running. No
  `!important`.
- A window that loses focus while a frame of the page (the canvas, the browser pane) holds
  it sends the page no event; the state is read every second only while a frame holds focus.
- Reduced-motion rules were missing for the nav dot and Tailwind's ping on the browser
  button; the new classes have them.

### Left to other lanes

- The snap-e2e step that runs the new spec is the integration lane's to add (`ci.yml`, D8);
  so facts F2 and F3 are not measured on this lane's branch.
- Security: no IPC channel, preload, main-process, PTY, credential or `webPreferences` change.
  ADR-009 does not apply; nothing for #320.
