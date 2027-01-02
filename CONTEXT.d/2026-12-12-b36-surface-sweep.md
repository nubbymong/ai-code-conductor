## 2026-12-12 -- beta.36 lane SWP36: the user-facing surface sweep before the cut

The AGENTS.md "User-facing surface sweep" before 2.1.3-beta.36, walked for every lane merged since
2.1.3-beta.35 on the beta.36 integration branch (tip 7e701aa21 at the start): DEP, S251, SVB, SVS,
RNV, CBB1, SNAPD12, S252, RNU, CBB2, SNAPD1, SNAPD12B, SNAPD12C, S26, REGTO, HOSTKILL. Each lane
wrote its own surfaces; this pass checked them against what ships and filled the gaps.

### Per lane

- DEP (tar 8, vite 8, the lock refresh): build and test tooling; the one runtime move
  (source-map-js) is in RNV's security line. Nothing else.
- S251, S252 (the release table): no behaviour change, no surface.
- SVB (Services usage on a press): changelog, knowledge (Services, three known issues), tip,
  Settings card were the lane's. Added: the update screen line Usage on a press; the README's
  Services sentence.
- SVS (Sentinel v4): changelog (one warning, five lines), knowledge, two tips, Sentinel card,
  README were the lane's. Added: the update screen line Sentinel beside Services. Fixed: a known
  issue still said Sentinel shows a notice for a newer Codex; it now says the row's version check
  reads newer, or untested until Sentinel has checked that version.
- RNV (CVE ids in the notes, OpenSSF badge): the security line and README badge were the lane's.
- CBB1 (the second partner on This computer): changelog, knowledge, partner tip, Combined Mode
  card, README were the lane's. Added: the update screen line A partner on This computer.
- CBB2 (where a button runs, the short dialog): changelog (four lines, a downgrade warning),
  knowledge, four tips, the command bar step, Combined Mode card, README were the lane's. Added:
  a known issue with its workaround (a partner on this computer whose shell shows nothing within
  10 s: the tab says Not typed: partner not up, press again), the update screen line Buttons run
  where they say. Fixed to the dialog's own names: Send to every open session is a switch under
  More (knowledge, the Shift+click tip, README); Page watch and the Page button (the Webview Pane
  card, which also still said a Web button showed only with a webview command, and README).
  The Settings card says what Custom Commands lists for a button.
- S26 (the teardown holes): six changelog lines were the lane's; no workaround ships, no known
  issue. The highlights now name them.
- REGTO (a time limit on reg.exe at start): its changelog line was the lane's; the highlights now
  name it. No known issue: the app says it cannot start and closes, and starting it again is the
  whole answer.
- RNU (the updater ready for the rename; Couldn't check): its changelog line and the update-check
  known issue were the lane's. Tips, cards, tour, README need nothing.
- SNAPD12, SNAPD12B, SNAPD12C, SNAPD1, HOSTKILL: tests and CI only; no changelog line, no surface.
  SNAPD1's two product follow-ups (no starting state for a slow PowerShell; the scripts-folder
  check's 5 s hold on a cold first start) ship with no workaround to give, so no known issue.

### The changelog entry

Highlights now name every user-facing lane (the partner and button place, the teardown and
registry fixes added). Warnings end with beta.35's carried in one line and the way back to
beta.35. Dated 2026-12-12. No em dash, no duplicate, nothing of beta.37.

### The guided tour

Needs nothing: its steps point at the rail, the sidebar, the canvas, Settings and Help, none of
which this release moves; the new overlays and the second partner have their cards.

### README

The far session's button dialog is added, the app machine check's command-dialog-far-1600.png
from CI run 49032484152 (remote-helper-e2e-linux-x64), as taken: no account, email, local path or
assistant logo in it. Left out of that artifact: the command row (49 px high, unreadable at the
page's width), the partner headers (each shows a CI temp folder path), the Services shots (an
event log of width desyncs and an Off helper read as faults), the Machines page shots (an
assistant's logo in the title bar, a notice over the sidebar). The sidebar shot stays as it was:
the owner holds it, and earlier release-copy tests pin it.

### Tests

tests/unit/renderer/beta36-release-copy.test.ts pins what this pass added (red under a mutant that
drops the new known issue's workaround). The update screen's frozen tag table and order tests
take the four new lines.
