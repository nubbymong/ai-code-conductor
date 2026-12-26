## 2026-12-26 -- GUIDE45 PR 10, first pass: the tools that take the guide's pictures from a run to a release

The pictures are not in git. What is in git is the list of the accepted ones,
`src/shared/guide/recorded.json`: the run, the commit, the version and each
pack's name, size and SHA-256. It is committed empty of packs, which stops a
release ("never accepted") and leaves every other build as it was.

- `scripts/guide-walks/accept.cjs <run> <folder>` writes the list from a green
  `guide-walks/all` run of this repository whose commit is an ancestor of the one
  checked out, with every feature that is not still to come in both themes, each
  step with its picture and its text. It reads the run's text against the
  private list and accepts nothing without one.
- `fetch.cjs` takes the named packs from the run, or from the release's
  `guide-pictures-<version>.zip` once the run's files are gone, holds each to
  its size and SHA-256 before opening it, and writes the two folders the page
  reads only when every pack passes.
- `fits.cjs` asks whether the commit at hand shows what was recorded, over
  `lib/made-of.cjs`'s list: it names the files that differ, the guide entries
  they touch and what to run.
- `compare.py <new packs> <shipped packs>` lists the steps whose picture at rest
  differs from what shipped, for the sheet.

A pack is tied to the walk file it was recorded from. The recorder writes the
SHA-256 of the walk's json into the pack, and what lays out, checks or ships a
pack refuses another's, by name, with both values. Before, a pack of an older
walk passed wherever it had as many steps. The guide-page job of ci.yml now
takes the newest recording that fits each walk and names the walks with none
(`newest-fit.cjs`). No run recorded before this change holds the value, so the
job has no pictures until the walks are recorded once from a tree with it.

The README pictures' e-mail rule now accepts example.dev, example.com and
example.co only where that name ends the domain.

Choices worth knowing:

- `accept.cjs` wants the folder's packs to be byte for byte the run's own.
- The list has one run and one commit, so a release takes all its packs from one
  take. Keeping an unchanged pack of an earlier take would need a version in
  each pack's line.
- The release gate runs `fits.cjs` without the packages installed; only the
  list of guide entries behind a changed file needs them.

Left for the second pass (steps 10.3 to 10.6): the release gate in release.yml
(fits, then one fetch, the three builds unpack, the check of the packed app, the
release keeps the zip), the check of the guide in an installed build, a dry run
for the installers' sizes, and the older way of taking pictures goes. The last
take (PR 11) fills the list and cuts the README's pictures.

ADR-009: no IPC, preload, updater, window setting, argument building or
credential code is touched. The change is build tooling and one CI job's step.

Lines for the beta.45 entry:

- What is new: nothing for a user.
- app-knowledge: nothing.
- tips: nothing.
- README: nothing.
