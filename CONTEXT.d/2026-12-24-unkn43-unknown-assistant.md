## 2026-12-24 -- UNKN43: saved work of an assistant this version does not have is left alone

A later version of the app may add an assistant. A tab, config or account it saves can then be read by this version.
Before this change the saved tab was asked a Claude Code resume question, one restored remote tab took Claude Code's
route, the window's save dropped fields it did not know, and the account registry failed as a whole file.

- One question in one place, read by both processes (`unknownAssistantOf` / `unavailableAssistantOf`,
  `src/shared/providers/ids.ts`). An entry that names no assistant is a Claude Code entry, as before. A Terminal only
  entry is a terminal whatever it names.
- Such a tab, card and config row carry their own saved name, the neutral mark and one sentence. Nothing starts: no
  program here, no ssh, no helper session, no resume question, and a start that is asked for is refused.
- The saved tab is written back as it was read (name and colour can still change). Configs are not reshaped. The
  account registry and the two account records set such entries aside as read and write them back.
- The card a closed remote tab of it leaves is offered under its own config only, and its kept session is listed on
  the Machines page with End only.
- The provider-name ceilings go down (two sidebar files hold no check now).

Changelog line: A tab, config or account saved by a newer version of the app, for an assistant this version does not
have, is now named and left alone: it is never started or treated as Claude Code, and it is saved back unchanged.

The Feature Guide says nothing about opening saved work with an older version, so it is unchanged.

Not in this change: any new assistant, option or card design. The session helper's record on this computer of a
session a newer version kept running is still removed when this version cannot read it. The Ask Conductor choice
still reads anything but Codex as Claude Code (the saved value is kept).
