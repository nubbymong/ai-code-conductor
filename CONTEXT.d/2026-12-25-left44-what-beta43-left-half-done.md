## 2026-12-25 -- beta.44 lane LEFT44 PR 1: what the check of beta.43 found half done

One commit group for each point.

- The app log marks a canvas opened, closed, a review sent and a version
  approved or rejected, with the kind and no text of a note.
- A terminal whose width is out of step for five seconds is sent the window's
  size once more by the one sender of a size; the tab says so only if that does
  not do it.
- A dev run launched without vision holds vision off; a packaged app never
  reads that variable.
- The program a shell names is checked the same way everywhere before it is run.
- A test runs the real first-start worker thread.
- A Mac says beforehand what macOS may ask before a paste (macOS 26 and later), until a
  picture has shown in a session on it (one shown on an older macOS does not
  count), and a picture that does not show there says in its hover where the
  setting is.
  Only what was read is said.
- Each skill follows its own switch, for both assistants, here and on another
  machine. A Codex session on a machine is given the skills in that machine's own
  skills folder, in folders the app marks, never through a link and never into a
  folder without the mark.

Choices worth knowing:

- The Agent Canvas has no switch of its own, so "Canvas on" means Agent tools on.
- Codex lists skills only from its own folder, so the machine copies go there.
  A Codex start there with a switch off removes them. Remove, and a Check while
  Codex is off in the app, run the same script with no names, which takes away
  the app's marked folders and nothing else; a failure is logged and holds
  nothing up. The remote parity list keeps one difference (D45): the copies on
  a machine follow a switch at the next start of a Codex tab there, not at once;
  a Check takes them away when Codex itself is off.
- A machine that refuses the skills is logged, and the session starts.
- In a container the skills go with the helper's folder: when the last session
  there ends, at a Check and at the machine's Remove, for a container that runs.
- The legacy Codex ledger has seven new rows and was rebound.

Left for a later pull request: the message on Linux without a key store, a quoted
limit notice in screen reader mode, and measuring 25 tabs.

### Lines for the beta.44 entry

What is new:

- The app asks for your Claude usage under its own name, AI Dev Conductor.
- A terminal whose width gets out of step is put right by the app. If that does
  not do it, the tab says so, and Restart puts it right.
- Each skill now follows its switch: the canvas skills with Agent tools, the
  browser skill with Vision too. A Codex session on another machine gets them.
- A Mac on macOS 26 or later now says beforehand what macOS may ask before a
  paste, and where the setting is.
- Removing a machine takes the app's skills off it.

App knowledge, user guide and privacy page: changed in this lane.
Tips and README: no line of them is made untrue, so neither changed.
