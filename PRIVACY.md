# Privacy Policy

**AI Dev Conductor** (the "app")

Last updated: 30 December 2026

## The short version

The app collects nothing about you and sends nothing to its developer. There is
no analytics, no telemetry, no crash reporting, and no account with us — there
is no "us" to send anything to. The files the app creates are on your computer
and, for a machine you add, on that machine, nearly all of them in the app's own
folder there (`.aicc` in its home folder, or `aicc` in local application data on a
Windows machine). The network requests it makes are listed below: they go to
services you use, to pages you or a session open, to public pages and lists the
app reads, and to machines you added.

It does handle some personal information locally, because it has to in order to
show you which account you are signed in as. Exactly what, and where it goes, is
set out in the next section.

## What personal information the app handles

To show which Claude account a session is running under, the app reads, from
files that Claude Code already keeps on your computer, **your account email
address** and **the access token for that account**. The email address is
displayed in the app so you can tell your accounts apart. The token is used only
to ask Anthropic for your usage allowance. On a machine you added, the session
helper there gives this computer each account's email address, plan and when its
sign-in lapses, and the usage figures Claude Code there saved, never a token.

For Codex, the app asks the Codex command-line tool whether each Codex account
is signed in, and whether with ChatGPT or with an API key. For an account signed
in with ChatGPT it then opens the sign-in file Codex keeps in the account's
folder, which holds that sign-in's tokens too, only to decode who the ChatGPT ID
token in it names: the ChatGPT user, the ChatGPT account and the email address.
It keeps those three with the account on this computer, to tell whether a later
sign-in is the same account, and sends them nowhere. It keeps and sends no
token, and logs nothing from that file. A Codex account is shown under the name
you give it. How Codex sign-ins are kept is set out in "Codex accounts and
sign-ins" below.

If you turn on the optional GitHub integration, the app reads your GitHub
account details for the same purpose.

Your session transcripts may contain personal information, because they contain
whatever you typed. The app indexes them locally so it can show your history and
costs, and that indexing can be switched off (see below).

With the Hooks gateway on (Settings; it is on by default), your Claude Code
sessions' hooks, and, once you trust them in Codex's own review, the hooks the
app gives a Codex session, send the app the details of each session event over
this computer's local connection, or, for a session on a machine you added,
through the helper there over the app's SSH connection: for example the text of
a message you send, or a tool's input and what it returned. The app uses them
for the attention dot, its notification rules and to follow which conversation a
session is on. It masks the secrets it recognises (such as keys and passwords),
acts on each event as it arrives, and keeps no list of them.

None of this is transmitted anywhere except to the provider it already belongs
to, and none of it ever reaches the developer of this app.

## What the app stores, and where

Apart from what a machine you added holds (below), it is all on your own
computer: ordinary files in the data and resources folders, which are the app's
default folders unless you chose others when you set it up, and in the app's own
folder in your user's application data, which holds the in-app browser's
sign-ins and caches and this computer's record of each machine you added. On
Windows a registry key, and on a Mac or Linux a small file in
`~/.ai-code-conductor`, keeps where the data and resources folders are. Some of
these folders, and the registry key, carry earlier names of the app.

A few files are elsewhere:

- while a Claude Code session runs, its settings files in your `.claude` folder
- in the same folder, the last allowance figures read for the status line, in a
  small file named after the account's email address (`ccc-usage-cache-` and the
  address, with `_` in place of every sign that is not a letter or a digit),
  which stays until you delete it; and, while Anthropic asks the app to wait, a small file that says until
  when (`ccc-usage-pause.json`)
- the session helper's own folder
- in your temporary folder (on a Mac or Linux, sometimes the data folder), the
  profile of the Conductor browser that sessions use. Each session's pages open
  in a private window of their own, whose cookies go when it closes. Where your
  Chrome or Edge has private windows switched off, the pages use that profile and
  their cookies stay in it

What the app stores:

- your saved session configurations, command buttons, and app settings
- a password or secret you save in a config or a command button, encrypted by
  your system's credential store
- the tabs you had open and the folders they were in, so they can come back when
  the app starts again
