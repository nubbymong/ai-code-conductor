## 2026-12-12 -- beta.37 lane UXS1: one order for the session header's groups, a Local group, and size sliders that commit on release

Lane UXS1 (branch feat/b37-ux-header-sliders, base 2124da521, the beta.36 integration branch).
Built ahead for 2.1.3-beta.37; the owner, 2026-12-12: "we can put that in the next beta 37 if you wnt
lets try and get ux in sooner so we can get feedback". A follow-up to the approved "Sidebar and title
bar" mockup v8 (canvas 5b62f2d2c19a90a247b94b0e), so no mockup round.

### Item 3: a load-sensitive take-over test made deterministic (test only)

tests/unit/main/session-helper-take-over.test.ts, "once the last session the update kept is ended
(its tab did not take it over in time), the mark is the usual one". The race: the manager arms the
kept session's take-over wait (setTimeout, 60 ms in the case) inside start(), in keptAtStart, before
start's first await; the case read the "kept" mark only after `await m.start(...)`, which resolves
once the helper is up. On a loaded machine that took longer than 60 ms, the wait ran out first, the
session was ended and the mark was already the usual one. The case now holds what a 60 ms timer does
until it has read the mark (holdTimersOf: the timer runs as the manager set it, its callback waits
for the case), pins that the wait was armed once and had not ended the session before the read, then
lets it run out and pins the usual mark. Proof: a 150 ms delay before the first read was red on the
base; a 500 ms delay is green with the hold and red with the hold removed (the old race).

### Item 2: Settings, Font & Size: the size sliders commit once on release

The global Size, each region's Size, the terminal's Font Size and Line Height called save() on every
step of a drag: a write of the whole settings file per step (updateSettings, saveConfigNow), and a
store change per step, which rescaled the app at once (useTypography.ts); the global Size and the
Panels region rescale the Settings page itself, so the slider moved under the pointer. One range
control, src/renderer/components/SettingsRange.tsx, holds a draft while the pointer drags: the range,
its label and the global sample line follow the draft, nothing else changes. It commits once on
release (pointer up on the range or the window, pointercancel, lost pointer capture, a blur during
the drag) and on each keyboard step; a value equal to the stored one commits nothing. The commit goes
through the same setGlobal, setRegion and terminal save as before, so the saved shape, Reset and
Follow global are unchanged.

Fact found: on the base, the terminal sliders did not refit open terminals per step. TerminalView
reads the terminal's font and line height once, when it makes the terminal; nothing subscribes to a
change. Their per-step cost was the settings write and the store change; now it is one of each per
release.

### Item 1: the header's groups in one order, and a Local group

The owner, 2026-12-12: "inside a session lets always have the aicc statues followed by harness
folowed by connection followed by fithub) obvosly for local thats same order minus the connection.
We could keep a local pill as well now for consistency especially since they are held by helper."
SessionHeader's HeaderGroups now renders the app's group and the harness group (AccountGroups), then
the connection group, then GitHub. An SSH tab's connection group is the SSH group as it was (parts,
states, actions and test ids unchanged). A local tab's is a new Local group (test ids
local-connection-pill, local-connection-kind, local-machine), built of the same Cap parts: a CapLogo
of a new conn kind `local` with this computer's mark (CardGlyph 'here', the one the sidebar's cards
and the command bar's PlaceMark draw) and Local, and one part, This computer, whose dot is its tab's
link as the SSH machine's is. Ask Conductor's header is unchanged (no connection group).

