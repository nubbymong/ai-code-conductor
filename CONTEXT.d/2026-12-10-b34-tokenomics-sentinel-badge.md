## 2026-12-10 -- beta.34 lane TK: the Tokenomics header's leftover Sentinel sentence, and Tokenomics' honest scope

Lane base 2a2f9405f (the beta.34 integration branch), branch fix/b34-tokenomics-sentinel-badge.
The owner, 2026-12-10, asked to get rid of the sentence in the Tokenomics header and to review
Tokenomics for the helper and multi-machine design. The review (verified) found the sentence is
one stored Sentinel finding from June 2026 (Claude Code 2.1.177, severity info, tagged
tokenomics), written by the analysis before the July 2026 severe-breaking-only rebuild. The
rebuild hid such findings from the panel and the title-bar dot (findingReachesUser drops info)
but nothing ever closed them, and the page badge kept the old filter (open + compat + page tag)
and printed the finding's own sentence. This lane does the small, honest-scope part; the large
part (remote usage through the helper, a machine dimension, cost by account, review usage in
the index, attribution and config matching by machine) is planned for beta.35 and not started.

### What changed, in commit order

1. `fix(sentinel)` 81811d731 (B1): at state load, every open analysis finding (of either assistant's update) the
   panel does not list (its own gate, findingReachesUser with no context, as the panel and the
   dot call it) of the two shapes only the old analysis made (severity info, or a page tag with
   no surface) is DISMISSED, never dropped: a kept finding stands for any later one with the
   same quote (analysisFindingKey), so none comes back. One repair for a beta's state file and a
   stable upgrader's alike (the same file, sentinel/sentinel-state.json). Only their status
   changes; the file is written, and the count logged once by initSentinel, only when one was
   closed, so every later load writes and logs nothing. Today's analysis raises severity high
   with a surface and no page tag, so no current finding has either shape; a page-tagged old
   finding the panel does list (warn, reaching) stays open. Tests: tests/unit/sentinel-state.test.ts
   (a fixture of the real file's shape: 16 old findings, 14 info and 2 warn hidden by the
   managed-only and model-env rules, beside a reachable breaking change, an update finding of
   the other assistant, model notices, and the user's own muted and dismissed ones; two loads),
   tests/unit/main/sentinel-leftover-log.test.ts (the real start, the log once).
2. `fix(sentinel)` 10461e7d0 (B2, B3): the page badges are REMOVED, not re-driven. Decision and
   why: today's analysis tags no page. Its findings carry one of four surfaces (session launch,
   terminal embedding, the status line hook or session files, config and account files), which
   are session contracts, not the Tokenomics, Logs or Conductor MCP pages, so a surface-to-page
   map would be a guess and would alarm a page the change does not touch (the class of false
   alarm this lane removes). The only producer that still tags a page is the minimum-version
   backstop (sentinel-version.ts), and the manifest holds no high minimum-version entry. The
   title-bar Sentinel part is on every page and opens the panel, where the sentence and Mute
   live, so a page badge only repeated it. CompatBadge.tsx goes with its three mounts and its
   two test stubs; no dead component is left. Tests: tests/unit/renderer/tokenomics-header.test.tsx,
   global-logs-view.test.tsx, conductor-mcp-page.test.ts (Sentinel on, a leftover and a reachable
   page-tagged breaking finding in the store: no header names either).
3. `fix(tokenomics)` adf5154ce (TK3): the header's context reads "This computer", then the
   life-to-date cost once the figures are in (tk-labels.ts tkHeaderContext); nothing while off.
   A state, never a sentence (#565). Machines that could not be read come with TK1 (beta.35).
4. `docs(knowledge)` 045eda2cc (TK3): the Feature Guide said SSH sessions are listed as Not
   recorded; a session on another machine is not in the index at all. It now says Tokenomics
   counts this computer only, as its header says. The tip no longer says "every session".
5. `fix(tokenomics)` a2f79ea96 (TK7): the attribution checks its memo first (the same transcript
   path under the same profiles root names the same profile, so a repeat status line report
   resolves no path; its account is still asked, so a relink is followed), and the root's real
   path is kept per resolver and root, so the live usage recorder, which shares main's resolver
   (src/main/index.ts profileFolders.realRoot), makes no synchronous real-path call either. A root
   that does not resolve is asked again; a changed root is resolved afresh. Done in
   tk-attribution.ts alone, so src/main/index.ts is untouched.
6. `fix(tokenomics)` 9668f7774 (TK9): Settings, General, Tokenomics is the switch, "Leave out of
   figures" with the accounts, and the states No accounts yet and Off. The page's notices are
   states: "2 transcripts not read", "No price yet: <models> (<tokens>)", the account sort's
   progress alone, "Reading every transcript again"; the off panel is "Tokenomics is off" and
   Turn on. The explanations moved to the Feature Guide (a transcript not read is missing from
   the figures is new there). The Rescan tooltip and confirm went in the review round (10).
7. `docs(changelog)` b04d55f54: one line in the 2.1.3-beta.34 entry; CHANGELOG.md regenerated.
8. `test(sentinel)` 170eb9b30: the B1 fixture's update line named the other assistant's home variable, which
   the WP1 manifest reads as predicate P04 and so drifted the state test's disposition (the gate
   went red locally: PREDICATE DRIFT ledger=[P13] now=[P04,P13]); the line names an archive
   folder now and the gate is green. The ledger and manifest are untouched.
9. `test(tokenomics)` 42e19bd5d: the settings and Rescan states are pinned by their words (a
   test that compared them with the component's own constants let a sentence back in).
10. `fix(tokenomics)` 8dbe75e74 (review round, TK9): the Rescan button's tooltip was still a sentence
    and its confirm a question with two explanations. The tooltip is "Read every transcript again"
    and the confirm is the question alone, "Read every transcript again?" (tk-labels.ts
    TK_RESCAN_TIP, TK_RESCAN_CONFIRM), both pinned by their words in
    tests/unit/renderer/tokenomics-optional-service.test.tsx.
11. `docs(knowledge)` 722427d40: the Feature Guide now carries what the confirm said (Rescan can take
    a while on a large history and uses disk and processor time while it runs), beside what it
    already said (asks first, removes nothing, does not double the totals); pinned in
    tests/unit/shared/app-knowledge.test.ts.
12. `test(sentinel)` 9809d60ba (review round, B1): the sweep keeps no marker and is safe because no
    finding today's analysis returns has a leftover's shape. A test now runs a Claude Code and a
    Codex reply through parseAnalysisReply, with two changes the panel hides for their text alone
    (managed settings, a model-redirect variable): each is severity high with a surface and no
    page tag, none is a leftover, and a load closes none. Its doc comment now says the file is
    written as the load read it (what the load fills in for an older file goes with it).

### Proof

Typecheck green. Every touched test and every test importing a changed file (91 files; 2
host-quarantined, run by CI) plus the WP1 gate and traceability: green. CI's repo-wide guards
over the same files: GUARDS GREEN. Mutants on a green baseline, each red: 23 of 23 (B1 6, B2 and B3 3, TK3 3, TK7 3, TK9 8), each on its own test file, the tree clean after.
Review round: 5 more mutants, each red on its own test file, the tree clean after: the sweep with
no shape check (returns true), the Codex parser making severity info, the old long Rescan
question, the old tooltip sentence, and the Feature Guide without its Rescan cost.

### Open points

- The same wrong claim (SSH sessions read Not recorded) is in docs/USER_GUIDE.md and README.md
  (the Tokenomics paragraph); not this lane's files, left alone on purpose. For the release's
  user-facing sweep: take "SSH sessions" out of both lists of what reads Not recorded and add that
  Tokenomics counts this computer only. The app-knowledge MP10 pin matches only the "with one
  exception" phrase of the guide, so it stays green after that edit.
- TK1, TK2, TK4, TK5, TK6, TK8 for beta.35 as planned; the verify pass adds: a per-machine own
  sign-in key before remote usage, a protocol amendment for remote usage rows (raw lines parsed
  in the app), the machine record's id as the machine key, and an "App runs" kind for every
  model call the app makes (Sentinel analysis, Insights synthesis, reviews).

### ADR-009 notes for planning #320 (betas skip the pass)

Nothing on the ADR-009 list is touched: no IPC or preload channel, no MCP server code, no PTY
argv, no credential or keychain code, no updater path, no webPreferences, no dependency. Nearest:
src/main/sentinel/sentinel-state.ts writes the app's own Sentinel state file at load (the
existing atomic write, only when a leftover was closed; status changes only), and
src/renderer/components/ConductorMcpPage.tsx (the renderer page; one badge mount removed, the
server untouched). src/main/tokenomics/tk-attribution.ts keeps a real path in memory per
resolver; it reads nothing new. Adoption and migration are not touched (#520).
