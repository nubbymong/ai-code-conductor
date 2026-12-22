## 2026-12-22 -- What Codex's own review found in the merged beta.42 work (CDXR42 PR 2)

- A remote tab's saved conversation reaching another machine's launch line after
  the app starts again: Codex named it, and a direct call of the helper with
  another host showed it. The app never makes that call. A tab's destination is
  written when the tab is made and when it is restored from its own save, and
  editing a config changes no open or saved tab, so a restored tab starts on the
  machine its conversation is on. Nothing changed. A check of the machine saved
  beside the conversation was written and taken back: all it could do was take
  the conversation away from someone who removed a machine and added it again.
  Two tests keep it so: `renderer/restored-machine-tab-start.test.tsx` and, in
  `remote-helper/conversation-from-status.test.ts`, the machine removed and
  added again.
- A frame a holder repeats after a reconnect being filed over a newer one: closed
  by PARI42 PR 8 (a dated frame keeps the time it was made, and an older one
  replaces nothing: codex-remote-usage-store.test.ts, helper-limits-tab.test.ts).
- A tab closed, or started twice, while the account's report is being opened: the
  point on the order of the session calls was not true in the app. The only
  caller (`helper-status.ts`) makes each tab's calls in order, so an open is over
  before the end or the next open is asked. Probed with Codex's own source and a
  slow account service; an existing test holds the order. Nothing changed.
- The two spellings are done: the two window keys and the paste's may-be-sent
  word are each spelled in one module (`usage/reset-agreement.ts`,
  `shared/picture-words.ts`).
- ADR-009: no IPC channel or field, launch line or credential path changes. No
  adversarial pass in this lane; it is held to the one round before stable.
- Left for later PRs of the plan: a copy made on another machine reaching this
  computer's clipboard (with its ADR and adversarial pass); Needs you for
  request_user_input (#855) and background tasks on screen for Codex (#857).
