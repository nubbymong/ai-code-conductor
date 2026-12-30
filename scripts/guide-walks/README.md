# The Feature Guide's walks and pictures

The Feature Guide in the app shows each feature as steps of the real app. One file
says what a feature is and what its steps do,
`src/shared/guide/walks/<name>.json` (its shape: `src/shared/guide/types.ts`). The
tools here record those steps from a built app on sample data, pack the pictures,
and lay the accepted ones into a build.

Everything that starts the app runs on GitHub-hosted Windows runners only
(`.github/workflows/guide-walks.yml`). `record.cjs` and `guide-itself.cjs` refuse
to start anywhere else. The sample data is that of `scripts/readme-shots/stage`.

## Writing a walk

- A feature has 4 to 12 steps. A step has a title, one sentence of at most 150
  characters, the views the stage may look at, what is done (`acts`, each with
  what must be true after it) and what is ringed (`shows`).
- Name a part by its feature map id (`map`), or by the file that draws it and one
  mark of it (`testid`, `uxid`, `tour`, `label`, `button`, `session`). No box is
  typed anywhere: the recorder writes the boxes when it takes the picture.
- `button` is the label under the feature and what it opens: a page, a Settings
  tab, a popover, a part of the sidebar or of the session in front, or the guide's
  field. A recording ends by pressing it, and what it names must be on the screen.
- `sample` says what each session is doing and what is done before the first
  step. A walk that needs more has `states/<name>.cjs` (its own sample data),
  `before/<name>.cjs` / `.ps1` (the runner, before the app starts),
  `running/<name>.cjs` (what is given to the app once it is up, for the recorder
  alone), `closed/<name>.cjs` (the sample data, between the close and the new
  start of a restart) or `after/<name>.cjs` (what is put away once its app has
  stopped, so the next walks do not meet it).
- A walk of Snap asks for the screen's own scale (`sample.ownScale`): Snap
  matches the screen to the app only there. Its pointer and keys go to Snap's
  page where an act says `"on": "snap"`, and no picture is taken while Snap
  takes its own.
- The app takes the prompt of the sample's plain terminal for a question and
  marks it needs you (issue #893). So each time the app has its sessions again
  the recorder goes to that tab, waits for the prompt and comes back, between two
  pictures; a walk does nothing for it. A frame taken before that visit with the
  mark in view is not kept, and a picture that would still show the mark ends the
  run.
- Every feature of the guide has a walk of 4 to 12 steps, and a whole run
  records them all.

On your own machine, the rules of the files and no app:

```
npx vitest run tests/unit/scripts/walk-files.test.ts tests/unit/architecture/guide-walks.test.ts
node scripts/guide-walks/used-by.mjs <source path or map id>   # which walks and steps use it
```

## Running a walk

Push the commit to a branch named for what to run, and take the branch away
after:

| Branch | Runs |
| --- | --- |
| `guide-walks/<name>` | that walk |
| `guide-walks/all` | every walk, then the check of the guide itself |
| `guide-walks/guide` | only the check of the guide itself |

```
git push origin HEAD:refs/heads/guide-walks/canvas
git push origin --delete guide-walks/canvas
```

A walk fails where a part is not there, is hidden or cannot be pressed, where no
view fits, where a picture at rest is nearly one colour, or where its button's
place is not on the screen. The check of the guide (`guide-itself.cjs`) builds the
app with the pictures and opens every feature in both themes: each draws its own
pictures, none stays when the page is left or closed, and nothing is asked of the
network.

## Looking at it

Download the run's `guide-sheets` (one sheet per feature, dark and light) and, for
a walk that failed, its `guide-rec-*` artifact: `steps-failed.json` and the
`*-FAILED.webp` picture say which step. To see what changed against the pictures
that shipped:

```
python scripts/guide-walks/compare.py <new packs> <shipped packs> --out <folder>
```

(its packages: `requirements.txt`). It lists and draws the differences for a
person to look at; it fails nothing.

## Accepting a take

Only a whole run of `guide-walks/all` that ended green, of a commit that is an
ancestor of the one checked out:

```
gh run download <run> -D <folder>
CCC_SHOTS_DENYLIST=<private list> node scripts/guide-walks/accept.cjs <run> <folder>
```

It writes `src/shared/guide/recorded.json` (the run, the commit, the version, each
pack's size and SHA-256, and each of the pages' pictures') and the pages'
pictures into `docs/screenshots`. Commit those files on their own.

## The pages' pictures

`readme.json` lists the pictures the repository's `README.md` and
`docs/features.md` show: each the page that shows it, a walk, a step, a theme, a
view of the walk and a pad around it, its file in `docs/screenshots`, its width
on the page and the words that say what it shows. A part whose corners are round
in the app gives their radius as `round`, and its picture is see-through outside
them. A view names elements of the app (or the whole `window`), never a box in
pixels. The recorder measures each listed view on its step, whether or not the
guide's page looks through it, and, for a step that closes the app, while the
app's question is open. It ends the walk, naming the picture and the part, where
a part of the view is not on the screen there. `accept.cjs` cuts the pictures
out of the accepted packs with `readme-cut.py` (Python with Pillow, as `requirements.txt` names it;
`CCC_PYTHON` names another Python). No hand makes or changes one:
`tests/unit/scripts/guide-readme.test.ts` holds the list to the walks, each
page's image lines to the list and each file to `recorded.json`. A picture is
added by an entry in the list, a line in its page and a take.

## How a release takes the pictures

A take belongs to one state of the app, so the order matters:

1. Set the version and write its changelog entry first: both are part of the app.
2. Record all from that commit, look at the sheets, accept.
3. Commit `recorded.json` and release from there. Any later change to a file of
   the app needs a new take (`lib/made-of.cjs` lists what is not the app).

In `release.yml` the gate runs `fits.cjs --fetch` (does the take show this
commit?) and then `fetch.cjs --keep`, once. Each build takes the kept packs and
lays them out before it builds (`fetch.cjs --from`), `verify-native-unpack.mjs`
checks that each packed app holds them, and the release keeps them as
`guide-pictures-<version>.zip`. A run's files are kept 90 days; after that, a
fetch of a released version asks that release's file.

In a checkout, `node scripts/guide-walks/fetch.cjs` lays the accepted pictures
into a build. A build without pictures is fine: the guide says they come with the
installed app.

## No private text

The pictures are public. At every picture and after every step the recorder reads
the text on the screen with the staging's check
(`scripts/readme-shots/stage/scan-text.js`), and a hit fails the walk naming only
the rule, because the log of a public repository is public. The patterns in the
repository are generic: a user folder on a drive, a `/home/` or macOS `/Users/`
path, an IPv4 address, a host on a private-looking suffix, an e-mail address
outside the invented ones, and the runner's own user and computer name.

Names that are private (people, companies, machines) are never written in the
repository. They are read from a list outside the checkout, named by
`CCC_SHOTS_DENYLIST` (no default): one literal term a line, matched in any case,
`#` for comments, reported by number only. `accept.cjs` refuses to accept
anything without it.

A canvas, a picture or a frame the check cannot read is listed with its step
(`unread` in `steps.json`), so that it is looked at on the sheet. To check a run's
text files by hand:

```
CCC_SHOTS_DENYLIST=<private list> node scripts/guide-walks/lib/private-text.cjs <run folder>
```
