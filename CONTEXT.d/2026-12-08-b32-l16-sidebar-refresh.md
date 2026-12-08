## 2026-12-08 -- beta.32 lane L16: the sidebar refresh (cards, tabs, title-bar caps, top, Quick Start)

Planning #567, plan v3.3 lane L16. Base 01ef58533. Built from the approved sidebar mockup v7
(v6 approved on canvas 6c79d992240ffd63898464e0, R6, with note a7; then the Fable fixes, the
Services R1 harness pill and both a3 rules). Where a shared part differed, the approved Accounts
page mockup won. The owner's note a7, quoted exactly: "OK better i was more thinking that the
model ones wouldnt have separateors though and they would keep one nice pill, and resize losing
the effort and model as it shrunk but stay a pill, also not have the whole thing orange but star
a gradiant from orange and we should be colouring the effort too to diffeerntiate - if the
gradiant went to dark then the effort could be differentiated with cooured text see what it looks
like.  Also we dont need the machine branding, icon i dont think. Needs you looks good im now
leaning toward a puling gradiant from the right hand side of the cvard subtly as well that doesnt
go beyond center. Finally i think unclicked ones need to have a dimmer left colour accent and be
dimmer overall. Exception being needs you or any alert - ensure fable does a review of this
though as there are some elements we havent covered yet - Im approveing on the understanding this
is done properly and i will give feedback in the beta release". Services R1 a1: "Maybe just
colour the opus logo itself i.e. the star - and remove the orange gradiant i think that would be
better." (and the same treatment for the other harness). Services v3 a3: "I
dont thik we need the 'ACTIVE SESIONS' header ot the 'QUICK START' HEADER labels - get more room
back otherwise approved". Accounts+Machines v3 a3: "Approved but please reduce the group header
fgont size to be the sane as quick start - ensure fable does a review of the real UX after".

### What changed

- The session card (`sidebar/SessionRow.tsx`, `sidebar/Badges.tsx`, new `sidebar/cardState.ts`).
  One state pill at the top right: where it runs, then one state mark, worst first (error,
  Watchdog gave up, lost connection, ended, needs you, Watchdog retry, working, asleep, idle).
  The machine row names the machine by its own name (`machineLabel`), else its host; "Local" for
  this computer; no machine icon. The context bar has its own row; the account and the harness
  pill share the last. The harness pill is one flat dark capsule (logo in the harness colour,
  model neutral, effort in its level's colour) that measures the room the account leaves it and
  gives up the effort, then the model's tail, then the model, down to the logo (`harnessFit`,
  the v7 `fitFor` port; only the first measure snaps). On or off by colour, never opacity: off
  cards are lower, dimmer and keep a dimmer left line (`--l-off .34`); needs you and alerts keep
  theirs (`.55`). Needs you is an amber lobe from the right edge that ends at 54% from the left,
  on the existing `.attention-pulse-bg` (three pulses), and its mark beats with `.tab-toast-beat`;
  nothing new loops, so `lib/windowMotion.ts` is unchanged. A seam is left for lane L13's line
  (planning #562) in `working` and in the state pill.
- The tab headers (`TabBar.tsx`). v7's tab layer: a low raised surface, its dot its light, the
  open tab lit in its own colour; a page tab takes the accent. A tab says what its card says
  (same rule): lane L19's needs-you mark and light are kept (the identity pulse it also had is
  gone, so one light), an alert wears its own mark at the right end, asleep or ended steps back.
  The mark at the right end steps one place left for the close button (it hid before), and the
  name's end fades from under it. `TabBar.tsx` leaves the #360 exclusion list (palette-clean).
- The title-bar caps (`TitleBar.tsx`, `ConductorHealthPill.tsx`, `sentinel/SentinelDot.tsx`).
  One 18px capsule of parts each; a provider's cap leads with its logo, so its CLI part says
  only "CLI". A part that is not well is tinted in its tone and says how. Sentinel is a cap; its dot
  keeps the census's one pulse. A cap has a base of its own (the panel) so the bar's tint cannot
  move its contrast.
- The sidebar top (`Sidebar.tsx`): Saved and Running as one switch, the showing view raised;
  Saved's bar (search, + New, Select) at 28px and an 8px radius; no "Active Sessions" label.
  Every group and section header name is 10px on 16px (all four header components).
- Quick Start (`sidebar/QuickStartPanel.tsx`): no label; 30px rows with the short left line,
  the logo alone, the name at 12px/600, a short reason when a pin cannot start, its running
  count and a 26x22 start outline that is always there.
- The no-sentence helper (plan section 5): `tests/helpers/no-sentence.ts`, applied to the card in
  every state, the tabs and Quick Start (`no-sentence-ui.test.tsx`).

### Measured, and fixed where it fell short

`sidebar-card-contrast.test.ts` resolves the stylesheet's tokens (both themes, color-mix
included) and measures each surface. It found, and the lane fixed: the light terminal logo at
2.93:1 (a logo steps back less on the light pill), a light cap word for a partial outage at
3.40:1 (the word steps toward the text on light), and a resting tab count at 4.39:1 (its wash
at 5%). The effort ramp before v7 is kept as a failing case so the check can be seen to fail.

The built app was shot too (`tests/e2e/sidebar-refresh.spec.ts`, a step of the dispatched Snap
e2e job: the cards, a narrow sidebar, the tabs, Quick Start, each beside its v7 frame). Its
first runs found three things, all fixed here:

- The spec met the Allow Multi Spawn page (a start with saved configs shows it once) in front
  of the sidebar; its seed now marks it offered, as `remote-app-machine.spec.ts` does.
- The spec expected the pill at its logo at the 200px floor; there the card gives up its
  account row (v7 draws it so, and v7's fitFor measures the account only while it is shown),
  so the pill has the row again. The logo is reached earlier, with the account still shown;
  the spec now walks the edge a pixel at a time to that width and shoots there.
- The narrow shot showed "Running" cut to "Runni..." beside its icon at a 229px sidebar. The
  #315 narrowing (the icons go below a rem width of the switch) was utility classes, and the
  stylesheet's own `.t-seg` and `.t-ico`, outside any cascade layer, won over them, so it never
  ran; and the v7 view is wider than the one 13.75rem was measured for. It is now the sheet's
  own `@container panel-tabs` rule at 14.25rem, worked out from the view's parts (the test
  reads them from the sheet, and fails at 13.75rem). The same cascade had the refused Quick
  Start control showing a pointer: its rule now says not-allowed itself.

### Not done here, and why

- Lane L10 owns the words elsewhere (app-knowledge, tips, tour, changelog): handed over in the
  lane result, with a README screenshot note.
- Quick Start keeps the start control on a running row and the Multi Spawn control as it is
  (v7 trades the start for the count on a running row and joins x N to the start); changing
  what a click does on a running pin is behaviour, not look, and is left for the owner's beta
  feedback. v7's R2b rule that restored a 10px "Quick Start" label is not built: the owner's
  later Services a3 drops it.
- The light-theme needs-you lobe peaks at the app's attention tint (0.16), weaker than v7's 0.3;
  the pulse values are lane L1's.
- A Fable review of the real UX is owed (a7, a3), on the built beta.

ADR-009: no security-sensitive path is touched (no IPC, preload, MCP, PTY argv, credentials,
updater or webPreferences); renderer markup, styles and tests only. Nothing in the SSH statusline
blast radius is touched.
