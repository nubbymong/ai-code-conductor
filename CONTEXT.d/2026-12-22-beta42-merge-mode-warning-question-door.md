## 2026-12-22 -- Four beta.42 lanes merged: the mode, the warning net, the question, the one door

Merged in this order, each with its own merge commit: the mode of a running
Codex tab (CTRL42 PR 2), the warning net and the wrapped footer (CODW42 PR 2),
a question holds Needs you (ASK42 PR 1), and one door types into Codex (CTRL42
PR 4). Each was reviewed alone, so the places they meet were checked on the
merged tree.

- One fault found where two met: from Codex 0.179.0 the Folder access question
  was a question to the Needs you mark and no prompt at all to the rule that
  types into Codex. Nothing was typed either way. Both now read it as a
  question, so a pick or a button gives the usual reason.
- Held by a test now: a key into a tab reaches the question read, and what the
  app types through the door is no key of the user's; the door and the question
  reader on a narrow pane's wrapped footer; a message soon after a turn's end is
  sent within its wait past one lone spinner frame.
- With the merge: a screen that gives no reading while a question waits is read
  ten times at most until the next key or event, as one that says neither is.
- Still owed at the cut: the helper's version, which the protocol page calls
  0.5.0.
- README, tips and the guided tour need nothing: the lanes' own words stand.