Kept by the session helper: no new channel. Main already says, for each tab's own terminal on this
computer that the session helper holds, its link to its holder (helper-pty.ts sayLink, channel
pty:heldLink, read-only main to renderer, validated by shared/held-link.ts readHeldLinkWord); the
renderer keeps it in useHeldLinkStore (utils/heldLink.ts), a tab present from its first `up` until
its `none`. The Local group reads that: while the tab is there it is Local-Persistent, CapLogo conn
`plocal` (green, the link mark before this computer's mark), the reason on its hover.

Decisions on the lane's questions:
- Q1: the part says This computer; its hover adds Settings' Local Machine Name when one is set. The
  system's own host name is on no renderer channel today, and none was added for a hover.
- Q2: Local-Persistent, as SSH-Persistent: the group's name for a reader and the first words of its
  hover. As the SSH group's logo reads SSH with the link mark, the Local logo reads Local with the
  link mark; the longer word is not drawn in the one-row header.
- Q3 (differs from its default "never kept"): a Terminal only tab shows the Local group, and reads
  Local-Persistent while the session helper holds it. Main does hold a Terminal only tab when the
  plain terminals setting is on (manager.ts spawn, restartsWhenLost, so it says its link), and such a
  tab is taken over again after an update or a crash; "never kept" would be false for it.

User-facing surfaces: a new 2.1.3-beta.37 changelog entry (one fix line, item 2; one improvement
line, item 1) and CHANGELOG.md regenerated; the Feature Guide's sentence on a tab's header
(src/shared/app-knowledge.ts, the sessions entry) names the Local group and the order. No tip
describes the header's order, so none changed; README unchanged.

### Security-sensitive surfaces (ADR-009, for #320's pre-stable round)

None new. No IPC channel, preload field or main-process code was added or changed: the Local group
reads the existing pty:heldLink word through the existing useHeldLinkStore. Listed here so the
round can confirm it: the renderer now draws a header state from that word (a tab id and up, off or
none; nothing else reaches the renderer).

### Proof and runs

Each new test was red on the base for its own reason (item 1: 19 of 88 header tests, the old order
and no Local group; item 2: 7 of 11, a write per drag step), and each item's mutants were red then
restored (item 1: the old order, kept never read, the part's dot not following its link; item 2: a
commit per drag step, a release that does not commit, a key step held as a draft, no draft label,
an equal value committed; item 3: the old race). Locally, the repo-wide guards were green apart from
tests/unit/main/installer-branding-guard.test.ts, which compares this PC's shared node_modules
(app-builder-lib 26.15.3) with the pin (26.18.0) and is red on the base the same way; CI installs
its own.

### Review round 1 (an independent review of the first build; fixes in new commits)

- The two Local hovers now say what the helper really changes. A normal quit ends every terminal through the
  helper (SessionHelperManager.shutdown), so "quitting the app ends it" was true in both states and set
  Local against Local-Persistent on the wrong fact. Local: "an app update or a crash ends it". Local-Persistent:
  "it outlives an app update or a crash (a quit ends it), and a dropped link waits for Reconnect". A test pins
  both strings and that neither hover sets a quit as the difference.
- Recheck: the Local-Persistent hover claimed the session outlives a crash, which is false for an agent
  session (the helper ends it at a crash). It now claims only what holds for every kept tab: "held by the
  session helper on this computer; a dropped link waits for Reconnect, and a quit ends it". A test pins that
  it makes no survival claim.
- The Feature Guide said the Local group "reads Local-Persistent"; what is drawn is the word Local with a link
  mark, in green, and Local-Persistent is the group's name and the first words of its hover. The Feature Guide now
  says that, and a test ties the sentence to what the header draws.
- The four size ranges now carry accessible names (Size, each region's Size, Font Size, Line Height); before, the
  SettingsRange name prop was never passed. A test pins the seven names in the page's order.
- The changelog's fix line no longer says an open terminal takes a new size: the terminal's Font Size and Line Height
  are read when a terminal is made (TerminalView.tsx, where it builds the terminal), so they apply to the terminals
  opened next. That gap is older than this lane and is not fixed here: applying a new size to open terminals
  is a change to the terminal view, and the lane's scope leaves other Settings changes out (settings work is last
  before stable). Left for a later Settings lane.

### For the owner's beta.37 feedback round, and the beta.37 desktop test pass

- Q2: the Local logo word stays Local with the link mark when kept (as SSH-Persistent's logo reads SSH);
  showing the longer word in the one-row header is a one-line change in LocalGroup.
- Q3: a Terminal only tab reads Local-Persistent while the helper holds it (the default said never kept, which
  would be false when the plain terminals setting is on); to follow the default, gate the kept state on
  !session.shellOnly in LocalGroup.
- A desktop check of the four sliders in the real app (the drag and its release have run in jsdom only): drag and
  release on the range, release outside the window, and the arrow keys. Also the open terminals gap above.
