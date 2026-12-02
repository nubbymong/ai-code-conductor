## 2026-12-01 -- Codex sessions on a Linux machine through the session helper (plan phase 2)

aicc_planning#481, for 2.1.3-beta.25 (the remote helper plan, phase 2: Codex launch through the
helper). Owner approved the plan's scope on 2026-12-01.

- **The launch.** The Codex package has a remote launch beside Claude Code's
  (`providers/codex/remote-launch.ts`, a ProviderRemoteLaunch). Its program is where the machine's
  last Check found Codex (the login shell's `-il` lookup), refused when none was found, its
  version did not read, or it is older than the oldest this app runs. Its arguments are the launch
  on this computer's less its Windows shapes, from the same code: the leading flags, the
  conductor server's tail and the daemon switch moved unchanged out of `spawn.ts` into
  `session-flags.ts` (spawn.ts and held-tool-launch.ts re-export them). The `conductor` server is
  the helper's relay, as for a held session here. The hooks run the helper's hook mode by its path
  alone, its store and session in the CLI's environment (`helperHookCommandFromEnv`), so the
  command is one text per helper copy and Codex's one review of it holds across tabs. The session
  writes one file, `codex-launch.json`, naming those commands, so a Check keeps the helper copy a
  kept Codex session runs (the earlier-copies sweep reads a session's folder for it).
- **Never the old SSH path (decided Q1).** The provider's remote launch says `helperOnly`; the
  route (`remote-helper/route.ts`) then answers `nothing` with a step (HELPER_ONLY_STEP) wherever a
  Claude Code tab would take the usual path, and `remoteHelperPty` answers every Codex SSH tab
  (also with no deps plugged in). The SSH branch's refusal before the helper is gone; one line
  after it fails closed should a Codex tab ever come back unanswered. A Codex tab's own session
  never runs under tmux, so its own tmux standing is not asked (its config's is), and a restored
  unmarked Codex tab names no tmux config.
- **The three refusals.** `session.ssh` is supported for Codex, now backed by a provider's
  `remoteLaunch.launch` (no longer the old path's configureRemoteSettings). pty:spawn prepares
  nothing of this computer's Codex for an SSH spawn (no lease, realm or executable), and the
  accounts service refuses to prepare a remote session of a helper-only provider. The session
  dialog offers SSH and SSH Persistent for Codex and says how it runs there; an SSH Codex config
  saves no account of this computer and the tab's launch resolves none.
- **Conversation.** The provider reads Codex's conversation id from the tab's hook events
  (`conversationOf`, the keep-list is the kind and `session_id` for now); core keeps the newest per
  tab across a Restart and forgets it at close, and the next launch is `codex resume <id>`; a
  reconnect with none known is `codex resume --last`, as Claude Code's is `--continue`.
- **Seams.** No `accounts()` on the Codex remote launch: a Codex tab runs on the machine's own
  sign-in, and a launch naming an account's folder or a sign-in is refused (phase 4 adds both).
  No status line, account field, Watchdog, clipboard stand-in or reviews from it (phases 3 to 5);
  app-knowledge's known issue "Codex on another machine (preview)" names each.
- **Proof.** Unit: the route against every reason, the argv against the real local builder, a host
  read cannot change the launch, the spawn path end to end on a fake host. CI: the device check
  gains a Codex tab on the fake CLI (dispatch-only remote-helper-e2e); not run on this PC.

### Review fix round 1

- **Account chip.** A session on another machine names no account of this computer
  (`sessionProviderAccount` with `sessionType: 'ssh'`): the strip's and the sidebar card's chip,
  the footer's identity pills and the strip's per-token line no longer fall back to this
  computer's default Codex account for a Codex tab that runs on its machine's own sign-in.
- **Hook kinds.** A remote launch may name its CLI's hook kinds (`RemoteLaunch.hookKinds`); Codex
  names its six, so the holder takes them (`term.launch` `hookKinds`, to a holder that offers
  `status`) and the tab's connections report them. Codex's PermissionRequest now reaches the app
  and raises the attention mark, as for a Codex session here.
- **Conversation across an app restart.** Main writes the conversation a remote Codex tab is on
  (with its folder there) into each save (`remoteTabResumeTarget`, beside the local kept one), and
  the restored tab's spawn hands it back as `resume`: a kept session gone on the host, or a plain
  SSH tab, starts with `codex resume <id>`; its id is checked again before it reaches argv.
- **Codex-only machines.** A machine's Check passes with either assistant found; Claude Code's
  remote launch refuses a machine whose Check found no Claude Code (it was started at a guessed
  path), so a Claude Code tab there says to install it, as a Codex tab does for Codex.
- **Restore.** A restored unmarked Codex SSH Persistent tab is left out of the tmux liveness probe
  (it never ran on tmux), as it was already left out of the restored tmux configs.
- **Text.** The tips library, the Feature Guide cards, the onboarding notes, the guided tour, the
  2.1.1 showcase page, the user guide and the README say where Codex runs now; the driver's own
  note names the CLI (`RemoteLaunchPlan.name`) and offers no usual SSH path for a helper-only tab.
- **Tidying.** pty:spawn's local Codex block lost its dead SSH conditions; the session dialog hands
  on no launch confirmation for a Codex config on another machine; `remoteLaunchOf`'s last
  parameter is `launchAs`; the built-in tools' group switch rule is one pure module
  (`conductor-tools-groups.ts`) read here and by the remote launch.

### Review fix round 2

- **Restart and pick a conversation on another machine.** It is honoured: the renderer marks the
  pick for an SSH session when it is asked for outright, and core hands it to the provider
  (`RemoteLaunchOptions.pickConversation`), so Codex starts as `codex resume` alone and shows its
  own list there, never the conversation the tab was on. A Codex tab the session helper keeps
  (SSH Persistent) has no pick item: its Restart opens again the session its machine keeps, and
  nothing new starts. Claude Code tabs over SSH are still never marked.
- **A restored tab whose first start starts nothing.** Core keeps the conversation a restored tab
  was saved on from that first start, before routing (the switch off, a machine not checked, the
  helper not plugged in, and the rest), so the next save writes it again and the Restart that
  follows a fix carries on with it.
- **Text.** app-knowledge says the first Codex session on a machine, and the first after an app
  update brings a new session helper there, opens on Codex's own Hooks need review screen (the
  hook command names the helper's per-build folder, and Codex trusts a hook by its exact command),
  what is lost without that trust, and that the pick opens Codex's own list there. The sentence
  about a Claude Code tab on a Codex-only machine now says what happens: the usual SSH path, or,
  for a tab the helper keeps, nothing starts and it says to install Claude Code there.
- **For phase 3.** Whether the Codex hook command should name a helper path that does not change
  with each helper build, so the hooks review on a machine survives app updates.
- **Live check.** The device check's manual branch matches the Check's new failure wording.

### Review fix round 3 (CI guards)

The final review ran the repo-wide guard tests the earlier green runs had left out; three failed.

- **Retired-tab sweep.** The source sweep refuses the words "Codex tab" anywhere under `src`
  (they once named the retired Settings tab). The comments and the two refusal messages this
  work added now say "Codex session"; the messages are pinned word for word in the remote launch
  test.
- **Provider-name ratchet.** The restore no longer compares a tab's provider with a name: the
  renderer provider descriptor says whether its sessions on another machine run through the
  session helper only (`remoteHelperOnly`, set on Codex's), and `session-persistence.ts` asks the
  registry. The conformance suite holds it to the main package's `remoteLaunch.helperOnly`, so the
  two answers cannot drift. The session dialog's ceiling follows its count down to 17; the total
  is 266.
- **Feature Guide pin.** The Codex-alone session options card is pinned to its new sentence (this
  computer, or a Linux machine through the session helper), and "this computer only" is checked
  gone from it.
- **Process.** Every round from here runs the guard batch (sweeps, ratchets, WP1 gates, Feature
  Guide and tips checks) before it commits, not only the tests it touched.
