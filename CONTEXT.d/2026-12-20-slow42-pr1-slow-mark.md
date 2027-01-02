## 2026-12-20 -- Services says Slow only for a freeze this version has, and the mark stays until its row was seen (2.1.3-beta.42, #827, PR 1 of 1)

On 2.1.3-beta.41 the Services button read Slow, in amber, with nothing slow at the moment, and the mark went as soon as
Services was opened, without saying what it was about. The saved list of causes shown held three: two of them from
freezes of older builds whose cause an update had fixed, and Not tracked. Two things did it: `weekOf` counted the seven
days of `freezes.jsonl` and `freeze-counts.jsonl` for the raise without looking at the build that wrote each record (the
`app` field), and `nextSeen` marked every raised cause seen whenever Services was open, in Simple too, where This week
is not drawn. This PR is the whole lane; nothing of a later PR is left for it.

**A. Only the running build raises.** `weekOf(freezes, hours, now, running)` counts times and frozen time over every
record of the seven days for the ROW, as before, and over the records of the running build alone for the RAISE (3 times
or 60 s, and the six hot hours). A record or an hourly line with no `app` (or one that is not text) is an older one: its
row, never the raise. A freeze or an hour that arrives after the start (`noteFreezeForWeek`, `noteHourlyProcs`) is the
running build's whatever its record says. `isNew` and the cut to eight rows are as they were; the raised rows are kept
first, so every cause in the raise has its row (tested with ten raised causes and three longer old ones). The running
version is one new field of `FreezeWeekDeps`; `index.ts` reads `app.getVersion()` once and gives that one value to the
watchdog (the `app` of each hourly line), the freeze record (the `app` of each record) and the week. The hourly line
keeps the first 40 characters of a version, and so does a record shrunk to its last step (`boundRecord`); any other record
names the whole version, so the week compares the first 40 characters of both sides. A stable build still reads and sends nothing.

**B. Seen means its row was drawn.** The open panel tells the one store the title feed reads (`weekDrawn`, in
`titleStatusStore.ts`) the causes of the rows This week draws: its snapshot's rows while it is open in Advanced, none in
Simple, none once it is shut, fading out or gone. `nextSeen` takes those in place of "open": a raised cause is seen only
when its row is among them, saved once. While Services is open in Simple the part goes on saying Slow; the rule "not said
while its row is on show" (`raiseOnShow`) holds only while the row is on show. The feed adds no timer and no read
(`title-bar-statuses-idle.test.tsx` still counts the same).

**C. The row can be found.** The row of a cause in the snapshot's `raise` carries `data-raised` (holding the cause) and a
dot beside the cause in the amber of the status warning colour; the dot is a span with role img and the name Slow. Opened
from the mark (`requestWeekFocus`), the panel still opens in Advanced at This week and now scrolls to the raised row Slow
was said for: the first raised cause not yet in the saved list of seen ones (read at the moment of the scroll, before the
rows drawn make it seen), else the first raised row, else the section's head as before. Nothing is added to the snapshot
or the preload.

**D. After an update the saved list heals itself.** `nextSeen` drops a saved cause that is no longer raised once
`weekRead` is true. Proved with the list beta.41 saved (three causes, two no longer raised): one save, the one still
raised stays, nothing said; no migration was added.

**What moved since the plan.** The plan was written on 20 Dec 2026 from 522eaccb7 by the main session, with no second
reader; this lane was built on the aggregate's tip 99a04708c (the aggregate had merged the Transcripts word change and
the broadcast side lanes since; the five files of this lane that moved there are `CHANGELOG.md`, `docs/USER_GUIDE.md`,
`changelog.ts`, `app-knowledge.ts` and `service-health.ts`, and `ConductorServicesPanel.tsx` and `ServicesParts.tsx` were
untouched). Where the code says
otherwise the code was followed: (1) the plan lists `WeekRow` as a file to change; it needs no change (the snapshot
carries `raise`, the column compares by cause), only the comment of `raise` says whose freezes it counts; (2) the
Advanced column is mounted in Simple too and hidden by CSS, so "drawn" is "open, in Advanced, rows present", not
"mounted"; (3) the table already coloured the length of a raised row in the warning amber (`data-hot`), so the new mark
is the dot, with a name, and the row attribute the panel scrolls to; (4) the store holds the causes drawn, not a flag, so
a raised cause whose row the panel does not draw is not marked seen (the panel and the title bar read the snapshot on
their own).

**Not done on purpose.** The dot has no title: a title is a hover site the feature map counts per file, and
`ServicesParts.tsx` is at its ceiling of 25 sites unmapped; the accessible name is the role img and label. No test id was
added, renamed or removed, so the feature map and its ceilings are as they were. The thresholds, Slow now
(`services-slow.ts`, a freeze of 20 s), the hang notice, PC busy and Window, and how a cause is named are not in this
lane. The e2e case for a raised cause (`services-sentinel-v4.spec.ts`) was read, not run: a press still opens Advanced
with This week in view. No adversarial pass here (no IPC channel, preload, PTY argument, credential or updater code;
the pass runs once on the beta.42 aggregate).

**Words.** The changelog line for 2.1.3-beta.42, the Feature Guide section Services and the user guide say the running
version rule and the seen rule; the freeze tip and the README state neither and need nothing, the tour and the guide
cards have no card for it.
