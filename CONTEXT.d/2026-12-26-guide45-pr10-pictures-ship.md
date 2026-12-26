## 2026-12-26 -- GUIDE45 PR 10, first pass: the tools that take the guide's pictures from a run to a release

The pictures are not in git. What is in git is the list of the accepted ones,
`src/shared/guide/recorded.json`: the run, the commit, the version and each
pack's name, size and SHA-256. It is committed empty of packs. It stops a
release ("never accepted") once the release gate asks `fits.cjs`, which is the
second pass; until then an empty list stops nothing, and every other build goes
on without the pictures.

- `scripts/guide-walks/accept.cjs <run> <folder>` writes the list from a green
  `guide-walks/all` run of this repository whose commit is an ancestor of the one
  checked out, with every feature that is not still to come in both themes, each
  with every step of its walk (by number and title), its picture and its text. It
  reads the run's text against the private list and accepts nothing without one.
- `fetch.cjs` takes the named packs from the run, or from the release's
  `guide-pictures-<version>.zip` once the run's files are gone, holds each to
  its size and SHA-256 before opening it, and writes the two folders the page
  reads only when every pack passes.
- `fits.cjs` asks whether the commit at hand shows what was recorded, over
  `lib/made-of.cjs`'s list: it names the files that differ, the guide entries
  they touch and what to run. Without the packages installed it cannot ask which
  entries those are, and says so.
- `compare.py <new packs> <shipped packs>` reads each step's picture at rest
  against what shipped, at a threshold of its own for two lossy pictures. It
  lists the steps to look at again, and apart, with where, those whose only
  differences are small (at most a line of text high and under 1 % of the
  picture, as a clock or a usage figure makes). The recorder's packing job runs
  its self-test.

A pack is tied to the walk file it was recorded from. The recorder writes the
SHA-256 of the walk's json into the pack, and what lays out, checks or ships a
pack refuses another's, by name, with both values. Before, a pack of an older
walk passed wherever it had as many steps. The guide-page job of ci.yml takes
the newest recording of this repository's own runs that fits each walk
(`newest-fit.cjs`). A walk with none is named in the job's summary and the page
shows it without pictures, as the app does. The job is red only where a case of
the check has no walk to look at (`guide-page-walks.json`), and then says how to
record one. No run recorded before this change holds the walk's value, so the
walks have to be recorded once from a tree with it.

The README pictures' e-mail rule now accepts example.dev, example.com and
example.co only where that name ends the domain.

The recorder's packing job packs the walks side by side, one process for each
processor the machine has, into the same bytes and lines as one after the other
(the packer's self-test compares the two), and has an hour. One after the other,
a whole take would not have fitted the 30 minutes it had. A run keeps its packs
for 90 days, the sheets and the recordings for 7: a release takes the pictures
from the take's run until its own zip holds them.

Choices worth knowing:

- `accept.cjs` wants the folder's packs to be byte for byte the run's own.
- `recorded.json` holds one run and one commit, on purpose: every pack of a
  release comes from one recording. A pack that did not change between two takes
  may have the same bytes; there is no version for each pack.
- The release gate runs `fits.cjs` without the packages installed.

Left for the second pass (steps 10.3 to 10.6): the release gate in release.yml
(fits, then one fetch, the three builds unpack, the check of the packed app, the
release keeps the zip), the check of the guide in an installed build, a dry run
for the installers' sizes, and the older way of taking pictures goes. The last
take (PR 11) fills the list and cuts the README's pictures.

ADR-009: no IPC, preload, updater, window setting, argument building or
credential code is touched. The change is build tooling, one CI job's step and
the recorder's workflow (the comparison's self-test, the packing job's hour and
the packs' days).

Lines for the beta.45 entry:

- What is new: nothing for a user.
- app-knowledge: nothing.
- tips: nothing.
- README: nothing.
