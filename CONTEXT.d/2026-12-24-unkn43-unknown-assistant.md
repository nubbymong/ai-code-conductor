## 2026-12-24 -- UNKN43: saved work of an assistant this version does not have is left alone

A later version of the app may add an assistant. A tab, config or account it saves can then be read by this version.
Before this change the saved tab was asked a Claude Code resume question, one restored remote tab took Claude Code's
route, the window's save dropped fields it did not know, and the account registry failed as a whole file.

- One question in one place, read by both processes (`unknownAssistantOf` / `unavailableAssistantOf`,
  `src/shared/providers/ids.ts`). An entry that names no assistant is a Claude Code entry, as before. A Terminal only
  entry is a terminal whatever it names.
- Such a tab, card and config row carry their own saved name, the neutral mark and one sentence. Nothing starts: no
  program here, no ssh, no helper session, no resume question, and a start that is asked for is refused.
- Nothing reads such a tab as running: its header has a hollow dot and no GitHub settings, the restore cover draws
  no chip for it, the Machines page does not count the tab itself (a session its machine still keeps is listed from
  the machine's own list), and Ask Conductor passes it by and starts a tab of its own. Ask Conductor also types
  nothing into a tab whose start was refused: it starts it again with the question, and a second press keeps it.
- The saved tab is written back as it was read (name and colour can still change). A Terminal only tab is a terminal:
  what is changed in it is saved over the entry as read, and what this version does not know is kept. Configs are not
  reshaped. The account registry and the two account records set such entries aside as read and write them back.
- The card this version leaves for a remote tab of it (closed, declined at the resume prompt, or not ended) records
  the assistant. It is offered under its own config only, while that config names the same one, and its kept session
  is listed on the Machines page with End only. The other way round, a config of an assistant this version does not
  have takes only cards of its own config id, never another's by the same place.
- The provider-name ceilings go down (two sidebar files hold no check now).

Changelog line: A tab, config or account saved by a newer version of the app, for an assistant this version does not
have, is now named and left alone: it is never started or treated as Claude Code, and it is saved back unchanged.

The Feature Guide says nothing about opening saved work with an older version, so it is unchanged.

Not in this change: any new assistant, option or card design. The session helper's record on this computer of a
session a newer version kept running is still removed when this version cannot read it. The Ask Conductor choice
still reads anything but Codex as Claude Code (the saved value is kept).
