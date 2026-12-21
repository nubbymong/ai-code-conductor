## 2026-12-21 -- REACH41 PR 6: where it stops, and this computer's address (2.1.3-beta.42, lane REACH41)

When a machine does not answer, the app now says how far its last try got, and it can tell a machine that answers a ping but not SSH
from one that answers nothing (Ping only). It also remembers the address this computer reached each machine from, and when the machine is
out and this computer's address towards it is no longer that one, it says Address changed, with both addresses and one thing it could be
(a firewall rule that allows only the old address, worded as POSSIBLE) on the Machines page's hover. The words are one module, two tables
(src/shared/machine-reach.ts: `REACH_WORDS`, keyed by a try's state, and `REACH_HINT_WORDS` for the address hint, which are not states and so cannot be keys of the first; `reachHover` and `reachChangedHover` join them), and no screen holds a word of its own (a source pin in machine-reach-hint-words.test.ts), so PR 7 changes them all in that one file.

### What was built (commits on feat/b41-reach-address, on PR 5's tip in the aggregate)

- The ping (src/main/host-ping.ts): arguments for each system first (Windows `-n 1 -w 3000`, Linux `-c 1 -W 3`, macOS `-c 1 -W 3000`; macOS's `-W` is
  milliseconds, so the old `-W 3` waited 3 ms), then ONE reader, `pingOnce(host, signal)`: true only when the output carries a reply's TTL
  (`ttl=` or `TTL=`, measured on each system in PR 1's facts), false when the ping ran and none did, null when nothing was decided (a host that is
  not a host, an IPv6 address, this computer's own loopback, no program, a process that could not start or was cut, output too long to read).
  IPv4 addresses and names only, by one rule on every system: Windows prints a reply from an IPv6 address with no TTL and macOS's ping takes no IPv6
  host, so an answer could not be told from a router's refusal there; a machine reached by IPv6 reads No answer where an IPv4 one could read Ping only
  (a known issue in app-knowledge). The PR 1 table agrees with the plan: the macOS wait in milliseconds (F24: `-W 3` was 3 ms) is the plan's `-W 3000`; nothing else differed.
  ping is started with `execFile` and a fixed argv, never a shell, the host through `isValidPingHost`, Windows' program from the system folder (`systemTool`).
- The owner (src/main/remote-helper/reach.ts): `ping`, `address` and `succeeded` are three optional hooks of `createReach`. The one ping and one read of this
  computer's address are asked for at an outage's first silent try (the address also at a refused one) and again after a change of this computer's network
  while the machine is out (the network-change extra try), never on a timed try (the night test: 12 hours of silence on two machines asks exactly one ping for
  each). A silent try whose ping was answered reads `ping`; a later timed silent try does not undo it, and a refused reading replaces it. A press that takes a machine out of Needs Check into an outage (the tries start again) begins a new outage as well: it is owed its one ping and one read (review round: it
  used to skip them, so a machine pressed after a refused sign-in and then silent said No answer with no ping and no hint). Both are cut when the
  outage ends, the last wait leaves, the machine is removed, the app quits or this computer sleeps, and an answer that comes late settles nothing. `succeeded`
  is told for every success (a look that listed, a link that came up, a Check that passed), whether or not the machine was out.
- This computer's address (src/main/remote-helper/reach-address.ts `addressToward`): a UDP socket connected to the machine's host and port, then the socket's own
  address, so a VPN or two cards give the address used TOWARDS that machine. Nothing is sent (no send, write or bind). A name is looked up once by the system
  resolver, an IPv6 zone is kept only where the system gave it and never read back, a failure of any kind is no address, and it waits on no timer of its own
  (the owner's signal cuts it). IPv6 is compared by its first 64 bits (src/shared/machine-reach.ts `sameAddress`): privacy addresses change the rest.
- The record (src/main/remote-helper/machines.ts): optional `seenFrom`, read strictly (`isIpAddressText`: an address of either family, at most 45 characters,
  no zone, no brackets; anything else drops that one field), written by `noteSeenFrom` after a success and only when it differs, kept by a Check, in this
  computer's own remote-machines.json only. The log line of a write names the machine and says the record keeps an address: never the address.
- The hint shows only while the machine is out as silent, refused or ping, an address is remembered, and this one differs. It does NOT show when none is
  remembered, the address is the same, this computer's address could not be read, the machine answered (a refused sign-in is an answer), the name was not found,
  or the machine is behind a jump host (its try reads `lost`, which is not one of the three). Each case has a test (reach-ping.test.ts). The gate on how (`machines()`) is proved by a case that starts silent, shows the hint, then reads a name not found, a lost link and a helper that did not run on a later try of the same
  outage and must hide it, then shows it again at the next silent try with no new read; it fails with the gate removed (a mutant, run in review).
- The window (shared/reach-view.ts, reach-push.ts, stores/reachStore.ts): the view's machine gains `changed: { was, now }`, read strictly (two address texts, or the whole view
  is refused, as for `how`). The Machines page's card (components/machines/Cards.tsx `RemoteCard`) reads it and shows, in a row under the state, how far the last try got
  (`machine-reach-how`) and Address changed (`machine-address-changed`, the page's own StateTag, so the screen's counted elements do not rise: Cards.tsx stays at 6 in
  NOT_YET), its hover holding both addresses and the possible cause. The tab's notice (utils/reachToast.ts) and the left-running card (RemoteResumableSection.tsx) say only
  the hover words (No answer, a middle dot, Address changed), never an address.
- The Machines page's card state follows the owner while it lists the machine (review round; machines/model.ts `remoteState`, `inContext`, `contextCounts`, read from `MachinesPage`): a machine the owner says is out
  (`reconnecting`, `unreachable`) reads Not reachable (the page's word until PR 7), one it is trying now reads Checking, and its context (and the contexts' counts) follow its settled state. A try that runs now
  moves a card out of its context only when the owner's reading says the machine is out (it carries `how`, the last try's word: an out machine always has one); the owner also says Checking for a machine that answers
  (a new card, the focus refresh, a card press, start-up, the one-second hold), and that one settles by its record, as a Check that runs does, so it keeps its context and its count. The bar's Check closes only
  for the user's own Check (`remote.checking`), never for the owner's tries. Before, a machine that passed a Check and then went silent (the case #810 reported) read Reachable in green with No answer and Address changed under it while the tab said
  Unreachable. The row (`machine-reach-row`) is drawn only on a card that reads Not reachable or Checking. `needs-check` is NOT taken from the owner: its reasons (a refused sign-in, a changed host key) have no
  words yet (REACH_WORDS says none, and the bar's Needs Check line names the record's reason, which would be a wrong one), so a machine the owner stopped for such a reason still reads what its record says on
  the page until the words sweep in PR 7. The Services card keeps its own reading (it is not one of the five places).
- A press on a card that already waits (reach-cards.ts `press`): it now waits again with `pressed` every time, so a card whose look the 10 s rule deferred looks at
  once (before, it made no look until the 10 s were over). Two fake-clock tests, red first. The sentence in PR 5's fragment "A press on a card still looks now" is true.
- Facts F25 (the app's own `pingOnce` on each case) and F26 (`addressToward`: the runner's own address, loopbacks, documentation addresses, a name, a name that does not exist)
  join F24 in the four host-facts legs' ping step (tests/live/remote-ping-facts.live.ts, remote-host-facts.mjs): the runner's own addresses only, in a throwaway runner's journal.
- Surfaces: the changelog entry (and CHANGELOG.md), the Feature Guide (the remote-sessions and Machines sections, and two known issues: a machine behind a jump host can read
  Unreachable with no detail and its Address changed may be missing; a machine reached by IPv6 says No answer where an IPv4 one could say Ping only), docs/USER_GUIDE.md (the Machines
  page), the Remote Resumable tip. README, the guided tour and the Feature Guide cards say nothing this changes. PR 7 still sweeps the words that name the group and Not reachable.
- Tests: host-ping (the arguments), host-ping-answer (the one answer on each system's measured text), machine-reach-address (the address helpers), reach-ping (the owner's ping and
  address, the hint's six cases, `succeeded`), reach-address (the socket reader on faked dgram and dns), machine-seen-from (the record), reach-push-changed (the view and its reader),
  machine-reach-hint-words (the one table, and a source pin that the screens hold none of its words), machines-reach-hint, reach-address-hover and remote-resumable-cards (the screens),
  reach-wiring-address (what index.ts makes of the two deps), reach-no-hooks-no-process (a remote helper plugged in without the two deps starts no process, resolves no name and opens no socket, with spies on child_process, dns and dgram, and only the app's own wiring imports the two modules), reach-cards (the press). No test starts a ping, resolves a name or opens a socket: the two modules are reached only through deps the tests give as fakes, or not at all. (An earlier tip of this branch imported them from `index.ts`, so tests that plugged the remote helper in and let a try read silent or a success reach a record DID resolve names and start `ping` on the machine that ran them; that was found in review and is mended. After the mend, 78 test files that plug the remote helper in or register its handlers were run with the two modules replaced by a recorder: zero calls.)

### What moved since the plan

`host-ping.ts` now exports `pingOnce`, `pingAnswer`, `pingProgram`; `isValidPingHost` and the arguments kept their places. The plan's `reach.ts` could not import `host-ping` (the owner is
held to `node:`, shared and its own folder), so the owner gets `ping` and `address` through its deps. Review round: `index.ts` does not import `host-ping` or `reach-address` either; the remote helper has two optional deps, `reachPing` and `reachAddress`, which only the app's own wiring (ipc/remote-machines-handlers.ts) gives (`pingOnce`, `addressToward`). Without them the owner has no ping, no address read and no `succeeded`. `succeeded` is a third dep because the record's
address is written on a success, not on a failure. `reach.ts linked()` tells `succeeded` before it looks for an entry, so a Check on a machine nothing waits for still remembers the
address. The hint on the Machines page is the page's own StateTag (the plan's separate span would have raised Cards.tsx's count of elements). The tab's and card's hover join the words with a middle dot.

### ADR-009 note

The adversarial pass is HELD for the release candidate. Touches (file and function): src/main/host-ping.ts (`pingOnce`, `isValidPingHost`, `pingProgram`, `buildPingArgs`: the one process this
change starts, `execFile` with a fixed argv, no shell, the host the last argument); src/main/remote-helper/reach-address.ts (`addressToward`: a name lookup and a UDP socket that sends nothing);
src/main/remote-helper/machines.ts (`readRecord`'s `seenFrom`, `noteSeenFrom`, `withConnectOf`); src/main/remote-helper/reach.ts (`askAround`, `endAround`, `missed`, `onFire`, `machines()`,
`linked`, the three hooks); src/main/remote-helper/index.ts (`remoteReach`'s `ping`, `address`, `succeeded`, made only from the deps `reachPing` and `reachAddress`) and src/main/ipc/remote-machines-handlers.ts (the one place that imports `pingOnce` and `addressToward` and hands them over); src/shared/reach-view.ts (`readReachView`, `readChanged`: the push gains
`changed`, and `how` can now read `ping`) and src/main/remote-helper/reach-push.ts (`work`); the window's reach store and the three places that draw it. The addresses reach the app's
own window only (the channel remote:reach, a view the main window reads), this computer's own record, and nothing else: no log line, no machine, no command.

What an attacker should try: a machine record whose host is an option (`-oProxyCommand=...`), a shell word, a name with a space, a newline, a percent or a scope, one of 256 characters, or a
number form of loopback (the ping and the address read must refuse or ignore it, and never start a shell); a name that resolves somewhere else (a different address, a link-local one with a zone,
loopback): the address read connects a UDP socket there and sends nothing, so no packet may leave towards it; an IPv6 or scoped address as a host; a saved record whose `seenFrom` is long,
holds a zone, brackets, a newline, markup or a non-string (it must drop that field and keep the record, and the view must never carry it); a push forged in the window's direction (the view's
`how` outside the closed list, `changed` with a name, a zone, markup or a missing half must make the whole view refused); a ping whose output is huge or has a TTL in the wrong place; an
abort or a sleep in the middle of a ping or an address read (nothing late may settle an outage that has ended); a machine that is up and answering all day (the record must be written once, not
on every look); the log (no line may carry an address, which the tests check on the owner's and the record's lines).

### What is left

PR 7: the Left running group as approved (its name, Ready, Open, Continue, Try now, Next try), Not reachable becoming Unreachable on the Machines page and everywhere that shares the word, and
the rest of the surface sweep that names the group. WAIT42 PR 8 builds on PR 5's seam, unchanged by this PR. Not built here, by the plan: any other use of the ping (it is one echo after a
failed try, never a timer), a ping for IPv6 hosts, a hint for a machine behind a jump host.
