## 2026-12-23 -- The model check reads the page that lists the models (#844)

The support article the app read named no model id any more, so every install
with Sentinel on (it is off by default) fell back to the copy shipped with it.
Builds from 2.1.1-beta.2 on would have told their user from 7 January 2027 that
the copy was old, and older ones already do: nothing a user can act on.

- **Source.** The "Model status" table of Anthropic's model deprecations page,
  in its plain-text form. Read on 2026-12-23 against the other pages that name
  models (the table is in docs/versioning.md): the only one that lists every
  current model by id. Mythos (limited access) is left out.
- **Unreadable is said as unreadable.** A page that is not that table, or no
  answer, is "could not be read" on Sentinel's Models line and in the log, for
  either assistant. It raises no finding.
- **No age notice.** Neither half raises it, and open ones close at start. The
  release gate warns the person cutting when a list copy is over 90 days old.
- **One reader** (src/main/public-text-read.ts) for the pages of Anthropic that
  Sentinel reads, and for the model file. The read of Codex's release notes
  stays as it is.
- **The copy** was taken today (16 models). Opus 4.5 is listed as deprecated.
- **Sonnet 4.5 leaves the pickers.** The page lists it as retired on 30
  November 2026, and requests to a retired model fail on Anthropic's own
  platforms. Its entry stays, `pickable: false`: a saved choice of it stays
  saved, reads by its label and starts as before, and old sessions and the
  usage pages keep its name and price. The check and the release gate ask
  "no longer listed" only of models that are offered.

Left: the list published on the model-data branch is unchanged (a new one needs
the maintainer's yes). This build's bundled revision is newer, so it keeps its
own file until then; the two hold the same models.
