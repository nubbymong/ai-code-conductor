## 2026-12-23 -- beta.43: a click in the config editor spec was never acknowledged

- CI run 51307523196, job 158497922073 (Snap e2e, windows-2025), at 2911e81f1:
  `tests/e2e/config-editor.spec.ts` test 1 timed out on the sidebar's Saved tab.
  The element was visible, enabled and stable, the call log stopped at
  "performing click action" and nothing came for 30 s: the input the system never
  acknowledges (`2026-12-13-b37-start-stall-evidence.md`). The spec opens no
  terminal.
- `openNewConfigEditor` (`tests/e2e/helpers/config-editor.ts`) makes its clicks
  through `clickOrRead`, as the relaunch specs do: a click that gets no answer is
  read once and made through the DOM, its effect asserted either way. Tests only;
  the cause stays open and no app code changes.
