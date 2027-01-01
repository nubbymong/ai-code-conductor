# Security Policy

This policy covers AI Dev Conductor. Its repository and its installer files
still carry the earlier name, AI Code Conductor.

## Reporting a Vulnerability

Report privately via [GitHub Security Advisories](../../security/advisories/new). Private
reporting is enabled on this repository, so that link works for anyone — you do not need
write access.

**Do not open a public issue, and do not describe the finding in a pull request, commit
message, or any other file in the repository.** See [Embargo](#embargo) for why that list
is longer than it looks.

If GitHub advisories are unreachable for you, open a public issue containing **only** the
words "security report, requesting a private channel" and no detail, and a maintainer will
open the advisory and invite you to it.

### What to include

A repro is worth more than a description. Ideally: affected version and platform, the
exact input or sequence, what you expected, what happened, and what an attacker gains.
If you have a patch, hold it until the advisory exists — see [Embargo](#embargo).

### What to expect

This is a small project. These are honest targets, not a service commitment:

| Stage | Target |
| --- | --- |
| Acknowledgement | 7 days |
| Triage and severity assessment | 14 days |
| Fix, or a written plan and timeline | case by case, communicated at triage |
| Public disclosure | when the fix ships, or 90 days after the report, whichever is first |

If the 90-day window expires without a fix, we will publish the advisory anyway with the
current status. You are welcome to disclose after that window; we would appreciate a
heads-up first. If something is already being actively exploited, say so and we will drop
everything.

We credit reporters in the advisory by default. Tell us if you would rather not be named.

### Safe harbour

We will not pursue or support legal action against research conducted in good faith under
this policy: testing against **your own installation**, stopping once you have
demonstrated the issue, not accessing or exfiltrating anyone else's data, and not
degrading anyone else's service. Nothing here authorises testing against third parties —
Anthropic's services, Microsoft's, or anyone's — and this policy cannot grant permission
that is not ours to give.

## Supported versions

Security fixes land on the current release line only. The channel model is described in
`docs/versioning.md` and `AGENTS.md`.

| Version | Supported |
| --- | --- |
| Latest stable release | Yes |
| Current beta / rc | Yes |
| Anything older | No — upgrade |

There are no long-term-support branches. The app tells you when a new version is
out and downloads it when you choose to install it. On Windows Setup then opens,
on a Mac you drag the app to Applications, and on Linux the new version starts
by itself.

## Embargo

**A finding stays out of every issue, pull request, commit message, branch name
and file of this repository until its fix has shipped.** Anything that gets
pushed is publication, and that includes the running log in `CONTEXT.d/`, the
ADRs and the changelog.

The fix is made in the private fork GitHub attaches to the advisory, never in a
branch here. You do not need to be the repository owner to start: any GitHub
account can file the report and get that fork. The public record (the log entry,
the changelog line and the advisory) is written once the fix is out, all
together.

Contributors:
[`docs/security-embargo-runbook.md`](docs/security-embargo-runbook.md) is the
step-by-step procedure. Read it before you write a finding down anywhere.

## Scope

The following are in scope:

- **Update and installer integrity** — the in-app updater downloads and launches
  installers. This ships code to a user's machine and is the highest-consequence surface
  in the product. (The updater checks each download against the SHA-256 digest in the
  release's `CHECKSUMS.txt` and refuses it on a mismatch or a missing entry. That file
  is published with the release and is not itself signed, so the check catches a
  corrupted download or an installer replaced on its own, not a release whose files were
  all replaced. Reports are welcome, but that limit is already known.)
- **Credential storage and handling** — OS credential store usage, and any place a token
  or secret is written to disk or handed to a child process
- **Account isolation** — a session or review signing in as a different Claude or Codex
  account than the one chosen, or one Codex account's sign-in folder reaching another's
- **IPC message handling** between main, preload, and renderer
- **PTY input and command injection** — argument construction for spawned shells
- **Prompt injection leading to command execution** — the app runs an agent that acts on
  untrusted repository content and can spawn shells. Anything that turns content a user
  merely *opened* into a command the machine *ran* is in scope, and is the threat class we
  most want reports about.
- **MCP server access control** — the loopback Conductor server, its auth token, and the
  tools it exposes. Some exposed tooling executes code by design (browser evaluation via
  the vision tools); the boundary under test is *authentication and authorisation of that
  tooling*, not its existence.
- **A malicious or compromised MCP server** of yours that reaches the app, or another
  account, through a session the app starts
- **SSH session handling**, including data a remote host can send back to the app
- **Local file access outside intended directories** — path traversal, symlink handling
- **Privilege boundaries between local user accounts** on a shared machine

## Out of scope

- Issues in Claude Code CLI itself — report to [Anthropic](https://github.com/anthropics/claude-code)
- Issues in the Codex CLI itself — report to [OpenAI](https://github.com/openai/codex)
- Issues in Electron, Node, or Chromium — report upstream
- Social engineering
- Attacks requiring physical access to an unlocked machine. Where the computer has a key
  store, credentials are bound to it; an attacker at the keyboard of an unlocked session has
  already won.
- Anything requiring the user to already be running attacker-controlled code under their
  own account
- Missing hardening with no demonstrated impact (absent headers, version disclosure, and
  similar) unless you can show what it buys an attacker

## Security posture

These are the properties the project is *built for*. They are stated as posture, not as
guarantees, because the difference matters: an unqualified guarantee tells a reporter a
boundary is already covered, so they stop looking — which is exactly where bugs
accumulate. Where a property is conditional, it says so.

- **No telemetry.** The app sends no analytics or tracking data.
- **Local storage.** Config, logs, and session state stay on your computer and, for a machine
  you add, almost all in the app's own folder there. The addresses the app connects to are
  listed in [PRIVACY.md](PRIVACY.md#every-network-request-the-app-makes).
- **Renderer sandboxing — enforced.** Application windows run with
  `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. All
  renderer↔main communication crosses a typed preload bridge. On Linux, the engine's own
  process sandbox also needs user namespaces for normal users. Where the system turns them
  off, as Ubuntu 24.04 does as installed, the AppImage starts without it.
- **Credential storage — the OS credential store for the credentials the app owns.** Provider
  sign-ins are not among them: Claude Code and Codex keep their own, in a file in the
  account's own folder, except that on a Mac Claude Code keeps its own in the Keychain. This
  is *not* a claim that no secret is ever on disk: the app also mints local secrets (for
  example the loopback MCP token) that are persisted in the resources directory and passed
  to child processes, because a spawned session has to be able to read them. Those are
  local-trust values rather than account credentials, and they are only as protected as the
  user's own file permissions. The built-in browser keeps its sign-ins encrypted with this
  computer's own key store. A Linux computer with no key store has none to use: there a
  saved password, a GitHub sign-in or a protected note is encrypted with a fixed key, which
  the app says before it saves one, and the built-in browser's sign-ins with a key built
  into the browser engine.
- **IPC: one typed bridge.** The windows reach the main process only through a typed preload
  bridge. What is checked in the main process, and how, differs from channel to channel:
  with a schema on some, by hand on others. Every channel, and data that arrives over other
  paths, is in scope for reports.
- **Code execution — no `eval` of remote content, but some tooling executes code by
  design.** The app loads no remote scripts and does not `eval` untrusted input.
  Separately and intentionally, the vision MCP tools evaluate JavaScript in the controlled
  browser instance; that capability sits behind the MCP token. A bypass of that
  authentication is a vulnerability. The capability itself is a feature.

## How we find these ourselves

So contributors know what bar applies, and reporters know what has already been swept:

- **CodeQL** — static analysis on push and on a schedule. Dismissing an alert is itself a
  security decision and is reviewed like a code change.
- **Dependabot** — dependency alerts, with transitive fixes pinned through the `overrides`
  block in `package.json`.
- **Adversarial review** (ADR-009) — security-sensitive changes get an independent
  multi-agent pass that tries to break them before merge, instead of an author re-reading
  their own diff. The path table deciding when it applies lives in
  `.claude/skills/adversarial-review/SKILL.md` and is derived from the Scope section
  above, so this document and that gate stay in step.
