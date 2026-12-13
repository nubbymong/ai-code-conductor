## 2026-12-13 -- beta.37: the user-facing surface sweep before the cut

The AGENTS.md "User-facing surface sweep" before 2.1.3-beta.37, walked for every lane merged since
2.1.3-beta.36 on the beta.37 integration branch (tip 901d00d6f at the start). Each lane wrote its
own surfaces; this pass checked them against what ships and filled the gaps.

### Per lane

- Live terminal font: its changelog line was the lane's. A font change simply reaches the open
  terminals, so no tip, card, tour step or README line.
- Command bar Compact view: changelog and tip were the lane's. Added: the update screen line A
  compact command bar; the README's command buttons bullet names Compact view.
- A config's last account: changelog and guide were the lane's; it is automatic, so no tip. The
  highlights name it.
- The two provider-part refactors: no behaviour change, no surface.
- Account usage (No reading since reset, Refresh, the usage filing fix, the repair, a throwaway
  account's expiry): changelog, guide and tip were the lane's. Added: the Accounts card line and
  the update screen line No reading since reset. Fixed: the README still said there is no Refresh
  and that a window past its reset reads 0% used; the throwaway tip now says the account becomes
  inactive on its day and stays active once made active again.
- Menus staying open while scrolling inside them: a behaviour fix with nothing to discover; its
  changelog line was the lane's. Nothing else.
- Sign-in guard (a sign-in link in a private window; a Claude sign-in as another account caught):
  changelog and the guide's known issues were the lane's. Added: a tip, Signing In Through a
  Private Window; the update screen line; the README's Account isolation row.
- Session header order, the Local group, sliders that commit on release: changelog and guide were
  the lane's; each is in view where it is used, so no tip.
- Cloud agents retired from the rail: changelog, the deleted tip and card, the tour's rail text and
  the README bullet were the lane's. Nothing added.
- The Codex sign-in identity check: changelog and the guide's known issues were the lane's. Fixed:
  the guide, the resources folder tip (all three systems), the README (two places), PRIVACY.md
  (three places) and the user guide still said the app never reads the sign-in Codex keeps. They
  now say it reads only who a ChatGPT sign-in names (the ChatGPT user, the ChatGPT account and the
  email address), never a token, and keeps those with the account on this computer. PRIVACY.md
  also names what the helper on a machine reads of a Codex sign-in for a Check (email address,
  plan, expiry), which it did not say before.
- The hang record: changelog, guide and freeze tip were the lane's. Added: the README's freeze
  sentence says what a freeze the app never comes back from leaves (Not responding at the next
  start, with Copy report).
- Canvas decisions: changelog, guide and the Agent Canvas card were the lane's. Nothing added.
- Sentinel's one version rule: changelog and guide were the lane's. Added: the Sentinel tip and
  card say a version newer than the app was tested with raises no finding by itself.
- Sidebar group drag: changelog, tip, guide and user guide were the lane's. Added: the Tips &
  Shortcuts card (Alt+Up and Alt+Down move a group header too; a group drags by its header); the
  README's sidebar sentence; the update screen line Drag a whole group.
- Codex 0.177.1 support: changelog, the guide's tested range and the README's were the lane's.
  Nothing added; the known issues it scopes to beta.36 or earlier are left as the lane wrote them.
- The remote Terminal only folder: changelog and the guide's known issue were the lane's. Added:
  the Terminal only SSH tip says where the tab opens, with and without an After connecting, run
  command. Fixed: the guide's Terminal only paragraph called the remote sessions preview Windows
  only; the preview is in the app on Windows, macOS and Linux alike, as the guide says where it
  introduces it. The zsh Ctrl-C known issue's mechanism is the lane's inference; its workaround
  stands.
- The helper probe and holder start (a failed start names its reason; a helper a slow start left
  is ended): its changelog lines were the lane's. No workaround ships, so no known issue.
- The helper tray icon on Windows: changelog and guide were the lane's. Added: a tip on Windows
  alone, The Session Helper's Tray Icon, in the menu's own words; the Machines card line; the
  README's Machines sentence; the update screen line A tray icon on Windows.
- The start stall evidence: tests and CI only; no changelog line, no surface.

### The changelog entry

Dated 2026-12-13. The highlights now name every user-facing lane (the sign-in guard, a config's
last account, the tray icon, the group drag, Compact view, the font, the hang record and the
canvas decisions added). The warnings end with beta.36's carried in one line. No em dash, no
duplicate, nothing of beta.38. No runtime dependency moved since beta.36, so no security line.

### The guided tour

Needs nothing: its steps point at the rail, the sidebar, the canvas, Settings and Help; the Cloud
agents lane already took that page out of the rail step, and the new features have their cards.

### README

No screenshot is added. Of the app machine check's shots from CI run 49113997689
(remote-helper-e2e-linux-x64): the full window shots carry an assistant's logo in the title bar
and the Software row, a development badge and a notice over the sidebar; the partner header strip
shows a CI temp folder path; the command row is 49 px high, unreadable at the page's width; the
Services shots read an Off helper and a stopped Watchdog as faults, or show an event log of width
desyncs. The sidebar shot stays as it was: the owner holds it, and earlier release-copy tests pin
it. It still shows the beta.32 sidebar, so a new one remains owed. The command dialog shot is
current.

### Tests

tests/unit/renderer/beta37-release-copy.test.ts pins what this pass added (red under a mutant that
drops the carried beta.36 warnings line). The update screen's frozen tag table and order tests take
the five new lines, and a case pins that beta.37 tells them to someone coming from beta.36 and that
no build before it does.
