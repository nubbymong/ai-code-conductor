## 2026-12-22 -- Your own Codex settings reach the accounts on a machine you added (#846, fourth part)

- The Codex package's remote accounts carry its settings part, the same object as
  on this computer (ADR-068). A start on an added account there reads two files
  by the `reads` script, that machine's own `~/.codex/config.toml` and the
  account's, and composes them with the one function this computer uses
  (`mergeAccountSettings`), with the account's switches.
- The `account` script takes one more value, `settings held` (`any`, `-`, or the
  SHA-256 of the bytes read), and writes or removes the file only while that
  still holds, never through a link; otherwise it says `settings changed` and
  the tab starts. Both script tables; the script travels with each start, so no
  machine holds an older one, and an older installed helper changes nothing.
- A file there that was not taken (too large, or it cannot be opened) is never
  read as none: both tables skip it as `mode` or `size`, and the account's
  details say what could not be brought. A line is kept for each place that
  left one, this computer and each machine, and names it; only a start in that
  place takes it away, or the machine going from the list. A read that ends short, or a size that cannot be told, is
  `skip mode` too.
- A refusal on a machine is logged once for that machine and account, as here;
  the line for a host file not read says the file and why, and nothing more.
- ADR-068 says what is promised about a write that lands between the compare and
  the move (it is lost), and the two remote documents point to it.
- Claude Code's copy is written as before (`any`).
- Every Codex gap of the settings item is closed; the parity list's N6 is same.
- A Codex start on an added account there now makes the one `reads` exec a
  Claude Code start makes; if that exec fails, the start says why.
- Lines: the product code is +293/-131 (without the changelog and the guide) and
  the tests +753/-59, against about 50/10 planned. Not in the estimate: the merge
  moved out of the local copy so both places use one function, the account lines
  kept and named for each place, the reason a read was skipped, and the switch
  going to a machine.
- ADR-009 note. Touches a start on another machine: two files of that machine
  (which can hold tool tokens) are read into this computer's memory, composed,
  and the result sent back to the same machine as the script's input; the
  account script's compare before it writes, on both tables; the Windows and sh
  read of a file that cannot be opened. What to try: the account's file changed,
  removed or made a link between the read and the move; a `settings held` value
  outside its pattern; a machine whose hash tool prints otherwise (it must
  refuse, never write); a file that cannot be read taken for none; a value of
  either file in a log line or on the account's details; a key that changes who
  signs in reaching an account there; a start that fails where it started
  before. No adversarial pass in a beta.
- Left for the last part of the lane: the words of the release (USER_GUIDE, a
  tip, known issues for tools and the user's AGENTS.md), and ADR-049's line.