- a daily copy of the app's settings files, your saved drawings and the encrypted
  passwords, setup tokens and GitHub sign-in among them, so that a damaged file
  can be put back: the last 7 days on which you started the app are kept, and
  older ones are removed. A setting, button, drawing, password or sign-in you
  delete can stay in these copies until they go. Five earlier copies of the list
  of accounts are kept as well
- the favourites and home pages you save in the built-in browser
- the list of your Claude and Codex accounts: the names, colours and groups
  you give them, which of them you linked as one person, and which account is
  the default and which the reviewer
- one folder for each Claude account, in which Claude Code keeps that account's
  sign-in (on a Mac it keeps it in the Keychain instead; the first account's is
  kept in step with this computer's own Claude Code sign-in). In it the app also
  keeps a copy of the account's Claude Code identity file (its email, name and
  Claude Code's own state), written without its token fields, to show the account
  and to put it back after a sign-in to another account inside one of its
  sessions. The app keeps no second copy of the sign-in; one that an earlier
  version kept is removed when the app starts
- one snapshot of this computer's own Claude Code settings, taken once before
  the app sets up accounts: your Claude Code identity file, written without its
  token fields, and the files directly inside your `.claude` folder except the
  sign-in file. From a snapshot an earlier version made, the app removes the
  sign-in file when it starts and writes the identity file again without its
  token fields; the rest of it stays as it was taken
- one sign-in folder for each Codex account you add (see "Codex accounts and
  sign-ins" below)
- a small note for each Codex conversation you move to another Codex account
  with Switch Account, so that usage is counted for the right account: which
  account's folder it was copied into, the conversation's id and a time. It
  holds no text from the conversation and no usage figure. At most 256 are kept,
  and an account's notes are deleted when the account is archived or removed (up
  to three set-aside copies of a damaged notes file stay)
- an index of your Claude Code and Codex session transcripts, used to power the
  Transcripts page (the transcript index reads a Codex session's transcript from
  that session's own Codex account folder). It holds each prompt, each reply and
  a short preview of each tool call, and is kept until you delete it, or for the
  time you choose under Keep for
- a copy of the conversations of the Claude Code and Codex tabs on the machines
  you added, taken over the app's SSH connection as each turn ends, so they can
  be listed and counted here (up to 512 MB for one file and 2 GB for one
  machine). With conversation indexing off (for the app, that assistant or that
  config) the copy holds only the numbers usage is counted from and the line
  that names a Codex session, and no word of a conversation; with Tokenomics off
  too, nothing is copied and only the lengths of the files are noted. A machine
  is read from when you add it until you turn off **Transcripts and usage** for
  it on the Machines page. Turning it off deletes its copies here and what
  Transcripts and Tokenomics hold of it. Removing the machine deletes its
  copies; what Transcripts holds of it stays until you delete it there, and what
  Tokenomics counted stays. To take both away, turn **Transcripts and usage**
  off before you remove the machine. Deleting a conversation in Transcripts, by
  hand or by Keep for, cuts its copy to the numbers, and Delete all does that to
  every copy; one in use at that moment is cut at the next turn on that machine,
  or at the app's next start. Beside the copies the app keeps a note of each,
  with no word of it, and of when these switches were off, so that words you
  deleted, or that were said with indexing off or with **Transcripts and usage**
  off for that machine, do not come back. A machine you remove and add again
  counts as a new one: its conversations are read from the start
- a record of when sessions ran with conversation indexing off, so that what
  a session wrote then is never indexed later: start and end times, each kept
  under a conversation's id, a Claude transcript's file name, or a one-way
  hash of a Claude project folder's name, and never any text of a
  conversation. It holds at most 50,000 conversations' times; a copy the app
  cannot read is set aside beside it, and the newest 3 such copies are kept
- cost and usage figures calculated locally from those transcripts, with the
  account each Claude and Codex session ran under (Tokenomics keeps an index
  of its own for this, which the conversation indexing switch does not change)
- the time the Memory page last read each machine, so that a machine's card
  can say when it was last read after the app restarts (at most 256 machines)
- the Codex models a Codex account's own list offered (each model's name and
  levels, the Codex version that listed them and when), so the Codex model
  picker can offer a model before the installed Codex carries it. Nothing about
  the account is kept with it. Seven days after it was read a model is no
  longer used, and it is taken out of the file the next time the app reads
  the list (at the latest at the app's next start)
- the last allowance figures read for each account, with 14 days of its daily
  use and 8 days of its weekly readings
- if you connect GitHub, that sign-in, encrypted, and a copy of what the app
  last read from GitHub (at most 50 repositories)
- your notes: their text is encrypted, their titles and colours are not
- a short record of each note the app itself put into a session, such as that a
  pull request was merged: when, which session, and its first 120 characters.
  Records older than 30 days go when the next note is written
- application logs: at most four files of about 10 MB each, and as many again
  for the record of times the app froze
- if you press Capture glyph diagnostic (Ctrl+Alt+G), a picture of the app's
  window as it is at that moment and a file with its drawing details, in the
  resources folder (`glyph-diagnostics`), until you delete them
- what is on the Agent Canvas: the pages shown there, your notes and your
  drawings. A Snap is not saved to a file on this computer. Pictures an
  earlier version saved stay until you clear them in Settings
- for each machine you added, its address, user and port, what its last Check
  read, the address this computer reached it from, and a password you saved for
  it, encrypted by your system's credential store
- a setup token for a Claude account, when you make one (Accounts, the
  account's Setup token): encrypted with this computer's own key store, with
  its dates and the machines you ticked for it. Claude Code's own command makes
  it, and the app uses it for no request of its own. It hands it to Claude
  Code on each machine you ticked. There it is in the environment of the
  session it is used for, so the programs that session starts can read it,
  those your login shell's start-up files start among them; it is never written
  to a file there, never on a command line and never in the app's own records.
  Delete removes it from the app, and the token itself stays valid until the
  date the app shows
- on a Linux computer with no key store, a password, a GitHub sign-in or a
  protected note is encrypted with a fixed key. The app says so before it saves
  one, and you save it or stop. A person or program that can read your files
  can read what is saved so
- the sign-ins you make to claude.ai and chatgpt.com inside the app, kept as
  each account's own browser storage. The built-in browser keeps its sign-ins
  encrypted with this computer's own key store (Windows data protection, the
  Keychain on a Mac, or the desktop's keyring on Linux); a Linux computer with
  no key store has none to use, and they are then protected only by a key built
  into the browser engine, which is much weaker

The app uploads none of these files anywhere. What an Insights report and
Sentinel send is set out below. To delete them on Windows, uninstall and choose
Remove them; the uninstaller names any folder where something stayed. On a Mac
or Linux, delete the folders by hand. [Removing the
app](docs/USER_GUIDE.md#removing-the-app) lists the folders.

On a machine you added, the app writes in its own folders there: the session
helper, a sign-in folder for each account you sign in there (that account's
sign-in stays in it), and each session's folder (its settings, and on a Linux
machine the last picture you pasted), removed when the session ends. Remove, on
the Machines page, signs those accounts out and removes the app's folders there,
while the machine answers. For a tab in a container on that machine, the app's
folder is placed inside the container and removed when the last session there
ends. A container that was stopped before that keeps it until a later session in
it ends, or until a Check of the machine finds it running.

Outside its own folders there it writes only what the assistants need to find:
its three instruction files for Codex (see below), a shared folder in `.claude`
when one is missing, and, when you switch a tab's account there, the files of
that conversation's subagents and the tool servers the tab was using. It never
replaces a file or an entry of yours.

The app reads the credential and configuration files that the Claude Code
command-line tool maintains in your home directory, in order to show which
account a session is signed in as and to display your usage allowance. Those
credentials are used only to talk to Anthropic (below) and are never sent
anywhere else. From Codex's sign-in files the app keeps and sends no token: it
decodes only who a ChatGPT sign-in's ID token names, as "Codex accounts and
sign-ins" below says.

The Memory page reads Claude Code's memory and rules: its global CLAUDE.md,
each project's memory folder, and in each project's own folder its CLAUDE.md
and AGENTS.md and whether it is a git repository (with the folders of that
repository's other worktrees). It shows their names, line counts and sizes,
which notes MEMORY.md names, and which project each running session is in. It
changes nothing there, except a note on this computer that you delete. On a
machine you added, that machine's session helper reads the same there and
sends the app counts, sizes and folder paths, never a note's name or a file's
text. None of it is sent anywhere else.

Indexing your transcripts for the Transcripts page can be switched off in
**Settings → General → Transcripts** (Indexing), or for one saved config in its
own settings (Index transcripts); switching it off stops indexing at once,
sessions already running too, and switching it on applies to sessions started
after. The same switches apply to a tab on a machine you added. The Tokenomics
cost index is separate and is not affected by that switch.

## Codex accounts and sign-ins

- **Each Codex account you add has its own sign-in folder.** The app creates it
  inside its resources folder, under `codex-realms/`, before you sign in, and
  Codex keeps that account's sign-in there.
- **The app keeps and sends no token from the sign-in Codex keeps.** It asks
  Codex (`codex login status`) whether an account is signed in. For an account
  signed in with ChatGPT it then opens that sign-in file, which holds the
  sign-in's tokens too, within a small size limit, only to decode who the
  ChatGPT ID token in it names (the ChatGPT user, the ChatGPT account and the
  email address), and keeps those three with the account to tell whether a
  later sign-in is the same account. It keeps nothing else from that file and
  logs nothing from it. The only other thing it does with that file is check
  whether it exists, before it removes the folder of a setup you abandoned, so
  that a folder still holding a sign-in is never deleted. On a machine you
  added, the session helper there gives this computer only the email address,
  the plan and the expiry from the ID token of a Codex sign-in there, for a
  Check, never a token.
- **An API key you enter goes to Codex, and the app does not store it.** It
  travels once from the sign-in's key field to the app's main process over a
  one-way channel, and from there to Codex on its standard input. The app never
  writes it to disk or to a log, and drops it as soon as Codex has it, or after
  two minutes if the sign-in never starts.
- **Your own Codex folder (`~/.codex`, or the folder `CODEX_HOME` named when
  the app started) is not used for sign-in.** A Codex account is always one you
  add in the app. If a test version of 2.1.1 set up an account on your own
  folder, that account keeps working until you archive it (archiving it is
  final: it has no Restore): a session runs in it only after you confirm that
  launch, it is never used for a code review, Sentinel's analysis or a question
  Ask Conductor answers in place, and the app never signs in to it; signing out
  of it asks you first. What is read there regardless: the conversation
  files in `~/.codex/sessions` (for the local Tokenomics index, like the ones in
  each Codex account's folder); when the app's built-in tool server starts or
  stops, Codex's `config.toml` in your own Codex folder, from which the app
  removes an entry that older versions of this app added, if one is still
  there; and, for the Codex accounts you add in the app, your `config.toml` and
  your `AGENTS.md`, as the next point says. Checking which Codex version is
  installed runs it against a new, empty folder, never your own, and so does
  Sentinel's read of the models the installed Codex offers (`codex debug
  models --bundled`, the list built into Codex, with no sign-in).
- **Your own Codex settings and instructions reach each account you add.**
  Before a Codex session or Insights report starts on such an account, the app
  copies the settings in your own `config.toml` into that account's own
  `config.toml`. Your tool connections (MCP servers) and `notify` come along: a
  tool runs with that account, and a token written in your settings is copied
  with it. Left out is whatever decides who signs in or which address Codex
  sends to (another model provider and the models chosen for it, addresses,
  sign-in settings), and so are hooks and profiles; no sign-in is copied. Each
  added account has a switch in its details on the Accounts page, Use the tools
  from your own Codex settings, on by default; off, the tools and `notify` are
  not copied, and what was copied is taken out at the account's next start,
  except a tool you changed in that account. Before every Codex run on such an
  account (a session, a code review, Sentinel's analysis, a question Ask
  Conductor answers in place or an Insights report) the app also copies your
  `AGENTS.md` (`AGENTS.override.md` when you have one with text in it) into that
  account's folder, unless the account has one of its own, so Codex sends your
  instructions to OpenAI with that run, as it does on your own sign-in. For
  this, your two files are only read. On a machine you added, the files used are
  that machine's own. Before a session starts on an added account there, the app
  reads that machine's `config.toml` and the account's over SSH, combines them
  in memory on this computer and writes the result back into the account's
  folder there, keeping no copy of either file here. That machine's `AGENTS.md`
  is not read here: the account's folder there links to that file, not an
  `AGENTS.override.md` there, or on a Windows machine holds a copy of it.
- **Insights for a Claude Code account.** A report runs Claude Code's own
  `/insights` command on that account, which reads that account's sessions and
  has Anthropic's model write the report. A second run of Claude Code then reads
  the finished report to take its figures. Both use that account's own sign-in
  and allowance. The report and its figures are saved in the app's resources
  folder (`insights/`).
- **Insights for a Codex account.** A report on a Codex account reads that
  account's own conversation files (its sessions folder) on this computer, counts
  its sessions itself, and sends a summary of them (the figures, the previous
  report's figures as numbers only, and for each recent session the start of
  your requests and of Codex's replies, with known secret formats removed) to
  Codex's model, as one read-only run of the Codex command-line tool with no
  tools, on that account's own sign-in and allowance, in an empty folder the
  app makes for it and removes after. Codex keeps that run's conversation in
  the account's folder, as it keeps any session's, so its cost shows in
  Tokenomics; the next report leaves it out. The report and its figures are
  saved in the app's resources folder (`insights/`), as a Claude Code report is.
- **Run all's written analysis.** With Run all, each account's own report runs
  as set out above, on that account. The written analysis that compares them
  is one more run, on one account: the primary Claude Code account when it
  produced figures, otherwise the first account that did. It is sent the
  comparison the app computed, and nothing else: each account's name as the
  roll-up shows it (which can be its email), its reporting period, its
  figures, and the first three items of each of its top lists. For a Codex
  account those lists are its most-used tool and MCP server names (a name that
  is not a plain identifier is sent as "other"), its languages, and the short
  goal summaries Codex wrote for its report. No request or reply text is sent,
  though the goal summaries describe what the sessions were for. So when the
  analysis runs on Claude Code, all of it, the Codex accounts' part included,
  goes to Anthropic under that Claude Code account; when it runs on a Codex
  account, all of it, the other accounts' goal summaries and MCP server names
  included, goes to OpenAI under that Codex account. It runs in an empty
  folder the app makes for it and removes after. On Claude Code it runs with
  no tools, keeps no transcript and loads none of your own settings or
  instruction files (their proxy and certificate settings alone are passed
  on, so it can connect as your sessions do). On Codex it is the same
  read-only run with no tools as a report, and Codex keeps it in that
  account's sessions folder, as it keeps a report's run. On Codex one thing goes
  beyond the comparison: the `AGENTS.md` in that account's folder, which Codex
  reads with every run, as set out above.
- **The Agent Canvas and Vision guidance.** For a Codex account you added, the
  app writes its three instruction files (the canvas review loop, canvas plans
  and the Conductor browser) into that account's own folder, under `skills/`,
  while the built-in tools are on, the Conductor browser one only while Vision
  is on too, and removes each at that account's next launch with its switch off.
  For an account 2.1.1-beta.2 registered for the sign-in already on this
  computer, it writes the same ones into your own Codex folder, under `skills/`,
  before a session there, and removes them when you turn Codex or the built-in
  tools off (the browser one also when you turn Vision off); while both are on
  it keeps the copies already there up to date. For a Codex session on a machine
  you added, it writes the same ones into that machine's own `.codex` folder,
  under `skills/`; a Codex session starting there with a switch off removes
  them, and so do a Check of the machine while Codex is off in the app and
  removing the machine. Codex lists them for every session that uses that
  folder, including ones you start outside the app. Before it writes into your
  own Codex folder the app notes that folder's path, and nothing else, in a
  small file in its own data folder, so that it can find its copies again to
  remove them. In either folder it rewrites or removes only the skill folders it
  marked as its own, never through a link, and never a skill of yours with the
  same name.
- **App log, in Settings, reads each Codex account's own folders.** It reads the
  account's `config.toml` for its `log_dir` setting, then opens the account's
  log folder, or shows the `log_dir` folder selected in the folder that holds
  it. Nothing of it leaves your machine.
- **A name you give a Codex session is written beside its conversation.** Once
  the app knows for certain which conversation the session is on, it writes
  the name, and the time it was set, in a small file next to that
  conversation's file in the account's `sessions` folder (the conversation
  file's name with `.ccc-name.json` in place of `.jsonl`), where the app's own
  conversation list reads it. Clearing the name deletes the file. This applies
  to a session on your own Codex folder too.
- **Sign in again on a signed-in Codex account uses a new folder.** The new
  sign-in happens in a new folder under `codex-realms/`, and the account's
  earlier conversations (its `sessions` folder and `history.jsonl`, never a
  sign-in) are carried into it, each file linked where the computer allows it
  and copied where it does not. The old folder stays, and so does its sign-in
  until the app can sign it out without signing out the new one; archiving the
  account signs it out. Signing your own Codex folder in again happens in
  place, after a warning.

## Every network request the app makes

| Destination | Why | When |
| --- | --- | --- |
| `api.anthropic.com` | Reads your Claude usage allowance for the status line, using **your** Claude OAuth token; and, for the Accounts page, the allowance of a Claude Code account no session is open on, with that account's own sign-in | For the status line: while a session runs, when the status line is enabled, at most once every 5 minutes for each account, and on this computer none while the app waits out a rate limit. For the Accounts page: in the app's slow background check (one request at a time, at least 10 minutes apart), each account at most once every 3 hours, or, after a run the app itself made on that account, once 10 minutes have passed since its last reading; and when you press Refresh. Only while the account's stored sign-in is still valid, and none while Anthropic is rate limiting it. Opening the Accounts page sends nothing. Never for an inactive account |
| `api.anthropic.com` | Claude Code on a machine you added is asked for its account's usage allowance, with the sign-in kept on that machine, which the app never sees | While a tab is connected to a Claude Code session there: when the saved figure is 15 minutes old and a session there has worked since, or there is none yet and one has worked, or once after a limit resets; at least 15 minutes apart for each machine and sign-in, and none while the app waits out a rate limit on this computer |
| `status.claude.com` | Anthropic's public service-status page, for the title bar's Claude status pills | While Claude Code is on: when the app starts, every 5 minutes, and at once when Claude Code is turned on. Never while it is off, and not on a first launch until its settings are first saved |
| `status.openai.com` | OpenAI's public service-status page, for the title bar's Codex status pill | While Codex is on: when the app starts, every 5 minutes, and at once when Codex is turned on. Never while it is off or not set up |
| `api.github.com`, `github.com`, and GitHub's file storage for a download (`release-assets.githubusercontent.com`) | Checks for app updates and downloads them; powers the optional GitHub integration | The update check, with no sign-in: when the app starts, every 30 minutes, when you come back to its window, and when you press Check for Updates. The download: when you install an update. The GitHub integration: only after you connect an account; then by default about once a minute for the session in front, every 5 minutes for the others, and every 3 minutes for notifications where that sign-in allows them. Pause syncs stops these three until you press Resume or start the app again. While the GitHub panel is open on a session that has an issue, that issue is read every 20 seconds, paused or not. AI credits usage, if you turn it on, is read when the app starts, once an hour after that, when you press Refresh or change the date it counts from, and, while the app has no figure yet, when you open Tokenomics or sign in to GitHub. With no account connected, none of these is made |
| `api.github.com` | Reads Codex's newest published version (the latest release of the openai/codex repository), so the app can offer you the update. A plain read with no sign-in: nothing about you, your accounts or your sessions is sent | While Codex is on and set up: 30 seconds after the app starts, and every four hours |
| `raw.githubusercontent.com` | Fetches a public model-pricing table (LiteLLM's open dataset) so cost figures are accurate | At most once every 24 hours, cached locally |
| `raw.githubusercontent.com` | Reads the app's own list of models (the file `model-registry.v1.json` on the `model-data` branch of this app's public repository), so a newly released model can be picked without an app update. A plain read with no sign-in: nothing about you, your accounts or your sessions is sent | Once each time the app starts, in the background; the last good copy is kept in the app's config folder |
| `platform.claude.com`, `raw.githubusercontent.com`, `api.github.com` | Sentinel (off by default): Anthropic's public list of Claude models (the model deprecations page of its documentation), whichever assistants are in use; and, for the assistants in use, Claude Code's public changelog (the anthropics/claude-code repository) and Codex's public release notes (the openai/codex repository's releases, read one version at a time from GitHub's API), all read without any sign-in. Its analysis of an update is a run of the assistant that was updated, sent only the changelog or release notes: see "The app's own runs" below | Only while Sentinel is on: the model list when the app starts; the changelog or release notes, and the analysis, when the installed version is newer than the newest one Sentinel has checked; and all of these again when you press Re-run or Use in its panel |
| Anthropic or OpenAI, through the program of the assistant Ask Conductor runs on | Ask Conductor's answer in place: one run of that program, with the sign-in of the account that assistant's code reviews run on. It is sent your question, the paragraphs of the app's guide picked for it, the app's version, your system and which assistants are on. See "The app's own runs" below | Only when you ask a question on the Ask Conductor card, or press Try again under it. A question nothing in the guide matches is answered without any run |
| Anthropic or OpenAI, through Claude Code or Codex | An Insights report, as set out under "Codex accounts and sign-ins" above | Only when you run a report |
| OpenAI: `chatgpt.com`, and with some Codex versions OpenAI's content storage (an address under `oaiusercontent.com`) | Codex's own usage check for a Codex account with no session open, run by the Codex command-line tool in that account's folder with that account's own sign-in. Codex reads the account's usage allowance and credits count, and on the same start refreshes its list of models and checks its plugin cache, as it does whenever it runs | In the app's slow background check of idle accounts (one request at a time, at least 10 minutes apart), each account at most once every 3 hours, or, after a run the app itself made on that account, once 10 minutes have passed since its last reading; and when you press Refresh. About a second each. A Codex account you add or sign in to again is usually checked within about ten minutes. Opening the Accounts page sends nothing. Never for an API-key account, for your own Codex folder, or for an account a session or review is using |
| OpenAI: `chatgpt.com` | Codex's own model list for a Codex account with no session open, run by the Codex command-line tool (`codex debug models`) in that account's folder with that account's own sign-in, so the Codex model picker offers the models that account is offered. Codex fetches the list unless it fetched it in the last few minutes, and keeps it in that account's folder as it does whenever it runs; the app keeps only the models' names and levels (see above) | Right after that account's usage check, at most once every 6 hours for each account; and, in one idle account, whenever you press Re-run in Sentinel's panel or the app checks for Codex and finds it: Check again or Add it to PATH for me, the Codex row looking for Codex as the app is set up, the end of a Codex install or update tab, the app's own update of Codex, and the Codex row in Settings, Accounts looking again by itself while it shows Codex as not found. Never for an API-key account, for your own Codex folder, or for an account a session or review is using |
| `claude.ai`, and the sign-in pages it sends you to | A Claude account's claude.ai sign-in in the app, and that account's own claude.ai pages in the app (its browser pane view and its Artifacts window), with that account's own sign-in, kept in its own browser storage. Beside it the app keeps a note of which account is signed in, its email, when it signed in and when that lapses, never a password, token or cookie value. An SSO account signs in in your own Chrome or Edge instead, with a separate temporary profile that is removed after | Only when you sign a Claude account in to claude.ai, or open claude.ai as that account |
| The machines you add, over SSH, and one ping to a machine's address | Checks the machine, puts the session helper there, starts and follows your sessions there, copies the conversations of your tabs there, reads which accounts are signed in there, sends the pictures you paste, and brings that machine's own Codex settings into an added account there | When you add or check a machine, when the app starts, while a tab or a kept session is on the machine, and while the app is trying an unreachable one. The ping is sent once after a machine stops answering, and once after this computer's network changes while it is out |
| OpenAI: `chatgpt.com`, and the sign-in pages it sends you to | A Codex account's chatgpt.com sign-in in the app: its sign-in window, and that account's view of chatgpt.com in the browser pane, with that account's own sign-in. The sign-in is kept in that account's own browser storage in the app, apart from every other account, and nothing is copied from your own browser; beside it the app keeps a note of which account is signed in, its email and when, never a password, token or cookie value | Only when you sign a Codex account in to chatgpt.com, or open chatgpt.com in a Codex session's browser pane. Sign out of chatgpt.com, or archiving the account, clears that storage |
| Any web page you or a session opens in the app | The browser pane, and the Conductor browser that sessions use through the built-in tools (your own Chrome or Edge, started by the app with a profile of its own). The site sees an ordinary visit, and Chrome or Edge makes its own requests besides | When you open a page in the browser pane, when the app checks whether that page answers, and when a session uses the Conductor browser |

**The app's own runs.** Sentinel's analysis and Ask Conductor's answer in place
are each a run of Claude Code or Codex, in an empty folder of its own that is
removed after. Sentinel analyses each assistant's update with that assistant, on
the account set for it under Sentinel in Settings, General. With Auto, the
default, it takes the account with the most weekly allowance left (for Claude
Code on a Mac, your main sign-in), and tries the next one once if the first
cannot run.
Claude Code's run has no tools, keeps no transcript and loads none of your own
settings or instruction files (their proxy and certificate settings alone are
passed on, so it can connect as your sessions do). Codex's run has no tool that
runs a command, reads the web or connects an app (its file-editing tool is
refused by its read-only sandbox) and loads no project instructions. The program
may add a short note of its own, such as the empty folder it runs in, and Codex
also sends the `AGENTS.md` in its account's folder, which on an account you
added is a copy of yours unless the account has its own. Before Codex 0.179.0
the request also carries the list of the account folder's skills with where they
are kept. A question answered in place keeps no conversation of it.

The Codex usage check runs as part of the app's background check of idle
accounts, whether or not the Accounts page is open, and when you press Refresh;
an account with a session open or an API key is never checked. Turning Codex off
in Settings, Accounts stops it. The check talks to OpenAI only, and the app
keeps only the allowance figures, the plan name and the credits count it returns
(whether the account has credits, whether they are unlimited, and the balance, a
count of Codex credits and not money). No other field of the answer is kept.

The app also runs a small server bound to `127.0.0.1` (localhost) so that Claude
and Codex sessions can use its built-in tools. It is not reachable from the
network. A session on a machine you added reaches them through the helper there,
over the app's SSH connection.

The spelling check in the app's text boxes downloads no dictionary. On macOS
and Windows the system's own spelling checker does the checking. The address the
app's browser engine would otherwise fetch a dictionary from is set to one that
no server can have, so on Windows, for a language the system has no checker for,
only that address can be asked for, nothing comes back and the language is not
checked. On Linux, where checking would need a download, the spelling check is
off and no address is asked for.

If you ask the app to run an install or update command for Claude Code or Codex
(Run it for me), it types that command into a visible terminal tab, and the
publisher's installer or the package manager downloads the program from its own
server, exactly as if you had typed the command yourself. When you restart a
session to take a waiting update, the app runs that update in the background
instead: for Codex on the computer or machine the session runs on, and for Claude
Code on a machine you added. Claude Code on this computer updates itself.

Nothing in the list above carries your code, your prompts, your conversations,
or your files, apart from the question you type to Ask Conductor, what an
Insights report sends (see above), the `AGENTS.md` that Codex reads for that
answer and for Sentinel's analysis (see "The app's own runs"), what you or a
session enter on a web page, and what goes to and from a machine you added (see
its row).

Separately, the **Claude Code and Codex command-line tools that the app launches
are independent programs** with their own network behaviour and their own
privacy policies. When you run a session, your prompts and code go to Anthropic
or OpenAI through those tools, exactly as they would if you ran them yourself in
a terminal. A code review works the same way: a Codex review asked for from a
Claude session sends the change under review to OpenAI through Codex, and a
Claude review asked for from a Codex session sends it to Anthropic through
Claude Code; each review direction can be switched off on the Agent tools page.
Signing in to a Codex account runs Codex's own sign-in, which talks to OpenAI
directly. The app does not add to, intercept, or copy that traffic.
See Anthropic's and OpenAI's privacy policies for how they handle it.

## What we receive

Nothing. The app has no server, no account system, and no data collection of any
kind. We cannot see who uses the app or how.

If you choose to report a bug on GitHub, anything you paste into that report is
public and handled under GitHub's privacy policy.

## Children

The app is a developer tool and is not directed at children.

## Changes

Any change to this policy will be committed to this file in the public
repository, so its history is visible.

## Contact

Questions about this policy: open an issue at
<https://github.com/nubbymong/ai-code-conductor/issues>.
