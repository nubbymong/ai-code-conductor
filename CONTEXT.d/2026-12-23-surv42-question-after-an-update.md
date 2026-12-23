## 2026-12-23 -- A question open during an update raises Needs you again (#871, fourth change)

- A session this app did not start (taken over after an update or a crash, or
  attached to on another machine) has its screen read for a question, for every
  assistant that reads its screen. It raises Needs you once, only the screen
  ends it, and a hook event that tells of the same question stands in its place.
  One door (`watchKeptScreen`, question-watch.ts), asked by the local take-over
  (launch-bindings.ts) and by the start of a tab on another machine that
  attached (remote-helper/signals.ts, which both attach places go through).
- A screen raises only where the assistant's prompt is not on it. A reply that
  quotes a question's words above a ready prompt is no question. Codex's reading
  says when its composer stands under such words (codex-screen.ts
  `codexQuestionReading`); what the app may type into is unchanged.
- Such a screen is read as a waiting question's is, never for as long as nobody
  is there: a reading that says neither counts, ten and it is left alone; a
  question it has shown is read again on a key or a hook event. Once a hook has
  told of a question, the screen raises none of its own.
- A mark only the screen told of ends on a reading of the screen. Where a
  question ends with no key and no hook event (a session with no hooks), the
  mark stays until the next key into the tab.
- The guide's known issue for this goes.
- ADR-009: this part changes no preload, IPC handler, tool server, launch
  argument, credential or updater code. The adversarial pass is held to the one
  round before stable; none was run here.
- Not proven here: the running app, a real attach on another machine, a real
  Linux machine or Mac, a turn at work during the update.
