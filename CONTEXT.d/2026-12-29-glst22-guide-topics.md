## 2026-12-29 -- The Feature Guide's list is eight topics, one unfolded (#926)

The list of 32 features stood under four headings and ran past the foot of the
page. It is now eight topics that all stay in view, with one unfolded; only the
unfolded topic's guides go by the wheel, under the app's own chevrons.

- The topics, their order, the guides in each and the short row names stand in
  `src/shared/guide/types.ts`, not in the walk files: a recorded picture pack
  holds the SHA-256 of its walk file, so a changed walk would have every pack
  refused. A walk's own `group` field is now read by nothing. Ask Conductor's
  material and the feature map read a walk's name, line and steps as before.
- Enter goes by `guideFind`, whose body is unchanged. Ask Conductor does not call
  it; it shares only its word rules (`askTokens`, `formsOf`, `holdsAny`,
  `wordsOf`). Where score, places and step are all equal the order of the guides
  decides, and that is now the topics' order, so Enter opens another guide for a
  few words: `select` opened Agent Canvas and now opens Snap (also `under`,
  `added` and `pie`).
- A press that moves the rows leaves the row that comes to stand under the
  resting pointer unlit, and the second press of a double press is not taken.
  The press is counted with what the row asks for: React draws what a handler on
  the way down asks for before the handlers on the way up run.
- The list at the left has a second way in, `guideListed`: while no word typed has
  four letters it goes by the start of the row names, and with a longer word it
  leaves out guides whose name and line show none of the words typed, keeping the
  best answer. For a few short words (mac, re) Enter therefore opens a guide that
  the list does not show.
- The column keeps its compact sizes up to 900 px high, and a pane 1200 px wide
  or less lets the caption under the picture grow, so that none is cut.
- The column is 18 px wider, so the picture's stage is that much narrower: 930
  by 618 in a 1500 by 940 window and 738 by 420 in the smallest window the app
  takes. The recorder's step rules hold those sizes now; the 398 steps of the
  last full recording pass them and pick the same views as before.
- The recorder's button check and its check of a built app press a folded topic
  open before they press a feature's row.
- The measurements of the column are in `tests/e2e/guide-page.spec.ts`, which
  runs on GitHub only.

Left for later: where the picture is placed on a small stage (`view.ts`), the
machines walk's view of the side bar (goes in with the next recording of that
walk, because of the hash above), and new pictures.

Lines for the 2.2.0-rc.1 entry:

- What is new (improvement): The Feature Guide's list is sorted into eight topics that stay in view, one open at a time, and typing the start of a name finds it. (#926)
- app-knowledge: the sentence about the guide's list is changed here; nothing to add.
- tips: none.
- `docs/USER_GUIDE.md`: none (it does not describe the list).
- README: none (the count of features stays).
