## 2026-12-26 -- GUIDE45 PR 7: the Feature Guide's page shows the app itself

The page is now the recorded guide: 32 features in four groups, each with its
line, its button to the thing itself and, where it has been recorded, its steps
on the app's own pictures with a pointer and rings. The field in its head is
Ask Conductor's box: typing leaves the features that fit, Enter opens the step
that answers and asks the question there. The new parts are in
`src/renderer/guide/` and `src/shared/guide/`; `FeatureGuidePage.tsx` is the
frame. The cards, Overview, Reference, the search over every topic and the
release history are gone from the page. The field and Ask Conductor compare
words one way (`shared/guide/search.ts`); the field keeps a feature only when
its name, line or steps hold every word asked about, and where no feature holds
them all, those that hold the most of them, never fewer than half. While a
question is being answered a second one waits in the field, and Escape cancels
the one asked here.

Choices worth knowing:

- The box takes no words of a page's own, so the guide writes its placeholder
  and label onto the box's field once it is drawn, and puts the question back
  after the box clears it. A prop on the box would be cleaner.
- The list shows every feature whichever assistants are on. The old page hid
  three cards by assistant; no walk declares which assistant it needs.
- With no assistant switched on, Enter still finds, nothing is asked and the
  page says why.
- Half of the words asked about is enough where no feature holds them all, so a
  two-word question with one word used anywhere in the guide lists features:
  "how do I send an email" does, by its "send".
- A build with no packs (a developer's, and every CI build but the guide-page
  job) shows names, words and buttons, and one line where the pictures would be.
- The guide-page job of ci.yml reads the recorder's green runs for their packs
  (`actions: read`, the token on that one step) and photographs the page.

Left for later pieces:

- Features not yet recorded show their name, line and button.
- How the pictures reach a release (accept, fetch, the release gate).
- `training-steps.ts` stays: `scripts/capture-training-screenshots.ts`, the
  release-copy tests and a few sentence tests still read it (the feature map's
  judge and its page read the walks from GUIDE45 PR 8 on). No app code does; its
  Canvas Explained entry still names a route through the guide that is gone.
- Two onboarding sentences still say the full notes are in Feature Guide,
  What's New (`CommandBarStep.tsx`, `WhatsNewV2Step.tsx`). The notes are in
  Settings, About, View full changelog.

After review:

- The page tab is as wide as its name and never narrower than it was (136px).
  Pinned tabs still give way first, so in a short strip a long page name takes
  their names sooner.
- "Your first config" rests its last step on the card, the tab and the strip
  together, and "Session marks" rings the whole list on its first: both walks
  are recorded again.

**Other surfaces.** The 2.1.3-beta.45 entry gains two lines: the guide shows
the app itself, step by step, in your theme, and each feature's button opens the
thing itself. A page's tab now shows its whole name too, "Feature Guide" and
"Orchestration preview" included, without a line of its own there.

App knowledge (changed here): the guide lists every feature whichever
assistants you use; How it works opens its Machines entry; its field asks in
place and Open as a session takes the question along; full release notes are in
Settings, About; the Canvas Explained page is no longer in the guide; the page
tab is never narrower than a set width and takes more for a long name.

Tips (changed here): the Feature Guide tip says what the page holds; the Canvas
Explained tip no longer sends people to the guide.

README (changed here): the Feature Guide line, and the three sentences that sent
people to a part of the old guide. User guide (changed here): where it sent
people to the guide's known issues, it says to ask in the Feature Guide; the
width of the page tab.
