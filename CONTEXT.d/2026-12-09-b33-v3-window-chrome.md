## 2026-12-09 -- beta.33 lane V3: window chrome from the approved sidebar mockup v8

This lane builds the window chrome: the title bar, the tab bar and its order, the tab header, the
status strip, the footer and the Services overlay. It follows the approved mockup v8 ("Approved v1
- canvas 5b62f2d2c19a90a247b94b0e") and fixes findings 14, 15, 21 and 24 from the Fable review of
the released beta.32. Where the code and the mockup differed, the mockup won. Owner rules held
throughout: no explanatory sentence on a surface (planning #565), gentle transitions, one flat
harness pill with a coloured logo. The sidebar is not this lane's: findings 10, 11 and 23 and
every sidebar file are left to lane SB.

What changed (base f073447ed):

- Joined groups (components/ui/Cap.tsx; styles.css .cap). Each group is a role=group capsule:
  a logo, then parts. Each part has its dot and, when it needs the user, one word or one action.
  The title bar and the tab header both use them.
- Title bar (TitleBar.tsx, ConductorHealthPill.tsx, sentinel/SentinelDot.tsx). Services and
  Sentinel are one group, led by the app's logo, and every pill in the bar is the same shape.
  Sentinel switched off keeps its place as a ring with nothing to press. The ok dot is now green.
  The bar is one surface in every state: v8 draws no status tint, so the outage gradient is
  gone and the part that is not well says it (the API part eases in for it). A helper that
  needs the user is the Services dot alone, amber and beating (Services v3 and v8), never a
  tint or a word.
- Finding 14 (ConductorServicesPanel.tsx). The overlay takes focus once it shows. Escape closes
  it and gives focus back to the Services part. Escape pressed on the page or on that part also
  closes it. An Escape meant for another field leaves it open. The key listener follows
  useSurfaceOnScreen.
- Finding 15 (MultiAccountStatusline.tsx FOOTER_MAX_ROWS = 1; BottomBar.tsx). The footer is one
  fixed h-7 row that never wraps. What does not fit folds into "+N", so the terminal keeps its
  height on a narrow window.
- Finding 21. The Services tooltip is the state in words, one of a fixed set ("Services: all
  running", "needs you", "degraded", "down", "off" and so on). It never names a process, a host or
  a machine. The Feature Guide's Services line now says the same, and its beta.32 pin moved with
  it.
- Finding 24 and the owner's direction (SessionHeader.tsx). The tab header is one fixed 38px row
  of groups that never wraps.
  - [AICC | account | Watchdog]
  - [Claude | claude.ai | Claude Code (refresh)]
  - the second assistant's tab: [its logo | chatgpt.com | its CLI (caret: Restart menu)]
  - [SSH | machine]
  - [GitHub | GitHub]

  The GitHub floating button over the terminal's corner is gone (GitHubPanel.tsx). The header's
  GitHub part opens Configure (github/GitHubSetupDialog.tsx) or shows and hides the panel.
  Ctrl+/ still toggles the panel.
- (b3) While a tab is linked (re-attaching, restarting or off), the strip's account, telemetry
  and controls dim to .4 (SessionStatusStrip.tsx data-strip / data-link; styles.css). Its
  controls take no press, by pointer or by key. Restart is raised again while it restarts, and
  stays inert while re-attaching or off. The ways out are the notice's Retry and the session
  menu's Restart. The fade is eased and instant under reduced motion.
- (c) The tab bar follows the sidebar order, live (lib/sessionOrder.ts, TabBar.tsx). The order is
  each section (its groups, then its loose sessions), then the groups in no section, then the
  loose sessions, then Ask Conductor last. Ctrl+1 to 9 and Ctrl+Tab use the same order
  (hooks/useKeyboardShortcuts.ts). A tip already said "The tab strip follows the same order";
  now it does.

Header permutations found (each one is covered by a jsdom test):

- AICC group. It is drawn only when it has a part.
  - Account part: named (pressing it opens Switch account when the session can switch);
    pending (one skeleton); or "not available" on a helper tab whose machine names no account.
  - Watchdog part: drawn only while armed. Green for every check, amber "partial" for some, a
    ring for none.
- Claude group, on local tabs and on SSH tabs mapped to a local profile.
  - claude.ai: green; amber with Sign in; tinted "expired" with Sign in; grey while unread;
    "unknown" after a failed read.
  - Claude Code: green; ring "signed out"; "off" or "not checked" when it was not asked. Its
    refresh is on the part.
  - An unmapped SSH tab, a terminal-only tab and the Ask tab draw no Claude group. An SSH tab
    still waiting for its account draws grey dots.
- The second assistant's group. chatgpt.com shows only when this computer holds an account for
  the tab. It is green, or amber with Sign in, or tinted "expired" with Sign in. The CLI part is
  green, a ring "signed out", tinted "expired", red "error", or grey while unknown. The Restart menu
  is the caret inside the CLI part.
- SSH group. The logo is SSH, link+SSH (tmux or kept by the helper) or the container mark. The
  machine part shows the machine's own name with the address on hover. Its dot shows the tab's
  link: green, grey while re-attaching or restarting, red when off.
- GitHub group, on every tab except Ask. Not connected: a ring, and a press opens Configure.
  Repo detected: "detected" and Configure. Connected: green, and a press shows and hides the
  panel.

Review round (an independent review of the build; every finding fixed, new commits on top):

- MAJOR: the Services needs-you state was the whole part tinted; it is the amber dot alone, with
  data-needs, and the dot beats as an asking signal (three beats, again when the window has
  focus back, none under reduced motion; lib/windowMotion.ts). Starting, Restarting, Degraded,
  Fallback and Down keep their tint and word. Fallback's hover now says "Services: fallback".
- The title bar's outage gradient is removed (v8 draws none; plan D4).
- A group is at most 560 px and a part 280 px (v8 .jg, .jg-part), so a long name ellipsizes
  at the narrowest window instead of pushing the GitHub group out of the clipped header.
- Every change of state eases in place: a part's word is always there and opens or shuts with
  its last word (ui/Cap.tsx CapWord); the title bar's API parts shut in place (data-gone); an
  action eases in; a grey "not known yet" dot breathes four times, then rests (a progress
  signal). All on --m, which is 0ms under reduced motion.
- The GitHub group is keyed by its session, so a Configure dialog closes with its tab and can
  never save one session's settings into another's.
- A failed claude.ai or chatgpt.com Sign in says why on its part's hover, then reads again.
- The remote Restart menu carries aria-disabled while its tab re-attaches or is off (a new
  ui/RowMenu.tsx inert prop; held keeps the raised Restarting look).
- Closing the open tab opens its neighbour in the strip (right, else left), not the store's
  last session (stores/sessionStore.ts). A test renders the real Sidebar and TabBar from the same
  stores and compares their orders.
- Dead code from the build is gone (unused Cap props, button.cap, --shadow-fab, '.gh-fab-in').

Open points:

- Findings 10, 11 and 23 (sidebar) are left to lane SB.
- The outage gradient is gone, as v8 draws it; if the owner wants the tinted bar back, that is
  a word from the owner, not a mockup.
- Watchdog: v8 draws its part as a ring for "off" in the app's group. The build draws no part
  when no watcher is armed (the master switch off) and a ring when one is armed with every check
  muted. v8 does not say which "off" it means: the owner to confirm that no part at all is right
  when the master switch is off.
- The tips library, the guided training text and the README still say "the pill turns amber"
  for a helper that needs the user; it is the dot now. For the release's surface sweep.
- A provider switched on or off in Settings still adds or removes its title-bar group at once
  (v8 eases a whole group, .jg[data-gone]); only the parts are eased here.
- Closing the last session tab opens Ask Conductor when it is open, as the tab to its right.
- tests/e2e/github-panel.spec.ts and tests/e2e/footer-account-wrap.spec.ts were rewritten, but no
  CI job runs them and they cannot run on this PC: they are unexecuted until the integration
  owner runs them on the aggregate.
- The SSH address moved from the header row to the machine part's hover. This follows v8 and
  replaces the 2026-08-31 rule that showed it inline.
- The header's provider-name ratchet ceiling dropped from 6 to 5 (tests/wp1/provider-name-ceilings.json).
- The logs pane and partner strip keep their pr-12. It cleared the floating button, and the
  comments in those files still mention it.
- ADR-009: no IPC, preload, MCP, PTY argv, credential, updater or webPreferences path was
  touched, and no SSH statusline blast-radius file.
