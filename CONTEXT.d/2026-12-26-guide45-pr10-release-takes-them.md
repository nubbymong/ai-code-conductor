## 2026-12-26 -- GUIDE45 PR 10, second pass: the release takes the guide's pictures

The release now asks for the accepted pictures, puts them in each of its three
builds and keeps them. `src/shared/guide/recorded.json` is still empty of packs,
so a release that is not a dry run stops in its gate until the last take fills
it. That is the point of the list.

- `release.yml`: the gate runs `fits.cjs --fetch` (it holds one commit only and
  asks git for the recorded one) and then `fetch.cjs --keep`, once. Each build
  takes the kept packs and holds them to the list again before it lays them out;
  `verify-native-unpack.mjs` checks each packed app holds them (Windows: both
  architectures); the release job keeps them as `guide-pictures-<version>.zip`.
  No job has a permission it did not have, no new step reads a secret, every
  action is pinned as the file pins it. The updater does not take the zip for an
  installer, wherever it stands in the list of files.
- What happens in a release:
  - the run's files are gone (90 days): the packs come from that version's own
    release file; with no such release the gate stops;
  - one pack is missing: the gate stops and names it;
  - one file of the app differs from the recorded commit (the version and the
    changelog are files of the app): the gate stops and names the file. It names
    a guide entry only where a walk file differs; for the other files it prints
    the command that lists the entries where the packages are installed
    (`used-by.mjs`), as the gate installs none;
  - a document differs, or a test, or the list itself: the release goes on.
- Each walk now ends by opening the guide at its own entry and pressing its
  button; what the walk says the button opens must be on the screen
  (`lib/button.cjs`). A red walk whose button's place is gone proves it.
- `guide-itself.cjs` checks the guide in a built app, both themes: every feature
  draws its own pictures, none stays when the page is left or closed, nothing is
  asked of the network. A theme also ends red where no picture was heard asked
  for, so that last answer cannot come from hearing nothing. It opens the built
  app from its folder with Electron, not a packed or installed one: nothing yet
  opens the guide with its pictures inside `app.asar`, and the packed apps are
  checked byte for byte. `guide-walks/all` runs it after packing, and
  `guide-walks/guide` runs it alone with the newest packs that fit. A guide tab
  left for another page is given up unless it is pinned, so the check pins it
  before it leaves: the question is what a page that is kept holds.
- A walk can end with something lying over the app (a popover's cover, a list
  whose outside press only closes it). The button press closes that first, with
  Escape, and then as a person would. The first whole run, 51981369056, ended red
  on three such walks; the next, 51989745246, was green, and its packs stand in
  for the accepted ones until the last take.
- The older way to take pictures from a test VM is gone (`shoot.js`, its runner
  command and package file, its four lists). The staging stays. New:
  `scripts/guide-walks/README.md`.

Choices worth knowing:

- A dry run lays the pictures out and checks the packed apps when the list names
  packs, and goes on without them when it does not; a problem with them does not
  fail a dry run's gate.
- The gate holds the list's form and each pack's size and SHA-256. Whether the
  run was a green run of all walks, and whether its text holds anything private,
  is `accept.cjs`'s to say when the list is written; the list is a reviewed file.
- A release's file is looked for under the tag `v<version>`.
- The take for a release is made after the version and the changelog entry are
  set, and nothing of the app changes between the take and the release.
- `docs/versioning.md` and `CONTRIBUTING.md` say so where they tell how a release
  is cut. `AGENTS.md` ("Release Process") is edited elsewhere in this beta; the
  line it needs: "Before `gh workflow run release.yml`, with the version and the
  changelog set, record and accept the Feature Guide's pictures
  (`scripts/guide-walks/README.md`); the release's gate refuses a cut without
  them."

Installer sizes, from two dry runs of the release (each builds, signs and checks,
and makes no tag and no release): without pictures, and with the 58 packs of run
51989745246 (21,264,988 bytes, against the 30 MB limit).

| Installer | without | with | more |
|---|---|---|---|
| Windows exe (two apps, x64 and arm64) | 414,685,520 | 451,684,672 | 37.0 MB |
| Windows store package | 276,637,084 | 295,344,666 | 18.7 MB |
| macOS dmg | 236,194,478 | 254,878,180 | 18.7 MB |
| Linux AppImage | 235,927,739 | 254,612,053 | 18.7 MB |

ADR-009 note (a release path). What holds, in the code as it is:

- A pack from somewhere else: packs are asked of the one run the list names, in
  this repository, or of the release file of the list's version. Each is held to
  the list's size and SHA-256 before it is opened, in the gate and again in
  every build.
- A changed list: it is a file of the repository, changed by a reviewed commit.
  Its form is checked whole (run number, a 40-hex commit, a version, names of
  the guide's features, sizes within the limits), and the commit is the only
  text of it given to git. A list that names another commit than the app's own
  state stops the release.
- A name in a zip or a folder: a name with a path in it, a name the list does
  not hold, a second entry of one name, another size and another SHA-256 are each
  refused, and nothing is written. A picture's name inside a pack is twenty hex
  digits and `.avif`, or the pack is refused.

No IPC, preload, updater, window setting, argument building or credential code
changes. `scripts/readme-shots/stage/launch.js` gains the folder of a built app
for Electron to run, used only by the check of the guide on a runner. The
recorder's new job reads this repository's own runs and the list's, holds no
secret and publishes nothing.

### Lines for the beta.45 entry

- Changelog, only if the line already there ("The Feature Guide shows the app
  itself, step by step, in your theme.") is not taken to say it:
  `{ type: 'improvement', description: 'The Feature Guide\'s pictures are taken from the version you run.' }`
- app-knowledge, tips and README: nothing is made untrue.

Left for PR 11: the last take (version and changelog set first), `accept.cjs`,
the README's pictures and `docs/screenshots`, and `STILL_TO_COME` goes.
