## 2026-12-15 -- beta.38: the user-facing surface sweep before the cut

The AGENTS.md "User-facing surface sweep" before 2.1.3-beta.38, walked for
every lane merged since 2.1.3-beta.37 on the beta.38 aggregate (tip
`b1209e4bc` at the start). Each lane wrote its own surfaces; this pass
checked them against what ships and filled the gaps.

### Per lane

- Remote cutover (every remote tab through the session helper): changelog,
  guide, known issues and README were the lane's. Fixed: the README's SSH
  Persistent text said tmux keeps the session; the session helper on the
  machine keeps it now, and tmux only on the usual SSH path, for the
  shapes the helper cannot run yet. Fixed: four update screen lines for
  someone coming from 2.1.2 still said "On Windows, off by default" and
  "the remote sessions preview"; their words now say what ships, titles
  and versions unchanged. Fixed: the remote sign-in tip named the retired
  setting; it says the Machines page.
- Upgrade migration (the update's Machines page): changelog, guide and
  known issues were the lane's. Added: the Machines card says Needs
  helper, with Install, and the update's Machines page, once.
- Sessions that outlive the app (crash recovery phase 3, PRs 1 to 3) and
  the helper default: changelog, guide and the tray tip were the lane's.
  Fixed: the session helper tip, the Machines card and the Settings card
  said Claude Code and Codex sessions through the session helper is a
  preview, off by default; it is on by default from beta.38. Added: the
  restore notice tip says the notice also comes after a crash on Windows.
  The changelog's crash line no longer says "Codex tab".
- Agent tools PR 1 and PR 2 (the page, the spanner, the MCP server row's
  events, Start and Stop browser, the Host screenshots switch): changelog,
  guide, Services tip and the tour's rail step were the lane's. Added: the
  Vision tip, the Agent tools card and the README say the Host screenshots
  switch is in the Vision row.
- One menu PRs 1 to 3: changelog, user guide and the greyed-item known
  issue were the lane's. Added: a guide paragraph on a menu's keys, a tip
  (One Menu, One Set of Keys), a Tips & Shortcuts card line and a README
  sentence.
- Start session accounts: changelog and the multi-account card were the
  lane's. Added: the Switch account tip says the Start session dialog
  lists the accounts the same way.
- Model and Effort controls PR 1: changelog and its two known issues were
  the lane's. Added: a tip (Model and Effort, on Every Session), a Session
  Configuration card line and a README sentence.
- Codex parity PR 1 and PR 2 (models, credits, the header refresh, Pick a
  conversation in the Restart warning): changelog, guide and the remote
  credits known issue were the lane's. Added: a Codex-only tip (Codex
  Credits and the Header Refresh), the guide's foot strip sentence, the
  changelog's foot strip and Accounts clause, a Codex card line and a
  README sentence.
- Button dialog PRs 1 to 3 (Selected configs, named secrets on this
  computer): changelog, guide and the tips were the lane's. Added: a
  README sentence. PR 4 (secrets on machines) is beta.39's.
- Linux close-on-exec: its changelog line only; nothing to discover.
- Dependency audit: its CVE line was the lane's. Nothing else.
- S2.9 (one register call): nothing on screen but one edge, Stop on a
  Codex Sandbox setup toast blanking a Browser pane on that tab. Added:
  its known issue with the workaround.
- SMF38 (held-tab paste proven, the tray's hang rule): the lane retired
  its known issue; nothing more.
- S2.7.3, S2.7.4, S2.8, S2.10, the Codex -c routes, the escape stall
  readings, the d12 pictures, public hygiene PR 1 and the stall evidence:
  tests, CI or refactors with nothing a user sees; no line anywhere.

### The changelog entry

The highlights now name every user-facing lane. The warnings end with
beta.37's carried in one line. No em dash, no duplicate, nothing beta.39
holds (button dialog PR 4, public hygiene PR 2, the orchestration preview
that replaces Cloud agents). CHANGELOG.md regenerated and in sync.

### Pictures

shot-sidebar.png is off the README (the file stays): its rail shows the
Conductor MCP button with its dot, which beta.38 replaced. The CI
candidates of run 49425892383 show the current sidebar but carry the
Claude mark, and one an example account email, so none was put in; the
README's comment keeps the shot owed. shot-command-dialog.png stays: the
same run's command-dialog-far-1600.png matches it but for the machine's
name. No picture of the Agent tools page is shown anywhere: no card uses
step-vision.jpg (the Agent tools cards show v2-shell-hero.jpg), the README
has no shot of that page, and no CI artifact of the run holds one, so the
files are left for the next shots run.

### Not changed

The guided tour's steps (its rail step already names Agent tools). The
update screen got its beta.38 lines only after the sweep's review (see
"Review fixes" below).

### Review fixes

The sweep's review found six things; each is fixed on the aggregate.

- Changelog warning: the migration that turns on Claude Code and Codex
  sessions through the session helper also turns on an off a user chose
  in an earlier build, once. A beta.38 warning says so, and how to turn it
  off again (it then stays off). The Command-button highlight now names
  both buttons, as its change line does.
- Update screen: five lines tagged 2.1.3-beta.38, upgrade only, none needing
  Claude Code: Agent tools and One menu (Across the app), Codex credits
  (Accounts & usage), Sessions through the helper and Model and Effort menus
  (Sessions). The frozen tag table and the order pins take them. The other
  beta.38 headlines stay in the release notes, the guide and the tips.
- README: the Command buttons paragraph lists all three words a button's
  right-click menu says (All configs, This config only, Selected configs),
  and the remote machines line is "A preview", not "A third preview", since
  sessions through the session helper are on by default and no longer one.
- Feature Guide: the Sandbox setup Stop known issue starts with Stop and
  covers a Codex session on Windows here or on a Windows machine you added,
  as Stop closes the tab's Browser pane page whatever system the app runs on.
