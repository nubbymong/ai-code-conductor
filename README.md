<p align="center"><img src="docs/screenshots/brand-icon.png" alt="" width="72"></p>

<h1 align="center">AI Dev Conductor</h1>

<p align="center"><b>All your Claude Code and Codex sessions in one window.</b><br>See which one needs you, which account it runs on and what it costs.</p>

<p align="center"><a href="../../releases/latest"><b>Download</b></a> for Windows, macOS (Apple Silicon) and Linux (experimental). Free and open source.</p>

<img src="docs/screenshots/guide-window.png" alt="The app with five sessions: one is working; the open one has asked a question and waits, its card and tab marked amber, its status line and the usage of your accounts along the bottom">

## Know which session needs you

<img align="right" src="docs/screenshots/guide-session-cards.png" alt="Three session cards in the sidebar: one with an amber bell, one idle, one working, each with where it runs, and the context bar, account and model where it has them" width="300">

Every session has a card. The mark at its top right says what it is doing:

- a bell: it is waiting for you
- a circle: idle
- a green arrow: working

The card also shows how full the context is, the account and the model.

<br clear="right">

## Every account, side by side

Use several Claude and Codex accounts, each with its own sign-in. See how much of its week each has used and when it resets, and move a running session to another account with its conversation. On a Mac, Claude Code uses one account.

<img src="docs/screenshots/guide-accounts.png" alt="Account cards on the Accounts page: the share of the week each Claude Code and Codex account has used and, for those in use, the hours to its reset and its sessions">

## See what it costs

What your sessions would cost at API prices, by day, model, account and saved config. Claude Code and Codex together.

<img src="docs/screenshots/guide-tokenomics.png" alt="The Tokenomics page: cost to date, the last seven days and cache efficiency, a chart of cost over time, a breakdown by model and the configs that cost the most">

## Review by pointing at it

Your agent puts a mockup, a plan or your real site on the Agent Canvas. You click the part you mean, write a note, and approve it or send it back. The agent gets each note with the part it belongs to.

<img src="docs/screenshots/guide-canvas.png" alt="The Agent Canvas: a page Claude made with one part picked and a note being written for it, the earlier review beside it, and Approve or Reject below">

## Work on other machines

Run sessions on your Linux, Mac and Windows machines over SSH. Sessions there are **Persistent** by default: where the machine allows it, a session keeps working when you close the app or lose the connection, and the app reconnects by itself.

<p align="center"><img src="docs/screenshots/guide-kept-running.png" alt="The Close the app dialog: six running sessions, five on this computer and one on the machine studio, ticked as kept" width="540"></p>

## Also in the app

- **Sessions come back**: close with Keep running, press Resume later, and each is in its conversation
- **Transcripts**: search your past conversations and pick one up again
- **Command buttons**: your own prompts and commands, one click
- **Second opinion**: Claude reviews Codex's work, or the other way round
- **Browser**: your dev server in the session's tab; the agent checks it in its own Chrome or Edge
- **Rate limits**: the app can wait one out and send the retry
- **GitHub**: pull request, checks and reviews for a session on this computer

[Every feature in detail](docs/features.md)

## Get started

1. **[Download](../../releases/latest)** the installer and run it. The file still has the old name, AI Code Conductor.
2. **Set it up.** The app helps you install Claude Code or Codex if you have neither, and sign in.
3. **Start a session.** Pick a folder, and go.

It runs on:

- **Windows** 10 or 11
- **macOS** 13 or later, on Apple Silicon
- **Linux** x64, experimental: Ubuntu 24.04, Fedora 40, Rocky 10 or later

Install **Node.js** 22 or later too: Claude Code's context bar and Codex's bell need it.

[Requirements, checksums and removing the app](docs/features.md#getting-started)

## Your data

- The app has **no telemetry** of its own.
- It runs the **official** Claude Code and Codex on your own sign-ins.
- Passwords you save are **encrypted** with your system's own key store. A Linux computer may have none: the app tells you before it saves one.
- The Windows installer and the Mac app are **signed**, and every download has a checksum.

[Privacy](PRIVACY.md) · [Security](SECURITY.md) · [What the app connects to](docs/features.md#security--privacy)

## More

[User Guide](docs/USER_GUIDE.md) · [What's new](CHANGELOG.md) · [Report a problem](../../issues) · [Contribute](CONTRIBUTING.md)

<p>
  <a href="../../releases"><img src="https://img.shields.io/github/v/release/nubbymong/ai-code-conductor?label=release&color=2F9BFF&labelColor=313244" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2F9BFF?labelColor=313244" alt="MIT license"></a>
  <a href="https://www.bestpractices.dev/projects/18033"><img src="https://www.bestpractices.dev/projects/18033/badge" alt="OpenSSF Best Practices"></a>
</p>

<sub>Formerly AI Code Conductor, and before that Claude Command Center. Independent and community-built, under the [MIT license](LICENSE). Claude and Claude Code are trademarks of Anthropic, PBC. OpenAI and Codex are trademarks of OpenAI. AI Dev Conductor is not affiliated with or endorsed by either. [Trademarks](docs/features.md#trademarks)</sub>
