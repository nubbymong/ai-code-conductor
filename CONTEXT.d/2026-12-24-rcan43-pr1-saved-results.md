## 2026-12-24 -- an agent works with its saved results on another Linux machine without Claude Code asking (#862)

Proven first, with the real Claude Code on a CI runner, against a loopback model stand-in (no sign-in, no key):
at 2.1.357, in an added account's folder as the app made it (`~/.aicc/accounts/<id>`, `projects` a link into
`~/.claude/projects`), a `sed -i` on a saved tool result is refused by the CLI's safety check and the user is
asked, in auto mode. In this computer's layout, whose path holds `.claude`, the classifier decides. 2.1.278,
the floor, does not ask in either. Pages: https://code.claude.com/docs/en/permission-modes#protected-paths
and https://code.claude.com/docs/en/permissions#symlinks.

Mended on Linux without moving anything: the `account` script makes `<folder>/.claude`, a link to the folder
itself, and Claude Code is given that name as `CLAUDE_CONFIG_DIR`. The package declares the name
(`RemoteAccounts.configLink`); one rule in core uses it, and Codex declares none. The same run shows the CLI
reads the same sign-in under both names. Every read the app makes, and Sign out, keep the folder's own path.
A folder that will not take the name (something else stands there, or no link can be made) stops no start:
the CLI is given the folder's own name, as before, and the app's log says so once.
Allowing the folder, as the CLI's question offers, does not spare a later session (measured in the same run), so
the known issue for a Mac and a Windows machine now says only to answer Yes.

Left for later: a Mac (ADR-030 P13) and a Windows machine are as before, and the known issue says so. A
result an earlier session saved, named by the old path, can still ask. The find, grep and backup tools a
user runs with links followed will meet one link that leads back to its own folder.
