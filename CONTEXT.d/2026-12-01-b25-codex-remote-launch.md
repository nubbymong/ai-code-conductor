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
