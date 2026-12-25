## 2026-12-23 -- A question open during an update raises Needs you again (#871, fourth change)

- A session this app did not start (taken over after an update or a crash, or
  attached to on another machine) has its screen read for a question, for every
  assistant that reads its screen. It raises Needs you once, only the screen
  ends it, and a hook event that tells of the same question takes its place at
  once, but for Claude Code's notice, which names no call. One door
  (`watchKeptScreen`, question-watch.ts), asked by the local
  take-over (launch-bindings.ts) and by the start of a tab on another machine
  that attached (remote-helper/signals.ts, which both attach places go through).
- A screen raises only where the assistant's prompt is not on it. A reply that
  quotes a question's words above a ready prompt is no question. Codex's reading
  says when its composer is still under such words, also while its tool servers
  start (codex-screen.ts `codexQuestionReading`); Claude Code's says when a
  prompt box is drawn, whatever the screen reads as but for a view of the
  history, so a question drawn under an earlier frame's box raises nothing.
  Codex's start-up row says its composer is on screen also with no such words,
  so an answered folder question's mark ends at it. What the app may type into
  is unchanged.
  Left: a slash-command list or the shortcuts list standing in Codex's footer's
  place under such words still raises.
  Left: a kept session answered at Codex's sandbox menu keeps its mark through a
  long set-up, until the next key.
- Such a screen is read as a waiting question's is, never for as long as nobody
  is there: a reading that says neither counts, ten and it is left alone; a
  question it has shown is read again on a key or a hook event. Once a hook has
  told of a question, the screen raises none of its own.
- A mark only the screen told of ends on a reading of the screen. In a session
  with no hooks, a question that ends by itself keeps its mark until the next key
  into the tab.
- A question a hook told of holds Needs you until it is answered: a reply that
  quotes such words above a ready prompt does not end it by the screen (a
  question may be drawn under an earlier frame's box); the call's end or the
  turn's end follows.
- The guide's known issue for this goes.
- ADR-009: this part changes no preload, IPC handler, tool server, launch
  argument, credential or updater code. The adversarial pass is held to the one
  round before stable; none was run here.
- Not proven here: the running app, a real attach on another machine, a real
  Linux machine or Mac, a turn at work during the update.
