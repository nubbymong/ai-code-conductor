## 2026-12-17 -- The user-facing surface sweep before beta.39 is cut

The sweep AGENTS.md asks for before a release, over everything the beta.39 lanes changed since
beta.38. An independent read of the surfaces came first; each of its texts was checked against
the code at the merged tree before it went in.

### What changed

- Changelog: the beta.39 entry was written lane by lane and said some things three times. It is
  one text now, with the password, freeze and channel rule lanes folded in.
- Feature Guide (what Ask Conductor knows): no tab takes the old SSH route any more, so the parts
  that explained it are gone: its attention hook, what its setup wrote on a host, the partner that
  had to recognise a prompt, the saved password typed at one, hosts with no tmux copy. What is
  left says what the session helper does.
- The project hooks text: a Claude Code tab on a machine gets the same merge as a session here,
  from the files on that machine, Windows machines included, whatever the HTTP Hooks Gateway
  switch says (`claudeRemoteSettings`; the switch only decides whether the app takes the events).
  The sentence about a session on this computer with the switch off is pinned whole.
- Tips, Feature Guide cards, What's New one-liners, README and the user guide: the same route
  change, a card for the Orchestration preview, and four lines for an upgrader.

### Known issues added, each with a workaround

The Logs timeline in the first minute; one container name in two podman stores; a secret the
keychain refuses with no tab open; Vision reading On when its browser could not start; a drive that
stops answering, which can still hold the app; a hand edit of the settings file while the app runs.
The entry for a Windows computer whose own ssh is older than 8.4 was there already.

### Where the read was wrong, or a text had gone stale beside it

- "While the HTTP Hooks Gateway switch is off, no session raises the attention mark" is true of
  Claude Code and Codex only: a Terminal only tab raises it from its own text. The guide says so.
- The account line of a remote tab is read at each start of the tab, so a /login there shows after
  Restart, not within seconds. The guide still said seconds.
- A command button aimed at the partner on another machine does not wait for a shell prompt. A
  press that opens the partner types nothing (Not typed: partner connecting); the next one types.
- A container its machine keeps is offered in the Name row of the config editor, with On machine
  beside it, and Engine, Mode, Shell and Needs sudo follow the machine's entry. No sentence was
  wrong about it; the guide had none, and has one now.

### A fix on the way

`exec <<<text` and `exec 3<<<text` before the assistant are refused like `exec <<< text` (dash stops
on the here-string and the shell ends with no state). ADR-009 note for the pre-stable round: this is
the reader that decides whether a command may run as a step before the assistant; the change only
refuses more, and nothing refused before is taken now.

### Pictures

- `step-vision.jpg` is a crop of the Snap check's own shot of the Agent tools page (CI run
  49972828823, the newest run of this branch that holds the artifact), to the rows with no version and
  no assistant's logo in them. Its macOS copy showed the old page and is removed, so a Mac shows
  the same picture.
- The Dynamic Workflows card showed a Settings section this release removes; the shell shot stands in.
- Owed, for beta.40, because no CI artifact holds a clean current shot: the GitHub panel, Logs,
  partner, Snap, sketchpad, Insights and Tokenomics pictures. Six of their macOS copies (all but
  Tokenomics) are older still and show the app's former name.
- The README's sidebar shot stays off the page: the newest pictures of the sidebar carry an
  assistant's mark on every row.
