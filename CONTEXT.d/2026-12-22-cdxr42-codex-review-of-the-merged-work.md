## 2026-12-22 -- What Codex's own review found in the merged beta.42 work (CDXR42 PR 2)

- A remote tab's saved conversation now names its machine (`resumeDid` beside
  `resumeUuid`): main's save writes it, the restored tab's spawn carries it
  (`resume.did`), and the helper's existing check (learned on another machine:
  not put on this one's launch line) now holds after the app starts again. It
  was true: before, the id reached a different machine's launch line. A record
  saved before names none: a tab saved as kept on a machine is checked against
  that machine, any other is carried on as before. A machine removed and added
  again has a new id, so a saved conversation of the old one is not carried on
  by itself (the running app already behaved so).
- A frame a holder repeats after a reconnect being filed over a newer one: closed
  by PARI42 PR 8 (a dated frame keeps the time it was made, and an older one
  replaces nothing: codex-remote-usage-store.test.ts, helper-limits-tab.test.ts).
- A tab closed, or started twice, while the account's report is being opened: not
  true in the app. The only caller (`helper-status.ts`) makes each tab's calls in
  order, so an open is over before the end or the next open is asked. Probed with
  Codex's own source and a slow account service; an existing test holds the order.
  Nothing changed.
- The two window keys and the paste's may-be-sent word are each spelled in one
  module (`usage/reset-agreement.ts`, `shared/picture-words.ts`).
- ADR-009: the spawn IPC schema takes one new optional field, `resume.did`,
  checked against the device-id shape and used only to leave a conversation out
  of a launch. No adversarial pass in this lane; it is held to the one round
  before stable.
- Left for later PRs of the plan: a copy made on another machine reaching this
  computer's clipboard (with its ADR and adversarial pass); Needs you for
  request_user_input (#855) and background tasks on screen for Codex (#857).
