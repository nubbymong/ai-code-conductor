# AI Dev Conductor — User Guide

A task-oriented manual: *how do I…* for everyday use. For what the app does see
[`README.md`](../README.md), for every feature and the install instructions
[`features.md`](./features.md#getting-started); for running a dev build next to
your install see [`dev-alongside-prod.md`](./dev-alongside-prod.md).

---

## Getting started

1. Install (see [Getting started](./features.md#getting-started)) and launch. A new install opens on
   the setup, one short walk: **Your assistants** (Claude Code and Codex, each
   installed and signed in on its row; one must be ready to go on), **Your
   sessions**, **What the app adds**, **What the app keeps** (what stays on this
   computer, and the app data folder, which **Change** can move during the setup
   only), **There is a lot more** (Ask Conductor and the Feature Guide), on a Mac
   **Permissions on this Mac**, **Name this computer** and **Your first
   session**, where **Start** saves your first config and opens it. The setup
   pages and the ones after it
   and the pages after an update all have the window's own minimize,
   maximize and close at the top right on Windows and Linux, and the bar along
   their top moves the window; on a Mac the window's usual buttons stay at the
   top left. While the beta channel is in effect (the default on a beta or rc
   build), the bar of the setup pages and of the pages after an
   update shows a Beta
   (or RC) mark beside the app's name, as the title bar does. No mark shows
   anywhere while the stable channel is in effect: a stable build with nothing
   else saved, or any build where you chose **Stable** in **Settings, General,
   Update Channel**.
2. The setup cannot be finished until Claude Code or Codex is ready. Add the
   other later in **Settings, Accounts** (see
   [Installing or updating Codex](#installing-or-updating-codex) and
   [Codex accounts](#codex-accounts)).
3. Create a **saved config** in the config editor (the sidebar's + New, then
   Config) — a reusable launch template (machine, folder, account, model,
   harness, options). Configs live in the sidebar.
4. Click a config to start a **session**. Each session is a live terminal running
   Claude Code (or a plain shell / SSH / Codex, depending on the config).

**Mental model:** a *config* is a reusable template; a *session* is one running
instance of it. With **Multi spawn** on in the config's Session behaviour, you can
run many sessions from the same config.

## Working with sessions

- **Switch** sessions from the tab bar, the sidebar's Running tab, or
  `Ctrl+Tab` / `Ctrl+1`–`Ctrl+9`.
- **Close** a session from its tab's ✕, the sidebar right-click menu, or
  `Ctrl+W`.
- **Close or update the app** with sessions open and it asks first: **Keep
  running** (your sessions are saved for the next start; where an update ends
  the sessions of this computer, as on a Mac and on Linux, the button says
  **Save sessions**), **Close all** (they are not saved) or **Cancel**. Either way a session another machine keeps (SSH
  Persistent) runs on there: end it first, or later on the Machines page. A
  session it would end that is still working, or has background tasks, is a row
  of its own with **Tell session** (it asks that session to stop its background
  agents and commands, then write a resume prompt) and **Go to tab**. Nothing
  waits for an answer: close when you are ready. A close asks each session on
  this computer to exit and stops what still runs after 5 seconds.
- **Open the app again** and **Resume sessions** lists your saved sessions, each
  with its machine, all ticked. Sessions a machine keeps running are under
  **Running**, the others under **Saved**. Untick one to leave it out, then
  **Resume**: the rest come back together behind one **Restoring** cover. A
  Running one you leave out stays running and stands under **Left running**. A
  Saved one you leave out is not opened and nothing of it is deleted: a
  conversation of this computer is on the **Transcripts** page, one of another
  machine stays on that machine, with a copy on the same page unless you turned
  that off for the machine (the page shows them while Indexing is on; to go on
  with one of another machine, start its config and type `/resume` there), and
  a Terminal only one stays closed. **Don't open** opens none; nothing is ended
  or deleted. The first start of a new version asks nothing: after an update
  they come back by themselves. After a crash on Windows, the Claude Code and
  Codex sessions of this computer that are still running come back by
  themselves, and the window lists the others.
- **Long tabs**. A terminal keeps its newest 1,000 lines on
  screen, and scrolling to the top draws the earlier ones from a copy kept in
  memory only. A tab you leave gives back the graphics memory its terminal used
  straight away, and a tab you are not looking at takes the window's new width
  by itself.
- **Pages open in one page tab**. A page from the left rail
  (Tokenomics, Transcripts, Memory, Settings and the others) opens in the page tab, at
  the right end of the tab strip after your sessions, and the next page you open
  takes its place and closes the page it replaces (switching to a session tab
  keeps the page as it was). A page with a form half filled, or a claude.ai or
  GitHub sign-in under way, is not closed: it is kept as a pinned tab of its own,
  with no question asked, and you close it when you are done. Nothing closes a
  page by itself. The page tab's name is in italics. Right-click a page tab for its menu: **Pin tab**
  keeps that page as a tab of its own (its name is upright, and the page tab is
  then empty until you open another page); **Close**, the tab's ✕, the ✕ in the
  page's own header, or `Ctrl+W`, closes the tab and goes back to your sessions.
  A pinned tab's menu is **Close** alone. Page tabs are never in the scrolling
  row of session tabs and never in **More tabs**; the page tab is never narrower
  than a set width and takes more for a long name, a pinned tab is as wide as its
  name, and together they take no more than half the strip (the pinned tabs
  shrink to their icons first). Pages are not saved: after a restart the app opens
  on your sessions.
- **One conversation, one tab.** After a relaunch, a Claude Code conversation
  is resumed in one tab only. If you open a conversation in a second tab with
  `/resume` while the first tab's Claude Code has ended on it, the tab you
  opened it in keeps it and the first tab comes back on the resume list. A tab
  that would resume a conversation another tab's Claude Code is still running
  on starts a new conversation instead. The app sees a `/resume` through the
  HTTP Hooks Gateway or its own status line, with indexing on or off; a saved
  tab list that already holds two tabs on one conversation is put right at the
  start.
- **The header bar** (below the tabs) shows the active session's name, working
  directory, and — if the repo is wired to GitHub — the repo + connection state.
- **One remote path.** Every SSH tab runs through the session helper on its
  machine, in the app on every system, with no setting for it. A tab that
  cannot start starts nothing and says its state in its terminal and its toast,
  with the one action that mends it on the toast's button; point at the toast
  for the whole reason. *Not set up*, with *Set up and start*: its machine is
  not set up; the button opens *Set up this machine*, and nothing connects
  until you press *Set up and start* there. *Not checked*, or *Launch not
  made*, with *Check*. *Helper update failed*, with *Retry*. *Saved password
  not usable*, or *Runtime not valid*, with *Edit config*. *Shell not
  supported* (a Windows machine), with *Check*. *No helper build* has no
  button. No tab takes any other path:
  a saved shape the helper cannot run starts nothing and says why (a post-connect
  command that opens a shell as another user or on another machine says *Opens a
  shell*, with *Edit config*; a password sign-in the app cannot run says *No
  password sign-in*, with *Edit config*, or *Update ssh*, with *Check*); ask about
  it in the Feature Guide for what to change. A tab whose session an older version left
  running under tmux attaches to it through the helper and says *Under tmux*,
  with *End*; it shows the terminal only (no status line, no needs-you signal,
  no app tools, no image paste) until it is ended and started again, and a tab
  whose tmux session is gone starts again by itself, as a new tab of its config
  does (kept until you end it where its machine keeps SSH Persistent tabs; a tab
  in a container is not kept yet).
- **Plain terminals on another machine.** Through the session helper, in the
  app on every system,
  a **Terminal only** SSH tab, and the **partner terminal** beside any SSH tab
  (on the machine itself, also for a container config), to a Linux machine, a
  Mac or a Windows machine you added and checked on the Machines page, run
  through the session helper there. Each opens the machine's login shell (on a
  Windows machine, its SSH shell), in the config's folder there, or in your
  home folder when that folder is not on the machine. Nothing is typed into
  it, and it ends when you close the tab. A Terminal only tab's *After
  connecting* command (a
  `tmux attach`, for example) runs first in that login shell, and you are at
  your shell when it ends or when you stop it with Ctrl-C. A machine whose
  login shell is fish, csh or tcsh runs that command in that shell, as it reads
  it, and a machine whose login shell is outside the sh family in any other way
  (bash, zsh, sh, dash, ksh, mksh, ash and yash are in it; nu and xonsh are
  not) runs it through the machine's own sh; each starts your shell again when
  it ends. A sudo in the command on fish, csh or tcsh asks for its password in
  the terminal. Ctrl-C while the command runs leaves you at your shell on fish;
  on csh and tcsh the tab says the command failed (exit status 1) and leaves
  you at your shell. Debian's own csh package (the Berkeley csh, not tcsh) is
  the exception: there a builtin of the shell failing in the command (a `cd` to
  a folder that is not there, a variable that is not set) or a Ctrl-C ends the tab
  after the shell's own message (see Known issues and workarounds in Ask
  Conductor).
  A config whose *Runs on* is Container (a Terminal only, Claude Code or
  Codex tab) goes through the helper too, on a Linux machine, a Mac or a Windows machine: the app
  places the session helper in the container for the tab and, when the last tab
  there ends, removes it and the skills it put in the container's `.codex`
  skills folder, so nothing of the app stays in the container; a container
  stopped by then keeps both until a later session in it ends or a Check finds
  it running. A Terminal only tab is the container's login shell, and it ends
  when that shell ends. A container that is not running says *Stopped*, with *Retry*; one
  that is not there says *Not found*, with *Edit config*; a Windows container
  says *Not supported*, and an engine the machine cannot run says *No engine*,
  with *Check*. A container on a Windows machine goes through the helper too, as Docker Desktop's Linux containers do, and has no sudo: a saved sudo password is never used or sent for it. A config whose container
  name or folder the app does not accept starts nothing and says *Runtime not
  valid*, with *Edit config*. A config with an *After connecting* command of its own beside the container runs it on the machine first, as a step of its own through the helper, and enters the container only when it ends with exit status 0: a failed command says *Command failed*, with *Retry*, and starts nothing in the container; a sudo in it asks in the terminal, and what it exports does not reach the container's engine. *Start stopped* starts the container when it is stopped and then opens
  a shell in it; it no longer attaches to the container's main process. A
  container that has no Claude Code or Codex on the PATH of its login shell
  says *Not supported* and names the container: install the program there. An
  engine that needs sudo, with no sudo password saved for the config or one
  the machine's sudo refuses, says *Needs sudo password*, with *Edit config*;
  the app does not ask for one in a dialog yet. The app's own tests show all of
  this on a Linux machine with Docker; a Mac with Docker Desktop and podman are
  built the same way and have not been tried.
- **A second partner on This computer.** Every SSH tab has two partner
  terminals: the machine's, and one on **This computer**, a plain shell here
  in your home folder. **Partner** opens a menu of the two (the machine by its
  own name, and This computer; `open` beside one that is already open). Both
  stay open once opened. The header above a partner names the two, switches
  between them, shows the folder of the one in view, and goes back to the
  assistant by its name. A tab on this computer has its one partner, and
  Partner opens it as before. This computer's partner is held by the
  session helper on this computer, as a local partner is.
- **Command buttons, here or on the machine.** On an SSH tab, a **Command**
  button runs where its dialog's **Where it runs** says: on the machine (by
  its own name), or on **This computer**. A press of a This computer button
  opens This computer's partner, brings it into view and types the line once
  its shell is up; the button ends in a small This computer mark, and
  hovering a button on the tab shows where it runs. A secret reaches a shell
  on this computer only: a button with a secret set to the machine is greyed
  with *this computer only*. A Windows program a This computer button starts
  is checked, and captured, in your home folder here. On a tab on this
  computer every button runs in its one partner.
- **The button dialog.** **New button** (or **Edit button**) with the button
  drawn beside it; one switch, **Prompt**, **Command** or **Page** (a new
  button opens on the kind you picked last, **Prompt** the first time, or
  **Command** on a tab with no agent; a pick while editing is not kept); the
  label and the prompt, command or page, and under it the line the button
  types when that differs from what you wrote (arguments joined, a secret's
  reference, never its value, or a page's address as it opens), ending in
  where it runs; **Where it runs**, shown only when there is a choice (a
  prompt runs in the **Agent**; a terminal-only tab offers **This terminal**
  first). **More** holds its icon, colour, section, **Shows in** (**All
  configs**, **This config only** or **Selected configs**), arguments,
  secret, **Broadcast** (a prompt in All configs with no arguments, with a
  switch beside it for the side it goes to: **All**, **Local** or **Remote**) and
  **Page watch**; closed, its
  line names which of section, arguments, secret, Broadcast and Page watch are
  set. **Secret** is for a
  Command (on a Prompt or a Page it says *Command only*), names the shell
  that reads it, and a new value says *Next shell start*: restart the
  partner to use it. Settings, **Custom Commands** lists each button's kind,
  where it runs and where it shows.
- **Named secrets.** A **Command** button can hold several secrets, each by
  name. Under **Secret**, **Add** gives one a name (letters, digits and `_`,
  starting with a letter) and a value; write `{secret:NAME}` where that
  value goes in the command or an argument, by the same rules as
  `{secret}`. Turned on for a command that holds a `{secret:NAME}` and no
  `{secret}`, **Secret** starts on that secret, by its name. A button holds
  up to 8, each name once. A name whose token is
  not in the command says *No token*, and a `{secret:NAME}` with no secret
  by that name is typed as written. Each value is kept by the keychain,
  never in the button or the line it types; a secret you remove has its
  value deleted when you save, and a value the keychain cannot store says
  *Secret not saved* on the tab's toast.
- **Selected configs.** With two saved configs or more, **Shows in** offers
  **Selected configs**: a list of your saved configs to tick, the tab's own
  already ticked. The button shows on the bar of each config ticked, its
  secret reaches the shells of those configs and no other, it runs where an
  **All configs** button runs, and it cannot **Broadcast**. One config
  ticked saves it as **This config only** for that config. Deleting a config
  takes it off the button's list; a button left with one config is **This
  config only** for it. Settings, **Custom Commands** says *N configs* for
  such a button, and names them when you point at it.
- **Sudo in a post-connect command on another machine.** Through the
  session helper, a `sudo` in an *After connecting* command (and the
  container engine's own sudo, *Needs sudo* under Runs on,
  which the machine's sudo runs and never the container)
  is answered with the config's saved *Sudo password* through the session
  helper, for a Terminal only, Claude Code or Codex tab, when the command
  calls `sudo` by that name: the app gives it once each time the tab starts,
  over the session's own connection, before the assistant starts, and never
  types it into the terminal or shows it. With no saved sudo password, sudo
  asks in the terminal as before. A config with a saved sudo password whose
  command calls no `sudo` by that name (its sudo is inside a script, or
  called as `/usr/bin/sudo`) goes through the helper all the same, and that
  sudo asks in the terminal: the tab says *Sudo asks in terminal*. A sudo that
  asks after the one answer (after a wrong saved
  password, or a second sudo on a machine set to ask again for every sudo)
  asks in the terminal, where you type the password; it is not shown. `su`,
  `doas` and a sudo you type later ask in the terminal too. To fix a wrong
  saved password, edit the config and Restart the tab. On a Mac, a saved sudo
  password has not been tried yet.
- **A post-connect command before Claude Code or Codex on another machine.**
  A Claude Code or Codex SSH tab through the session helper whose config has an
  *After connecting* command runs through the session helper too. The
  command runs first, in the machine's login shell in your home folder.
  Claude Code or Codex then starts in the session's folder with what the
  command exported (an activated environment, or a PATH it set), with no
  *Run post-connect command?* or *launch anyway?* question.
  The command is carried to the machine in a variable of the session, never on
  a command line, and is not written to the app's logs. If the command fails,
  or you stop it with Ctrl-C, the assistant is not started: the tab says why in
  one line and leaves you at your shell on the machine; Restart tries again.
  Restart runs the command again, so a command whose last step can fail for a
  harmless reason (a file it reads only when there, `nvm use` with no
  `.nvmrc`, a `git pull` while offline) should end with `; true`, and the
  assistant then starts all the same; the line in the tab says so too.
  A login shell outside the sh family runs the command through the helper too,
  as for a Terminal only tab, and the assistant starts with what the command
  exported. A command that ends in a shell of the same
  user on the same machine (`nix develop`, `nix-shell`, `poetry shell`,
  `pipenv shell`, `scl enable <collections> bash`, or a plain `bash`, `zsh`
  or `sh`, alone or with `-l` or `--login`), as the last thing it does, has
  the assistant start inside that shell, as its own command, for Claude Code
  and Codex alike. There a command that fails or is
  stopped (a folder that is not there, `nix` not installed, Ctrl-C) ends the
  tab with its status and what it printed, and leaves you no shell; Restart
  tries again. A shell that clears its environment (`nix-shell --pure`,
  `nix develop -i`) still gives the assistant its own settings (the account's
  folder, the terminal's colours), but not the display variables a Codex
  session's picture paste uses: leave `--pure` and `-i` off for that. A command
  that opens any other shell or session (`su`, `sudo -i` or `-u`, `ssh` to
  another machine, `tmux attach`, `screen`, `exec`, a shell outside that few,
  one that is not the last thing the command does, or one the command can skip,
  after `||` or after a test with `&&`) starts nothing, and the tab says *Opens a shell*, with *Edit config*:
  add that machine, or that user on it, as a machine of its own, point the
  config at it and drop the command, or make the command one that ends. On a
  machine whose login shell is fish, `csh` or `tcsh`, which read the command
  as their own text, a shell of that few is refused the same way (a login
  shell of the sh family, and any outside it that is not fish or csh, run it
  as above). A
  command that opens a shell in a way the app does not recognise (a script of
  your own, say) holds the assistant back until you leave that shell, and it
  then starts on the machine you connected to, as your own user. Make such a
  command one that ends, give the config the machine and the user the
  assistant should run as, or use a Terminal only tab for that command.
- **Signing in to another machine through the session helper.** A config
  that signs in with a key, or with the password saved in it, is taken. On a
  Mac, the app's tests signed in with a key and with a saved password. For a
  saved password the app answers ssh's own password
  prompt for that machine,
  once for each connection, and only on a host key this computer already
  knows: *Add a machine* accepts its key at the machine's first connection
  (ssh asks, or takes the password typed in the form). The password is never put on a command line, in
  a variable or in a file. A password the machine refused is not sent again,
  and nothing is asked for that machine, until you correct it in the config
  or press Check. Such a config starts nothing, and its tab says why, when
  the app is installed in a folder whose name has a letter outside plain ASCII,
  Windows keeps no plain short (8.3) name for it, and the app could not put an
  owner-only copy of its program in a folder of plain ASCII (No password
  sign-in, with Edit config), or when this computer's Windows ssh is older than
  OpenSSH 8.4 (Update ssh, with Check: the one Windows 10 comes with is 8.1, and
  the app runs the first ssh.exe in the folders that PATH names, so a newer one
  installed beside it is seen only when its folder comes first; on macOS and
  Linux an older ssh signs in too). In those two cases nothing is asked, a key's passphrase
  included: use a key with no passphrase, or one the ssh agent holds.
  Elsewhere, a key with a
  passphrase, or a password for a machine none of whose configs keeps a saved
  password the app can use, is asked for in a dialog when you press Add,
  Check or Remove on the Machines page or open (or re-attach) a tab there.
  Tick **Keep** to have the app hold it in memory for the rest of the run, so
  a reconnect can use it; nothing is written to disk, and an answer the
  machine refuses is dropped at once. Without Keep, one answer still serves
  every step of what you started (an Add, a Check, or a tab's start, each a
  connection of its own) for up to three minutes, so you are asked once. A
  step the app takes by itself (a reconnect, a tab brought back at start-up)
  never asks: without a kept answer it says sign-in is needed. A machine that
  asks only for keyboard-interactive sign-in or a one-time code is not signed
  in by the helper, and a machine your ssh configuration reaches through a
  jump host signs in by key as before.
- **A Windows machine.** For remote sessions, the Machines page adds a
  Windows machine, x64 or Arm64, running Windows 10 version 1809, Windows
  Server 2019 or later, with its OpenSSH server on. Add looks at the machine
  first, writing nothing there, so it knows a Windows machine before it asks.
  Three files go into a
  private folder in your account's local application data folder there (the
  session helper and its two console files, each checked by its SHA-256),
  put there with PowerShell commands, so nothing is typed into the machine's
  SSH shell: cmd.exe, Windows PowerShell, PowerShell 7 or Git Bash. Git for
  Windows is not needed there. The machine's bar shows that shell and, under
  Connection, whether SSH Persistent tabs are kept there after a disconnect; where they are not, such
  a tab ends with its connection and carries on its conversation at its next
  start. A post-connect command runs first in that shell, as that shell runs a
  line typed at its prompt (a cmd.exe command with %, rem or if included), and
  the assistant starts with the folder and variables it left; a post-connect command that opens a shell of its own there (`cmd /k`, `powershell -NoExit`, Git Bash's own `bash`) starts nothing, and the tab says *Opens a shell*, with *Edit config*; a saved sudo password with a post-connect command
  goes through the helper, and that sudo asks in the terminal. A session's folder
  on such a machine is a drive path, with backslashes or forward slashes, or
  a folder under your home folder there, as in ~/My Work. A config needs no
  setting for it: the app knows the machine is Windows from the machine you
  added, by its user, host and port. A drive path typed for a machine not
  added yet is refused with what to do: save the config with a folder under
  ~ for now, add the machine on the Machines page, then change the folder.
  Any other symbol the app does not take is refused, with a sentence that
  names the character, for example: The remote directory cannot hold &
  (U+0026). A
  sign-in name with an apostrophe, a backtick, & ( ) { or } works: the ssh on
  this computer refuses such a name on its command line, so the app names it in
  a small ssh configuration file of its own, which also includes your own ssh
  configuration and the system's. Only where this computer's ssh is OpenSSH
  10.0 can such a name not be reached, and Add and Check say so before
  connecting. For an account you sign in there, reach the machine with its
  saved password, not a key: a key sign-in cannot unlock Windows' data
  protection there, so a CLI that keeps its sign-in that way cannot sign in.
- **SSH Persistent where logind ends your processes at logout.** An SSH
  Persistent tab goes through the session helper on a checked machine. Where the machine's logind does not end your processes
  when you log out, the helper keeps it until you end it; a Mac has no logind,
  and the app reads it as such a machine, so an SSH Persistent tab on a Mac is
  kept until you end it. Where the machine's logind does
  (KillUserProcesses), the machine's bar says SSH Persistent tabs are not
  kept there, under Connection (no re-attach), as do the tab's SSH pill and its config's SSH
  Persistent chip when you point at them: the tab's session ends when you
  close it, quit the app or lose the connection, and its next start carries
  on with the conversation it was on, by that conversation's own id, never
  another tab's in the same folder and never just the newest one there; a
  tab with no conversation of its own to carry on with begins a new
  conversation and says Conversation not found, with Pick one, except a tab
  the app heard begin its conversation and that sent no message in it, which
  starts anew with no word, since nothing is lost. On such a machine every tab
  through the helper lasts only as long as its connection, and a line in the
  tab says so when it ends that way. Turning linger on does not change this. To have such
  tabs kept, ask the machine's administrator to set `KillUserProcesses=no` in
  its logind settings, or to add your user to `KillExcludeUsers`, then press
  Check. On a Linux machine where the Check got no answer from logind (no
  loginctl there, or no logind), SSH Persistent tabs go through the helper
  not kept, as a Codex session there does, and the tab says *Not kept*; the
  Check reads logind's own settings, so no setting of
  the machine's ssh server changes that answer. A machine last checked by an
  older app, which did not read logind, starts no new Persistent tab until you
  press Check: its tab says *Not checked*, with *Check*.
- **Restart, on this computer or on its machine.** **Restart**, at the right
  of every session's status line, ends Claude Code or Codex where it runs and
  starts it again on the same conversation (by its id; a tab with none of its
  own yet starts a new one, and so does a config with **New conversation each
  time** on, under Session behaviour), with the tab's account, folder, model
  and partner terminal kept. A session card's right-click menu has
  **Restart** too: the same warning, opened beside the card, for every kind of
  session, without changing the tab on show. Every press opens a short warning first, *Restart
  session*, with the session's state; **Tell session** asks a busy session to
  stop its background agents and commands, then write a resume prompt, and nothing restarts
  until you press **Restart**. When an update is waiting, Restart says so,
  installs it where the session runs (on a machine, through the session
  helper) and then restarts; an update that fails ends nothing, and **Restart
  without update** is in its More menu. A tab its machine keeps has
  **Reconnect** beside Restart, which attaches to the session there again, as
  it runs. When the link drops, the app goes on trying the machine by itself and
  the tab says where it waits (*Reconnecting*, *Unreachable* or *Needs Check*);
  Reconnect attaches again at once and never starts a program. A session that
  ended there while the tab waited reads *Ended*, with Restart. *Disconnected*
  is for a session another connection took.
  Codex has no install step on a Windows machine, nor when it was
  installed with OpenAI's own installer: install its update yourself, press
  **Check** on the Machines page so the app reads the new version, then press
  Restart (ask about it in the Feature Guide for the detail). The machine's
  bar on the Machines page names, under
  **Software**, the versions of Claude Code and of Codex its last Check found
  there (press Check after an update to see the new one); it only shows them,
  and nothing on the page installs or updates either.
- **Sessions you left running (the Left running section).** A persistent
  tab you close with **Leave running** waits as a session card in the **Left
  running** section at the foot of the Running tab. A card reads what the
  app already knows of its machine, which the app tries by itself (one try at
  a time, and again when the window comes to the front), so the window pings
  nothing and opening the section or clicking a card asks no host first. A
  card has its config's colour, its name, its machine, the assistant's mark
  and one status. *Ready*: the machine listed the session at its last look; the
  button says Open. *Checking*: the app is trying the machine now.
  *Unreachable*: the machine did not answer, and the app keeps trying
  (Next try 4 min, counting down; point at it for how far the last try got).
  *Needs Check*: the app has stopped trying until you press the card or Check
  the machine. *Ended*: the machine answered and no longer holds the session; the
  button says Continue. Click a card that is Ready and you
  are back in the same session, which can only attach and never starts a
  program; a click on one that is Checking does nothing, a try is open
  already; click one that is Unreachable or Needs Check and the app tries the
  machine now (Try now in its menu). An *Ended* card stays until you remove
  it, and a click on it carries on its conversation in a new session (the tab
  says *Conversation resumed*). Right-click a card, or press Shift+F10 on it,
  for its menu: Open, Continue or Try now, and Remove. A card for a session an
  older version kept under tmux has no status and opens as before.

### The Machines page

The **Machines** page (on the left rail) shows every machine as a card:
**This computer** full width on top, and the machines you added for remote
sessions two to a row below it. A card names the
machine, says its state, shows a stamp for each tool it has (Hyper-V, WSL,
Docker Desktop, Docker, Podman, UTM), and counts its sessions and its
accounts; a machine that needs a Check wears a **Check** pill. **All**,
**Reachable**, **Needs Check** and **Unreachable** choose which machines
are listed.

- **The bar.** Press a card for its bar on the right: **Setup** (first, and
  only where the last Check found a setting that limits the machine: each one,
  where to change it there, and **Check again**; the card says how many. A Mac
  on macOS 26 or later also has it until a picture of the app has shown in a
  session there (one shown on an older macOS does not count), to say that macOS may ask on that Mac: accept it on its own
  screen or through Screen Sharing, and where the setting is: System Settings,
  Privacy and Security, Paste from Other Apps),
  **Running** (the
  terminals and sessions there, with **Go to tab**, **Re-attach** and
  **End**), **VMs and containers**, **Accounts**, **Connection** (for another
  machine: whether SSH Persistent tabs are kept there) and **Software** (the
  helper's version and self-test, and for another machine the Claude Code and
  Codex versions its last Check found, and **Last seen**, with **Check**).
  Another machine's bar also has **Transcripts and usage**: turn it off and
  press **Stop reading**, and nothing more is copied from that machine and its
  copies here are removed. **Remove** is in the bar's menu, and asks first.
- **When a machine is out.** Under its state the card says how far the
  app's last try got: **No answer** (nothing came back), **Name not found**,
  **SSH refused**, or **Ping only** (SSH got no answer but one ping did).
  Beside it, **Address changed** appears when the address this computer
  reaches the machine from is not the one it had when the machine last
  answered; point at it for both addresses and one thing it could be, a
  firewall rule on the machine that allows only the old address (the app
  cannot tell, so it says possible). The app reads this computer's address by
  connecting a UDP socket towards the machine, which sends nothing, and keeps
  it in this computer's own record of the machine; the shared resources
  folder never holds it. After an outage's first silent try, and after this
  computer's network changes while the machine is out, it sends one ping
  (IPv4 and names only), never on a timed try. A machine you reach through a
  jump host can read **Unreachable** with no word of how far it got, and
  **Address changed** may be missing for it. A tab or a left-running card for
  the machine says the same in its hover, words only.
- **VMs and containers.** Whether each tool runs, and how many VMs,
  distributions or containers it has and runs. Only counts are read, never a
  name, and nothing is started. This computer's are read when the page comes
  to the front, another machine's at each Check. **Not visible** means the
  tool is there but its counts could not be read.
- **Names.** A machine is named after itself. Press the pencil on its card,
  or change **Name** in its bar, to give it your own: **Enter** keeps it,
  **Escape** puts the old one back, and an empty name gives the machine its
  own name back.
- **Adding a machine.** **Add a machine** takes the machine itself: its
  address, user and port, **Key file** or **Saved password**, and a name, or
  **Fill from config** from any saved SSH config, an inactive one included.
  Add looks at the machine first and writes nothing there: a machine added
  already reads **Already added as** its name, with **Open**; otherwise it
  asks **Install helper on** the machine, with **Details**. With **Key
  file**, type a key's path or press **Browse**; left empty, the app uses
  your own SSH keys. With **Saved password**, type the password, or leave it
  empty and ssh asks the first time the app connects; either way the app
  keeps the password encrypted, never in the machine's record. A form filled
  from a config that keeps a password uses that config's password when you type
  none. Where nothing can be encrypted, Saved password is refused, and **Key
  file** still works. On a Linux computer with no key store
  the app says so first, and saves the password with a fixed key if you go on.
- **After an app update.** The helper on each machine you added updates
  itself when a tab next starts there: the tab's screen is held back while
  its status line says **Updating helper**, and a session the machine keeps
  for an SSH Persistent tab runs on through it. If the update fails, the tab
  says **Helper update failed**, with **Retry**. A tab that has run there, one
  its machine keeps, does not say that when the update
  could not reach the machine at all: it waits for the machine like any tab
  it keeps, the machine is updated when it answers, and the tab then only
  attaches to its session (it starts nothing by itself). A new tab that has
  not run there yet still says it, with **Retry**. Until a tab starts there,
  the machine reads **Needs Check**, and **Check** does the same install.
- **Your machines after an update**. **Finish setting
  up** lists each machine that a session about to come back runs on and that
  is not set up, with the sessions that wait for it. **Set up** connects, asks
  for a password only if the machine does, adds the session helper and brings
  those sessions back. A session left running there is not ended. **Stop** ends
  a set-up that is waiting for your answer or putting the helper there. A config
  started later on such a machine asks first, with **Set up and start**.
- **Accounts on a machine.** An account signs in on a machine from the
  **Accounts** page: open it, and choose **Sign in on** the machine in its
  **Machines** row's menu. The tab that runs the sign-in closes itself once
  it is done. A machine's bar lists the accounts signed in there, with
  **Sign out**. **Remove** signs them out first, unless another machine on the
  list is the same Mac or Linux computer under the same user. A Claude Code account can also use its setup token there, a
  preview (see Setup token below).

### The Statuses button

The title bar's statuses are folded into one button, **Statuses**, just left of
the theme toggle: a dot in the worst state that is not already on the bar, and a
caret. Press it for a row for each group (the app's own, and each assistant you
use), each with a **pin**; **Escape** closes it. A pinned group stays on the bar,
as it was before the fold. A group that is not pinned is folded away, and one of
its parts slides out beside the button only when it has news (Services Down,
Degraded, Fallback, Not answering or Slow; a machine that is out while a tab is open on
it, or a session you left running waits for it; an assistant's status page that is not operational; a new breaking Sentinel
finding), and goes back when the news clears. It is never a toast, and a screen
reader is told once for each incident.

The starting point is **Title bar statuses** in **Settings**, **General**,
**Defaults**, under **Theme**: **Hidden** (every group folded) or **Always
shown** (every group on the bar). An install that is updated keeps every group
on the bar, and a new install starts folded. Pinning one group in the list
leaves a mix, and then neither choice is pressed; pressing one writes it for
every group again. The row reads the groups in the list: pin every one and it
reads Always shown, un-pin every one and it reads Hidden, whatever you chose
before.

### The Services overlay

Click the **Services** pill in the title bar. There is one card for each
machine, with everything that runs there: **This computer** first, then every
machine you added. **Simple** shows each card's head: its state and, in one
line, its sessions and the CPU and memory in use there. A service or a machine
that needs you shows why, and the button that mends it. **Advanced** opens every card:
on This computer, **App** (its total, then main, window and GPU), its
**Helper**, your **Sessions**, and the app's services beside them; on another
machine, its **Helper** and its **Sessions**. The figures are read once, as the
page opens (a machine whose link comes back while it is open is read then, and
**Check now** reads a card again), never in the background; the app's own
figures are also noted once a minute, in the `[minute]` line. CPU on the cards
is a share of the whole computer, as Task Manager says it (hover it for how many
processors that is), over up to the last minute for the app and 0.4 s for a
machine; the `[minute]` line's figures are still of one processor. A machine
whose session helper is older than 0.7.1 does not say how many processors it
has, so its figures are of one processor until its sessions start again, and
their hover says so. A dash is a figure that could not be read
(a session on a helper older than 0.4.0 shows a line of dashes until its tab
restarts, and one with no tab open in this window until you open its tab).
Sessions stand in the sidebar's order, each with its colour, and a partner
terminal follows its tab. This computer's card ends with one line, *This week*
(see **Freezes** below). The overlay opens in the view you chose last. In a
short window the cards scroll under its head.

What the services do (starts, failures with their reason, restarts, a helper's
reports gone or back) is written to `app.log`. Each line says what it is about,
naming a tab by a short id and its config, machine and account by their names,
never by an address, and ends with the part of the app that wrote it.
**Open logs folder**, at the top of the overlay, opens its folder.

Once a minute `app.log` also gets one line that starts with `[minute]`: each of
the app's processes (main, window, `gpu` for the graphics process, and its
background workers) with its private memory, its working set and its processor
use since the line before; the number of sessions, agents and workflows; whether
the window was in front, behind or hidden; after `since:`, what happened in that
minute (a paste with its size, a compaction, a page or the canvas opened, an
account switch, a sign-in or sign-out, the displays changing, the computer
locked or unlocked, the window hidden or shown); and how long the reading itself
took. On macOS and Linux private memory is given for main only; a dash stands
for a figure that is not given. To find why memory grew, read only the
`[minute]` lines, see which process's first figure steps up and stays up, and
read `since:` on the lines where it steps. Each machine's session helper gets
one line a minute too, and after a time without a link one line with what the
helper measured meanwhile.

- **A card that needs you** says why. A failed helper on this computer has
  **Start**, and Services in the title bar reads **Down** in red; a machine
  that needs you has **Reconnect**. While a tab is open on it, the title bar
  also shows the machine (**Reconnecting**, **Unreachable**, **Disconnected** on This computer, or **Not
  reporting**) and the session, with **Reconnect** when it is unreachable (it
  leaves a tab whose link is up alone); with more than one machine lost, one part says how many (*2 machines*);
  with no tab open, only its card says so. A machine that cannot be reached
  keeps the figures it last read, under the time they were read. Services in the title bar says
  **Down**, **Degraded** or **Fallback** only after 10 seconds. A session
  helper that keeps tabs for you after the app closes says **Kept** and their
  names on This computer's card (a count beyond three, with the names listed
  under Sessions in Advanced).
- **A card's menu** has **Open machine**, which shows that machine on the
  Machines page. It also has **Copy report**.
- **The Watchdog row** reads *idle* while it has no session to watch (it watches
  a session only where its watching is on), and **Restart** in its menu says *No
  session to watch*.
- **A server that could not start** says why (for example *Port 19333 is in
  use*), and the MCP server has **Relaunch**, which starts it again without
  restarting the app.
- **The MCP server row** shows **Port**, **Up** (since its last start) and
  **Restarts** (its relaunches that worked) in Advanced. Its menu has **Start
  browser** and **Stop browser** for Vision's browser. *Start browser* starts it
  now, in place of one that still runs, and it then stays until *Stop browser*,
  until Vision or Agent tools go off, or until the app quits; it is refused
  while a switch is off
  (*Vision is off*, *Agent tools are off*). Turning either off stops the
  browser, and turning it back on starts nothing: the next vision call does.
  *Stop browser* ends it for this run. One that failed says Not started or Not
  stopped, with the reason under it. The row's **Browser** figure reads *Idle* until an
  agent first uses a vision tool: the browser starts then (that call waits for
  it, up to 30 seconds) and ends 15 minutes after the last vision call, once no
  session that holds a page in it is working; while it starts the row draws a
  moving line. A browser you started with Start stays until Stop, until Vision
  or Agent tools go off, or until the app quits.
- **Freezes.** The app records each freeze, its main process held for 2 s or
  more or its window not answering, as one line in `freezes.jsonl` beside
  `app.log` (**Open logs folder**, at the top of the overlay). An error box waiting for
  you is not a freeze. A watcher of its own writes a freeze down while it
  lasts (2 s in, then every 30 s, with the file the app was reading or writing
  and its drive) and checks every 5 s that each drive the app keeps its files
  on answers, so a freeze the app never comes back from still leaves its
  record. When the app was ended during one, the next start says **Not
  responding** with how long and from when (for example *Not responding 9 min
  from 14:05. D: did not answer.*) on the tab you are in, with **Copy
  report**. On every build, This computer's card in Advanced ends with one
  line, *This week*: **Times**,
  the freezes of the last seven days, and **Length**, how long they held the
  app, in amber when there was any (both are empty while the files are read,
  and a dash if they could not be). Its **Copy** gives the week by cause (what
  was in flight and where it was called from, how many times, how long, and
  **New** on a cause the week before did not have), then each of today's freezes
  with its report; with nothing in flight, **App**, **PC busy** or **Not
  tracked** says whose a freeze was. A freeze that is slow now (20 s or more, or
  three of 5 s or more within 10 minutes) makes **Services** in the title bar
  say **Slow**, never a toast; press it to open Advanced at that line. The word
  goes 10 minutes after the last such freeze: a cause that keeps coming back
  over the week puts nothing on the title bar. On a beta, the week's causes
  also list a background process of the app over 5 percent of a core for six
  hours in a row, counted since the app started.

### The tray icon (Windows)

The session helper shows an
AI Dev Conductor icon in the notification area (Windows may put it behind
the arrow there at first). It stays when the app stops answering or closes,
so you can still see what became of the Claude Code and Codex sessions the
helper holds. The first time it starts, one quiet Windows notification from it says
*Sessions are kept here: If AI Dev Conductor crashes or updates, your
sessions keep running for 30 minutes. Quitting ends them.* **Grey**: just started. **Green**: the app is running
(*AI Dev Conductor: 5 sessions running*). **Amber**: sessions are held and
the app is not there for them. Either it is still open but has sent nothing
to the sessions it had open for over a minute (*AI Dev Conductor is not
responding. 5 sessions still running*), or it has closed, crashed or been
ended in Task Manager (*AI Dev Conductor closed. 5 sessions held, 27
minutes left.*). It turns amber the same way, with no session held as with
some, when the app's window stops answering for about 10 seconds (sooner where
Windows itself calls it hung) or its page stops answering (*AI Dev Conductor
is not responding*); otherwise, with no session held, it stays green while the
app runs.
**Red**: the app is gone and the first held session ends within 5 minutes.
Each held Claude Code or Codex session waits 30 minutes for the app,
counted down in whole minutes (under a minute at the last); open the app
before then and its tab takes the session back. To hear what still ends one, ask in the
Feature Guide.

**The notice.** When the app closes, crashes or is ended while the helper
holds Claude Code or Codex sessions, a small window at the lower right of
the screen says so once: *AI Dev Conductor closed*, then how many sessions
are still running and how many minutes they wait for the app, with
**Open app** (it starts the app as the icon's menu does) and **Close**.
When the app stops answering (its window or its page, with or without
sessions held, or the sessions it had open for over a minute), the tray icon
turns amber, and once it has been silent for 20 seconds the same window
says *AI Dev Conductor is not responding*, then *Your 5 sessions
are safe. Give it a minute before ending it.* (with none held, *Give it a
minute before ending it.*), with **Close** only. If you end a frozen app in Task
Manager, end AI Dev Conductor alone, not the *AI Dev Conductor session
keeper* entries: those hold your sessions for its next start. The notice
never takes the keyboard from what you are typing in, is dark (with a dark
title bar) while Windows' apps are in dark mode and light otherwise, changes
with that setting while it is open, follows Windows' high contrast colours,
updates in place, and goes by itself once the app is back
or answers (or, once it has closed, nothing is held); **Close** hides it until the app next closes or stops
answering. It does not come up after a normal quit, after the PC wakes from
sleep, or while an update restarts the app, unless the app is still gone two
minutes later.

Click or right-click the icon for its menu: **Open AI Dev Conductor** starts
the app as the Start menu does, and **End all sessions** ends every held
Claude Code and Codex session once you confirm **End 5 sessions** (Cancel is
the default; Escape cancels). Plain terminals, and an Insights report the app
runs, are neither counted nor ended there. The icon goes by itself once the app has closed with no session held.

### Notices, copying and pictures

- **Notices.** A tab's notices rise as a toast out of the top-left of its
  status line, so the terminal never moves: a paste hint, a prompt that was
  not sent, a start's notes (**CLI arguments left out**, **Plan mode not
  on**, **Conversation not carried**), **Conversation not found** (a restored
  tab began a new one; **Pick one** opens the list, and where the list cannot
  start here, type `/resume` in the tab), **Disconnected**,
  and a canvas decision that did not reach the agent. Point at one for the
  whole sentence. One that needs you stays with its action (**Send again**,
  **Reconnect**); the others go after a few seconds, and stay while the
  pointer is on them. A prompt or announcement that was not sent, and a
  canvas decision, have three dots with **Copy line**.
- **Copying.** Copying from a Claude Code or Codex session joins a command
  the CLI wrapped over several rows back into one line.
  **Shift+right-click** a selection (on a Mac, **Shift+Ctrl+click** too) for
  the terminal menu with the selection kept: **Copy one line** joins every
  selected line with single spaces, and **Copy as shown** copies exactly
  what is on screen.
- **Pictures.** Snap and image paste keep no copy of the picture on disk. Into a tab on
  another machine the picture goes to that machine first, over the tab's own connection:
  a Linux machine you added keeps the last picture in that session's private folder until
  the next one or the session's end; a Windows machine keeps it there only while its session
  helper puts it on that machine's clipboard, and removes it then; and a Mac keeps none on
  disk (the picture is on that machine's clipboard until something else is copied there).
- **Claude Code on Windows.** A Claude Code tab starts without PowerShell
  when Claude Code is the native install. What your
  PowerShell profile sets in the environment still applies (on an account you
  added, not what decides which account signs in: see Accounts); for anything
  else it sets up, turn on **Settings, General, Terminal, Start in
  PowerShell** and restart the tab.


### Announce, and the order of the sidebar

- **Announce**, the megaphone before the All configs buttons on every
  command bar but Ask Conductor's, sends one message you write to the open
  sessions. Write it in its box (**Shift+Enter** starts a new line; a message
  holds up to 8,000 characters), pick **All**, **Local** (this computer) or
  **Remote** (another machine) above its buttons, and press **Enter** or
  **Send**: it goes at once to that side. **Choose sessions** opens
  **Send announcement to**, on that side, to pick the sessions by hand. Each
  session takes it as it takes a prompt button's text: not while a question or
  a list is open in it, or while text of your own waits unsent at its prompt.
  The tab you sent from says how many sessions it reached, or how many it did
  not; where it missed just one, it names it.
  What you write stays in the box, in every tab, until it is sent. With
  **Prompt buttons** set to **Type it only** (Settings, Custom Commands),
  Announce types it into each session for you to send.
- The command bar's buttons look the same on Claude Code and Codex sessions,
  and a Codex session's **Permissions** pill is on its status strip, beside the
  **Model** and **Effort** every session has there.
- A prompt button's text that holds a line break goes into Codex's prompt in
  one paste and is sent. On Windows, Codex drops a character it cannot take,
  such as an emoji, from that paste: the prompt is sent without it, and the
  tab's toast says how many characters were left out.
- The left panel has saved configs and groups: **New** makes a **Config** or a
  **Group**. Sections from an earlier version are shown as groups, in the same
  order. The lists have no scrollbar: a chevron at an edge says there is more
  that way, and a press on it moves the list.
- Right-click a group's name for its menu, and double-click it to rename it. The
  small arrow beside the name points down while the list is open and right when
  it is folded.
- In the sidebar, **drag** a session card or a saved config to a new place in
  its own group or list, or give it the focus and press **Alt+Up** or
  **Alt+Down**. A row moves only inside the list it is in: to put a config in
  another group, right-click it and choose **Move to group**. A session is
  drawn in its config's group, and a new session joins the bottom of its group.
- A group stays in **Saved** until you delete it, also when it is empty: it
  shows 0, and a config dragged onto it moves into it. Right-click a group's
  heading there for **Start all**, **Rename** and **Delete**.
- Drag a group by its header, a group of one too, to move it, with everything
  in it, above or below another group. With the focus on its header,
  **Alt+Up** or **Alt+Down** (**Option** on a Mac) moves it one place. The tab
  bar follows the sidebar's order.

### Canvas decisions

When you approve a version on the Agent Canvas or send it back, the agent is
told with a short line that names the canvas. In a Claude Code tab the session
helper holds, the helper hands it to the agent at the end of its turn; every
other tab gets it at the session's idle prompt. A decision is never dropped:
until it is with the agent, the tab carries a mark and the Agent Canvas lists
it with why it waits, with **Copy**, and **Send again** once it failed or its
session ended. A closed tab's decision is listed on the project's canvas front
page. The agent can ask for its waiting decisions itself (`canvas_inbox`).
Ask in the Feature Guide which tabs get it at the end of the turn.

### Arguments, and channels

A Claude Code config's **Arguments** row (in the config editor,
under **More**, in **Startup**) adds options to the `claude` command, after the
app's own. Start with an option. Each of Claude Code's options is either
taken, with its value checked, or refused with its own reason on hover; other
options, such as `--verbose`, `--add-dir=docs` or
`--allowedTools=Bash,Edit`, are taken as typed.

- **Taken**, each spelled exactly, with its value after an `=` sign:
  `--mcp-config=<file>` (MCP servers beside the app's own),
  `--plugin-dir=<folder>` and `--plugin-dir-no-mcp=<folder>`,
  `--strict-mcp-config`, `--agent=<name>` (one of your agents),
  `--teammate-mode=in-process` and `--allow-dangerously-skip-permissions`
  (Bypass in the Shift+Tab cycle; the dialog warns what that allows). A file
  or folder is its full path on the machine the session runs on, starting
  with `/` or a drive letter. A relative path, a network path, a path with a
  comma, and a drive path for a Mac or Linux machine are refused, and the
  field cannot hold a space inside a value, an accented letter, an
  apostrophe or `~`.
- **Channels.** Right after `--channels` or
  `--dangerously-load-development-channels`, give each channel as
  `server:<name>` or `plugin:<name>@<marketplace>`, several separated by
  spaces. A channel can push messages into the conversation that nobody
  typed, so load only channels you trust. With the development option,
  Claude Code shows its own warning when the session starts and waits for
  your answer; the app types nothing into it, so open the tab and answer it,
  at each start.
- **The marks.** A tab that loads a channel, and its row in the sidebar,
  wear a small inbound-arrow mark: point at it for the channels it loads. A
  tab's tooltip also lists the options it takes that change what the session
  reads or may do. Saved arguments the rule refuses are left out when the
  session starts: the tab's toast says **CLI arguments left out** (point at
  it for the reason), and the tab and its row wear a slashed circle that
  says why.
- **Refused**, each with its own reason on hover. An option the app
  sets from a control of its own names that control (`--model` is
  **Model**, `--permission-mode` is **Permissions**, `--resume`
  is the resume list); one that would not be a conversation in the tab,
  such as `--print`, says to run it in a **Terminal only** tab; one to do
  once, such as `--fork-session`, says a saved config would do it again at
  every start. `--bare`, `--safe-mode`, `--setting-sources` and
  `--restricted` would switch off, or not keep out, what the app gives every
  session: run `claude` with them in a **Terminal only** tab.
- A prompt button, **Type it only** and **Announce** go into a Claude Code
  session only while its prompt is on the screen. While Claude Code asks
  a question of its own, such as that warning, nothing is typed, and the
  tab's toast says why. A button that sends its prompt, and **Announce**,
  also type nothing while the prompt holds text you have not sent; **Type it
  only** adds beside it.

Ask in the Feature Guide which of these were started with the
real Claude Code, and on which machines.

### Naming the work in each window (rename)

Give a session a **work name** so you can tell your windows apart at a glance —
e.g. `PROJ-123 login fix`. The name:

- persists across app restarts, and comes back when a saved session reopens;
- is cleared when you **close** the session;
- is **independent of the config** — renaming a session never renames its saved
  config;
- shows up in the **Transcripts** tab too, so past sessions stay identifiable.

**How to rename** (any of these):

- **`F2`** with the session active and the sidebar open on **Running** → edits
  it there.
- **Double-click** the tab, or **right-click** the tab → *Rename…*.
- Click the **name in the header bar**.
- **`/rename`** in Claude Code: the tab takes the new name too, on this
  computer, over SSH and on a machine through the session helper. A Claude Code
  session also starts with the tab's name as its session name, and keeps it
  through Restart, resume and an account switch. A Codex tab keeps the app's
  name.

Clear the name (blank + Enter) to revert to the config's label.

## Multiple accounts

What the app does with your sign-ins, and how we read the providers' terms:
[Your accounts and the providers' terms](./accounts-and-terms.md).

The app isolates accounts per session so you can run different Claude logins
side by side. With another account for its assistant, switch a session's
account from its sidebar right-click menu → *Switch account* (its accounts
open beside the menu), or from the account pill at the far left of its status
line. Point at the account there, or in the tab's header, for the address it is
signed in with. A Codex session moves between your Codex accounts the same way and keeps
its conversation (see [Codex accounts](#codex-accounts)). A Codex account you add
also gets your own Codex settings and instructions (see
[Your own Codex settings and instructions](#your-own-codex-settings-and-instructions)).
(On macOS a local Claude Code session keeps its account: only one Claude
account can be used there, because Claude Code keeps its sign-in in the login
Keychain. Codex accounts are not limited this way.)

Claude Code keeps each conversation with the account that started it. So
switching a Claude Code tab that has a conversation open asks first: **Carry
conversation** (Claude Code then asks whether to copy it to the other
account; copying shares its history, including the files Claude read, with
that account) or **New conversation**. **Cancel** changes nothing. A session
that is still working, or has a question open, also asks when to switch:
**Wait for it** or **Switch now**.
While Claude Code's own question, *This session belongs to another account*,
is on screen, a note in the tab says what each answer does. If Claude Code
ends at it, the tab offers **Start a new conversation**, and **Switch back**
when the account it came from can still be used.
A session on this computer that you moved from no account to one can go back
until the app closes: end it with `/exit`, then press **Switch back**.

**The Accounts page** (Accounts on the left rail) shows every account as a
card: its assistant, **Claude** or **Codex**, in its harness pill, one pie of
its week with the share used beside it (a red **5h** mark only while the
5-hour window is used up and the week is not), the hours to its reset as one
number (**Resets 100 h**) and its sign-in. The cards are
grouped **In use**, **Available** and **Not usable now**, each group in the
order of the week; **Availability** (with **Hide in use**), **All** and your
own saved views (**New view**: a name and rules such as **Weekly left**,
**Throwaway** or **Expires within**) choose what is listed; while you have
accounts of both assistants, two chips after the views, **Claude** and
**Codex**, list only that assistant's (press the pressed one again for both).
Click a card for its details in the right bar, among them **Machines**, the
machines it is signed in on; right-click it (or press **Shift+F10**) for
**Open details**, **Rename**, **Make active** or **Make inactive**, and
**Mark as throwaway**.
A state that needs a sentence shows as a word or two, such as **Needs
attention**; point at it for the sentence. A **throwaway** account drops to
the free plan on a day you enter in its details (the app cannot detect it):
from 7 days out its card counts the days left, on the day itself it says **Last
day**, and after midnight it says **Free plan** and becomes inactive (never the
primary account or the last active one).
Signing in to claude.ai, Codex or chatgpt.com on an inactive account, as that
account, makes it active again. So does taking off **Throwaway**, or giving it a
day still to come, when its day made it inactive. Claude Code's own sign-in needs
the account active first: its Sign-in part then has **Make active**. A claude.ai
or chatgpt.com sign-in you start on the Accounts page opens in its own window.
With **In-app browser pane** chosen for the claude.ai sign-in in Settings →
Accounts, a claude.ai one opens in a session on that account, where one is open.
What it opened closes by itself once you are signed in as that account; a claude.ai
sign-in whose address could not be read closes once you have signed in. A Codex
sign-in runs in the page's right-hand panel (see
[Codex accounts](#codex-accounts)).
The **Sign in:** tab that **Sign in again**, or **Switch account**, opens for
Claude Code closes by itself once you are signed in as that account; when one you
started on the Accounts or Insights page closes while it is in front, you are back
on that page. A new account's first tab stays, for Claude Code's own first
questions.
An account added with no name takes its assistant's name and the next number,
and its details ask for a better one.

**What that isolation is, exactly.** It keeps the *logins* apart. Each account
has its own home folder, and a session launched as that account runs in it: its
own stored login, its own settings copy, its own Anthropic profile store. On an
account you added, three things make sure the session actually signs in as that
account:

- the settings copy the app writes into each account leaves out anything that
  decides *which* account signs in — a key or token, a command that fetches
  one, a login pin, a provider switch, an endpoint that sends the credential
  somewhere else. Your own shared `settings.json` keeps all of it; only the
  per-account copy is trimmed. A session on an account you added starts from
  that copy, on this computer as on another machine; on this computer the first
  account, the one this computer itself is signed in to, also takes your own
  settings file as it stands, as Claude Code does outside the app;
- those same variables are dropped from the environment the session is started
  with, so a stale `ANTHROPIC_API_KEY` that the app itself was started with does
  not win over the account's login. On an account you added, one your shell or
  PowerShell profile sets on this computer does not win either; on the first
  account your profile applies, as it does outside the app. Your own shell is
  untouched;
- a project's own settings files (`.claude/settings.json` and
  `settings.local.json` in the folder the session starts in) are checked
  before the session starts, and **if they carry one of those settings the
  session is refused** — in the terminal, naming the file and the key (never a
  value). When a session resumes a conversation that ran in another folder,
  that folder is checked too. Each other worktree the resume picker can offer
  is checked on its own: the picker will not resume a conversation in one
  whose settings would redirect the account or that could not be checked (it
  says so if you pick one), the session itself still starts, and the app log
  names the folder and why. On Linux and
  macOS, Claude Code also reads `settings.local.json` from the root of the git
  checkout you are in (the main checkout, for a linked worktree), so that file
  is checked as well. The app never edits a project's files, and it has no way to
  make a session safe to start under such a file, so it does not start one.
  Remove the key or move it to your personal settings file, then start the
  session again; a session on no added account is not checked.

  On a machine you added the same check is made for a tab that names an
  account: the session folder's two files, and on macOS and Linux the
  `settings.local.json` at the root of the git checkout. The machine's own
  sign-in is checked too, except where the session folder is the home folder. A
  tab that attaches to a running session is never refused. On a Windows machine a
  session folder on a network share is not checked, and the app log says so. The
  line the Accounts page shows of a refusal (below) is for sessions on this
  computer.

**What it does not cover**, so you are not relying on something it never
promised: settings edited after a session has started; settings your
organisation manages, which Claude Code fetches for a signed-in account; and a
program running as you on this machine, which can change what a session sees.
A project on a network path is not checked at all — reading it could freeze the
app — so such a session starts with a warning instead of a check. The
**Accounts** page shows one line in an account's details (under Running) when
a session was refused or started with something unchecked, and **What to do**
there says why and what to change. What was left out for each launch is
written to the app log.

**What it is not.** It is not a sandbox. Hooks, status line commands and
everything else in your settings still run, and a session can read and write
whatever you can. A hook you configure runs under whichever account the session
uses, so treat it as shared across accounts. Isolation also stops at this
machine: a Claude Code tab on another machine uses its account's own
sign-in there, or, on a machine ticked for it, the account's setup token (a
preview, see Setup token below). A config with no account starts on the one
account ticked or signed in there where that account is what would sign it in,
asks which when there are two or more, and otherwise uses the machine's own
sign-in. No account is signed in on your behalf: on this computer Claude Code
signs in from the account's own stored login exactly as it does in a normal
terminal. The app never renews a sign-in itself either: Claude Code renews an
account's sign-in when a session opens on it.

### Setup token

A setup token signs in Claude Code on the machines you added, without signing
in on each one. It is a preview. In an account's details on the Accounts page,
under Sign-in, press **Make** beside **Setup token**. Your browser opens;
approve as the account the row names. The token lasts a year.

The app shows the new token once, by how it starts, with **Copy**. Then tick,
under **Machines** in the same details, the machines it signs in. A Claude Code
session you start on a ticked machine uses it. A new tab there asks which
account when two or more are signed in or ticked on that machine, and starts on
a ticked one when it is the only account there.

- The token is kept encrypted on this computer and is never saved on a machine.
  On a machine it is in the environment of the session it is used for, so the
  programs that session starts can read it, those your login shell's start-up
  files start among them. It is never written to a file there, never on a
  command line and never in the app's own records. If a start-up file clears the environment,
  nothing is started and the tab says the setup token did not reach the session.
- Remote Control and the claude.ai connectors do not work in a session that
  uses the token.
- A config with an **After connecting** command or a container does not take
  the token, and neither does a session an older version left under tmux. Those
  use the sign-in on the machine.
- The row says so when no start takes the token: **Ended on** its date, **Made
  for another account** when the account now has another address, or **Could
  not be read on this computer**. **Replace** makes a new one.
- **Delete** removes it from the app. The token itself stays valid until
  its date.
- A computer with no key store of its own makes none.
- On a Mac only your primary account (your normal Claude sign-in) can make one.

## Choosing your assistants (Claude Code and Codex)

The app can run two assistants, called *providers*: **Claude Code** and OpenAI's
**Codex**. **Settings → Accounts** starts with a **Providers** card, one
row per provider:

- a switch that turns the provider on or off;
- whether its CLI was found on this computer and which version (on Windows,
  Codex is the first `codex.exe` or `codex.cmd` in `PATH` order, as a terminal
  finds it), with **Check now** or **Check again** when it has not been looked
  for yet, was not found, or cannot be used as found;
- when Codex is missing or too old, the commands to install or update it (see
  [Installing or updating Codex](#installing-or-updating-codex)).

A fresh install's setup begins with **Your assistants**: the ones that are ready
when you go on from that page are switched on, and one the app found not ready
is switched off. You can change this at any time on the Providers card.

Coming from an earlier version? The app does not ask whether you use Codex.
Where a saved config or a sign-in here already uses it and you never switched
it off, Codex is on. If a saved config uses it, **Finish setting up** after the
update shows what it still needs. Codex now signs in inside the app's own folder for each account, so a
2.1.0 Codex user signs in once more. The Codex CLI's own sign-in in `~/.codex`
is left as it is, and your earlier Codex conversations stay there, for the
Codex CLI to resume; the app does not resume them. To pick one up, open a terminal
in its project folder and run `codex resume`, which offers the Codex CLI's own
earlier conversations; it runs on the Codex CLI's own sign-in, not on one of the
accounts you added. The old Settings Codex tab is gone: its switch and install commands
are on this Providers card, your Codex accounts are on the **Accounts** page,
and *Test connection* is now **Check sign-in**, in the Sign-in part of each
account's details. The ChatGPT plan is in the account's details, once Codex has
reported it.

Codex runs on this computer, and a Codex config can also run on a Linux
machine, a Mac or a Windows machine you added on the Machines page, through
the session helper there. A Codex session on a Mac, and a whole one on
Windows, have not been tried yet. It runs on its Codex account signed in on
that machine, or on the machine's own Codex sign-in when the config has no
account. Where the helper cannot take a Codex session, nothing starts and the
tab says what to change. A Codex review asked for from a Claude Code tab
through the session helper
on a Linux x86-64 machine (a preview) runs on that machine instead, and so does
a Claude review asked for from a Codex session there; see Code review between
Claude and Codex.

### Turning a provider off

- At least one provider always stays on.
- A provider cannot be turned off while anything of it is running: its
  sessions, a code review, a sign-in in progress, a Sentinel check or
  analysis, or an Insights report. The row says so (for example
  *"Codex is in use (2)."*); close those and switch it off again.
- Once a provider is off, nothing of it starts anywhere. Its saved configs say
  why instead of launching (*"Codex is off. Turn it on in Settings, Accounts to
  launch this config."*), and a tab that is restored or restarted for it shows
  *"Not started. Codex is off. Turn it on in Settings, Accounts, then Restart
  this tab."* The tab and its conversation are kept: turn the provider back
  on, then Restart the tab.
- With Claude Code off, Insights runs for Codex accounts only and Ask Conductor runs
  on Codex. **Terminal only** configs still run.

## Codex accounts

### Account and identity

- An **account** is one sign-in with one provider: one of your Claude
  accounts, or one Codex account.
- An **identity** is who that account belongs to, as the app shows it: a name and a
  colour. When you add a Codex account you give it a name and a colour. For two
  accounts to share one name and colour (your Work Claude account and your Work
  Codex account, say), add the Codex account, then open the account whose name
  should stay, choose **Group and links** in its details, and use **Link another
  account** on the new one.
- An account 2.1.1-beta.2 registered for the Codex sign-in already on this
  computer always keeps an identity of its own, because the app cannot tell
  whose it is.
- To change an identity later, click the account's line on the **Accounts**
  page (Accounts on the left rail), Claude or Codex, for its details in the
  right bar. Change its **Name** and **Colour** there; **Group and links**
  opens its editor, which holds the **Group**, and **Link another account** ties the
  account to another of your accounts, Claude or Codex (**Unlink** undoes
  it). The name, colour and group show on every linked account, and the
  colour on the account's chips everywhere. (This computer's own sign-in has
  no name field and cannot be linked.)
- An account's details name the tabs running on it, under **Running**, and
  Escape closes the details. When an account cannot be made inactive,
  archived or removed because tabs use it, its details name each one with
  **Go to**.
- If an account's name or colour is changed both in the app and in Claude's own
  account list, the top of the Accounts page shows both and lets you pick one
  (**Keep this app's** or **Use Claude Code's**).

### Managed Codex accounts and this computer's own sign-in

**Managed accounts** are the ones you add with **Add account** on the
**Accounts** page (or with **Sign in** on the Codex row while the app is set up):

- Each one gets a sign-in folder of its own inside the app's resources folder
  (`codex-realms/`), and Codex signs in there, so sessions never mix
  identities. The app keeps and sends no token from the sign-in Codex keeps in
  that folder: it asks Codex whether the account is signed in, and for a
  ChatGPT sign-in opens that file, which holds its tokens too, only to decode
  who its ID token names (the ChatGPT user, the ChatGPT account and the email
  address), keeps those to tell whether a later sign-in is the same account,
  and logs nothing from it.
- **Add account** asks for the name and colour first, then the sign-in:
  **ChatGPT** (opens your browser) or **API key** (goes to Codex, and the app
  never stores it). A third way, **Device code** (for another device), is
  experimental and is not offered by default.
- A sign-in started on the **Accounts** page runs in its right-hand panel, and
  an account being added has a card there: closing the panel, or leaving the
  page, keeps it going, and **Cancel** (or quitting the app) ends it. One Codex
  sign-in runs at a time.
- Setup and **Switch account** have no panel. In setup, **Sign in** for a first
  Codex account runs on its row, and the app names the account. Setup's other
  sign-ins run in a window that asks for the name once signed in, and **Sign in
  again** from Switch account runs in a window too. Closing a window ends its
  sign-in.
- On Windows and macOS the ChatGPT way opens your normal browser. For a private
  window, press **Open the page again** (setup's row shows the address, to copy
  into one). **Device code**, where it is offered, is another way: its page
  opens in a private window. With Safari, or a browser the app does not know, a
  normal window opens, and the panel says so.
- Each account has a line on the **Accounts** page; click it for its details.
  The details' menu (the three dots) has **Make default** (new Codex sessions use it unless a config picks
  another account), **Make reviewer** (code reviews use it; with none set,
  reviews use the default), **Sign out of Codex** and, once the account is
  inactive, **Archive**. The details also hold **Sign in again** (not on *This
  computer's Codex*, the account kept for a 2.1.1-beta.2 **Use this sign-in**;
  see below), **Check sign-in**, and the **Active** switch, which makes the
  account inactive or active. The Sign-in part of an inactive account also has
  **Make active**, and signing in to Codex or chatgpt.com on it, as that account,
  makes it active again.
  Inactive and archived accounts are not offered at launch. Archived accounts
  are listed in Settings → Accounts under **Archived**, each with **Restore**,
  except *This computer's Codex* (see below).
- A setup you started and did not finish has a card on the Accounts page, and
  is listed in Settings → Accounts under *Unfinished setups*, with **Resume**
  (which opens it on the Accounts page) and **Discard**.

**This computer's own sign-in** is the one the Codex CLI uses outside the app:
`~/.codex`, or the folder `CODEX_HOME` pointed at when the app started.

- The app does not use it for sign-in. A Codex account is
  always one you add yourself, as a Claude account is: the Accounts page and
  the Codex row of a setup offer only adding a Codex account. (The conversation
  files Codex writes there are still read, for Tokenomics; see
  [PRIVACY.md](../PRIVACY.md).)
- Only 2.1.1-beta.2 offered **Use this sign-in**. If you chose it, that
  account stays as *This computer's Codex*, with the folder it checked, such
  as *(~/.codex)*, and keeps working as described below. Its details say it
  is being retired. To move off it: choose **Add account** on the Accounts page,
  choose **Make default** (and **Make reviewer**) on the new account, move
  each open session on it with **Switch account** (the conversation comes
  along), change the account in each saved config that names it (or pick the
  new account in the confirmation when that config next starts), then choose
  **Make inactive** and **Archive** on *This computer's Codex*. Archiving it
  is final: it has no **Restore**, since the app no longer uses that sign-in.
  Archiving only makes the app forget it: `~/.codex` stays signed in for the
  Codex CLI. **Make inactive** is its **Active** switch, and its details' menu then
  lists **Archive** first; **Sign Codex out on this computer...**, at the end, signs
  the Codex CLI out everywhere on this computer, so do not choose it to move
  off the sign-in.
- When a session on that sign-in
  next starts, its confirmation marks the account retiring, and its
  **More** menu has **Use another account**, which opens **Switch account**
  for that tab. A saved config starts on the account it last ran on, so once
  a session of it has moved off the sign-in, its next start stays off it
  too. To keep a restored tab's conversation, choose **Start**, then use
  **Switch account** on the running session, which carries the
  conversation over. Do that before archiving the sign-in.
- Because the app did not create it, its details read **Confirm each launch** and
  **Cannot run reviews**. Every launch on it asks you to confirm, either with
  **Confirm sign-in** in the config editor or just before the session starts. A
  code review, which nobody is there to confirm, never runs on it.
- The app never signs in to it. If it is signed out, run `codex login` in a
  terminal, then **Check sign-in** in its details. **Sign in again** is not
  offered on it.
- Signing out of it or archiving it asks first: signing out also signs Codex out
  for everything else on this computer that uses it, while archiving only
  makes the app forget it, and the archive confirmation says archiving is final.

To start a Codex session, open **New config** (the sidebar's + New, then
Config), choose the **Codex** tab and an account. The default account is
listed first, an account you confirm at each launch says so, and an account
signed in a different way or as another account cannot be picked until you
confirm it (see *Sign-in recovery* below).

- **Model and effort.** The model list is the one your installed Codex offers
  in its own picker, read from it when the app finds it, so a model a new
  Codex adds shows up without an app update. Each model offers only the effort
  levels Codex lists for it, and a saved effort its model cannot run is
  dropped. If the app cannot read the list (Codex not found, or the read
  failed), it offers the models it shipped with. On the status line, **Model**
  lists the newest model of each line first and the older ones under **More
  versions**, and **Effort** only the levels the model runs.
- **Permissions.** *Default*, *Read-only*, *Standard*, *Plan mode*, *Approve
  for me*, *Auto* and *Unrestricted*. A new config starts on *Default*, which
  gives Codex no permission setting, so a new conversation follows Codex's own
  `config.toml`. On *Default*, a conversation that is already there keeps how
  it asks, and full access if it was given that in Codex, and takes its
  sandbox from `config.toml` at each restart (an older Codex takes all of it
  from `config.toml`); a settings file with full access therefore gives full
  access. Pick a named choice to fix it whatever the file says. The permission
  pill on the status line shows what Codex may do now: press it to change it,
  or type `/permissions`. A tab you move from
  *Unrestricted* to *Default* restarts as *Standard*, every time, also a tab
  you left on another machine and open again from Left running. From the list of
  conversations on this computer, and from **Resume** on the Transcripts page,
  that holds for a conversation that last had full access. On another machine
  the list is Codex's own, so every conversation picked there on *Default*
  starts as *Standard*. In a folder that is not a project, a newer Codex on *Default* does not ask before it refuses a
  command its sandbox blocks; pick *Standard* if you want to be asked.
  *Approve for me* has Codex's own reviewer answer the approval questions.
  *Plan mode* starts the session read-only and turns on Codex's own Plan mode
  once Codex is ready; if it cannot, a note says so (type `/plan`, or
  `/permissions` to change what Codex may do). The permission pill reads
  *plan* only while Codex shows its Plan mode.
- **Restart.** **Restart**, at the right of a Codex session's status line,
  carries on with the same conversation (a new one if the session had none
  yet, or if its config has **New conversation each time**). Its warning offers
  **Pick a conversation**: with it on, Restart lists the session's recent
  conversations in the terminal (type a number to pick one, or `n` for a new
  one; on another machine it is Codex's own list). The app's list
  includes the project's other git worktrees, tagged with the worktree's name,
  and leads with a session's name where you gave it one. A Codex session that
  was open when the app closed reopens in the same conversation, under the same
  account.
- **Compact, Model and Effort.** On a running Codex session, **Compact** on
  the status line types Codex's own `/compact`. On Codex 0.164.0 or later a
  pick in **Model** or **Effort** types Codex's `/model` line, so it applies at
  once, on this computer and on another machine; on an older Codex, or where
  the app has not read its version, either opens Codex's own model and effort
  picker. **Compact** types only while Codex waits at an empty prompt; a
  **Model** or **Effort** pick is typed while Codex works too, and one made
  during a turn counts from the next turn (on Windows with a Codex older than
  0.174.0 a line that holds a digit waits for the turn to end; in Plan mode, Codex takes a message when its turn ends). Each says why when it cannot. Where Codex lists its
  Persistent mode for the model, **Effort** ends with **Persistent** under a
  line: press it to turn the mode on, and press it again to turn it off and go
  back to the level before it (to Codex's own choice where the app knows none).
  On a session that is
  not running, both list *Default* first,
  and a pick is saved for the session's next start.
- **Switch account.** With two or more Codex accounts, the account pill at the
  far left of a Codex session's status line, or **Switch account** in its
  right-click menu, moves the running session to another Codex account: it
  restarts there and carries on in the same conversation, which the app copies
  into that account's folder. When the conversation cannot come along whole,
  the tab's toast says **Conversation not carried**; point at it for why.
  While a session works, keeps background work running, or has its
  assistant's question open, a switch asks first (Claude Code and Codex
  alike): **Wait for it**, **Switch now** or **Cancel**. A switch that waits
  says what it waits for in the session's right-click menu, where
  **Switch now** ends the wait.
- **Status line.** A Codex session's status line shows its account,
  permissions, model and effort, tokens, lines changed (counted from Codex's
  edits), duration (the conversation's running time, carried on across
  restarts) and its 5-hour and weekly windows, then the account's credits where
  a Claude session shows extra usage (*credits: 1,250*, or *credits:
  Unlimited*; a count, never money). Once Codex has reported on the account, a
  window it left out is not waited for: with neither window, it shows the
  credits alone, or *Limits: not reported*. The Status Line settings apply to
  it. A Codex session on another machine shows no credits yet.
- **Refresh.** The Codex CLI part of a Codex session's header has the same
  refresh as a Claude session's: it checks the account's Codex sign-in and
  its chatgpt.com sign-in again.
- **Multi Spawn and Quick Start** work for Codex configs as for Claude ones.

### Your own Codex settings and instructions

Your own Codex settings (`config.toml`, in `~/.codex` or the folder
`CODEX_HOME` names) reach every Codex account you add, from its next
start: on this computer from this computer's file, and on a machine you added
from that machine's own. Your file is only read (the one thing the app takes
out of it is its own old server entry, if an earlier version left one), and no
sign-in is copied.

- **The account's own value wins.** A value the account has of its own stays.
  A key that came from your file follows your file until you change it in the
  account, or change or take out a key Codex reads together with it. The last
  line of the account's `config.toml` names the keys the app brought. To have a
  key follow your file again, give it in the account's file the value your
  file has now (and the same for the keys read together with it); it follows
  from the next start. A tab that is already running keeps what it started
  with: **Restart** it to take up a change.
- **Never brought:** another model provider and the models chosen for it,
  addresses and sign-in settings (the account signs in on its own); hooks,
  which are programs that run by themselves; profiles; the folders where
  Codex keeps its own records; a path named from where your file stands; and
  what Codex keeps for the account itself (trusted folders, skills, plugins).
- **Tools come along.** Your tool connections (MCP servers) and `notify` are
  brought, so a tool runs with that account and a token written in your
  settings is copied with it. Each added account has a switch in its details
  on the **Accounts** page, *Use the tools from your own Codex settings*, on by
  default. Off, they are not brought, and what was brought is taken out at the
  account's next start, except a tool you changed in that account.
- **Rights.** Network access and extra writable folders from your own settings
  (`sandbox_workspace_write`) count in an added account's *Standard*,
  *Approve for me* and *Auto* tabs, and on *Default* a tab there also follows
  the sandbox and approval choice of your own settings, full access included.
- A code review, Sentinel's analysis and an Insights report do not read
  `config.toml`.
- **Instructions.** Before each Codex run on an added account on this computer
  the app copies your `AGENTS.md` (`AGENTS.override.md` when you have one
  with text in it) into the account's folder, unless the account has one of
  its own. On a machine you added, the account there uses that machine's
  `AGENTS.md`, not an `AGENTS.override.md` there.
- When a file cannot be read, or a tool was left out, the account's details
  say so.

### Sign-in recovery

- **Check sign-in** asks Codex right now whether the account is signed in, and
  shows the answer in the account's details (for example *Checked: signed
  in*).
- **Sign in again** first asks which account you are signing in to: *The same
  account* (keeps name and conversations), or *A different account* (adds a new
  account).
  Nothing is chosen for you, and no sign-in starts until you pick one. The same
  account signs in again with the same kind of sign-in it had before: ChatGPT
  again, or an API key again. Close the account's sessions first: an account
  in use cannot be signed in again.
  - A signed-out or expired account signs in again inside its own folder.
  - An account that is still signed in signs in again inside a new folder, and
    moves there, with its earlier conversations, only once the new sign-in is
    verified (*Bringing your conversations over*; with a long history
    this can take a few minutes). A sign-in that fails or
    is cancelled leaves the account with the sign-in it had; so does one that
    turns out to be another ChatGPT account, which is added as a new account
    for you to name, or refused when it is already another account here (for
    an account set up before this version, ask about it in the
    Feature Guide). Once
    the account has moved, its sign-in reads **Needs attention** and its details say
    **Old sign-in left**: the
    account works on its new sign-in and can still be picked for sessions, and
    the old one stays until the app can remove it without signing out the new one;
    archiving the account removes it.
  - Earlier conversation files that are also linked from somewhere else on
    this computer are not carried over; the sign-in says how many, and they
    stay in the account's old folder. An account with more earlier conversation
    files than the app carries over is refused with nothing changed: to keep them,
    sign out first, then sign in again, which signs in within the account's own
    folder.
- **Needs attention** (signed in a different way or as another account). A
  check notices when an account is now signed in a different way than the one
  on record, for example with an API key where it had a ChatGPT sign-in, or as
  another ChatGPT account. Nothing launches or reviews on the account until
  you press **Still my account**, which checks it again and records the new
  sign-in; that is the only way to clear it, and it refuses a sign-in that is already another account here (ask
  about the way out in the Feature Guide).
- A signed-out *This computer's Codex* (only there if you chose **Use this
  sign-in** in 2.1.1-beta.2): run `codex login` in a terminal, then **Check
  sign-in**, or move to a Codex account you add, as described above.

### chatgpt.com in the app

A Codex account can also be signed in to chatgpt.com inside the app, as a
Claude account can be to claude.ai:

- **Sign in to chatgpt.com**, in the Sign-in part of the account's details on
  the Accounts page or in a Codex session's right-click menu, opens a sign-in
  window. It keeps the
  sign-in in that account's own browser storage in the app, apart from every
  other account, and nothing is copied from your own browser. The window
  closes by itself once the sign-in and your email are confirmed, and the row
  then shows that email; point at it for since when. If you close it yourself
  once you are signed in, the app still checks for a few seconds and keeps
  that sign-in. A sign-in that does not finish (the window closed before you
  signed in, Cancel, or five minutes with no sign-in) is cleared.
- A Codex session's browser pane offers **chatgpt.com** on its start page,
  as the account the session runs under; you can sign in there too.
- **Sign out**, on that row, clears that storage.
  Archiving the account clears it first; if that clear fails, the archive
  is refused and the account stays. The Codex command-line tool's own
  **Sign out** leaves the chatgpt.com sign-in alone, as Claude Code's
  sign-out leaves claude.ai.

### Installing or updating Codex

The app needs Codex 0.153.4 or newer. A version newer than the newest tested
(0.180.0) runs with no notice; Sentinel's Codex row, when it is on, shows the
version found against the newest tested. When the Providers card finds
Codex missing or too old, its row shows the commands from OpenAI's own README,
OpenAI's installer first, each with **Run it for me** and **Copy**:

| | Install | Update |
|---|---|---|
| OpenAI's installer (macOS, Linux) | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh` | the same, run again |
| OpenAI's installer (Windows) | `powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 \| iex"` | the same, run again |
| npm (every platform) | `npm install -g @openai/codex` | `npm install -g @openai/codex@latest` |
| Homebrew (macOS) | `brew install --cask codex` | `brew upgrade --cask codex` |

On Windows the npm commands start with `npm.cmd` instead of `npm`
(`npm.cmd install -g @openai/codex`): in PowerShell a plain `npm` runs
npm.ps1, which the default script policy refuses to load, while `npm.cmd`
runs there and in cmd.exe alike.

When the app can tell how the Codex it found (the one your sessions run) was
installed, it shows the update for that way: an npm install gets the npm
update, a Homebrew cask the Homebrew upgrade, and one that OpenAI's script
installer put there gets that installer again. When it cannot tell (another
package manager, or a Homebrew formula rather than the cask), it shows every
update, each saying which install it updates.

### Installing from setup

Claude Code's commands are in the CLI help (click the red CLI indicator at the
foot of the window), and the app's setup installs either assistant from its row
(on **Your assistants** in a new install, and on **Finish setting up** after an
update), with its lines and **Stop**.
Claude Code's install commands come from Anthropic's setup page:
the native installer first (`irm https://claude.ai/install.ps1 | iex` in
PowerShell, `curl -fsSL https://claude.ai/install.sh | bash` on macOS and
Linux), then `npm install -g @anthropic-ai/claude-code`.

- **Run it for me** asks first. It shows the exact line it will type and, for
  an installer, names the site the script comes from (claude.ai or
  chatgpt.com) and says it downloads and runs it. Only **Run it** starts
  anything. The line runs in a visible terminal: a tab that is never saved or
  restored. Each page runs one install at a time. Nothing runs until you press
  it, and nothing with administrator rights; a system-wide npm on macOS or Linux
  may ask for them itself.
- The line ends its terminal when the command ends, also when it fails (and,
  on Windows, when you press Ctrl+C), and the app checks again then. **Check again**
  works while the command runs too. On Windows each check first reads the PATH
  Windows now gives new
  programs, so a tool installed while the app was open is found without
  restarting it.
- Anthropic's installer puts Claude Code in `%USERPROFILE%\.local\bin` on
  Windows (`~/.local/bin` on macOS and Linux) and does not add that folder
  to your PATH. On Windows, when a check finds it there and the folder is not
  on PATH, the app says so: **Add it to PATH for me** adds that one folder to the
  end of your PATH for your Windows account (nothing else in it changes) and
  checks again; **Not now** leaves PATH as it is and says how to add the
  folder yourself. On macOS and Linux nothing has to be added: when your
  login shell names no Claude Code, the app looks in that folder itself and runs
  the program by its full path (a terminal of your own finds it only when the
  folder is on your PATH). When the app finds it there and still cannot use it,
  it shows a command to run once in a terminal, with **Copy**, which adds the
  folder to the shell file your login shell reads (`~/.zprofile` for zsh,
  `~/.tcshrc` or else `~/.cshrc` for tcsh and csh); the app itself never edits
  that file. Codex is found the same way there. Advice to quit and start the
  app again is given only when that would help (on Windows: the tool is in a
  folder your PATH names that could not be picked up, or Windows did not
  announce the change **Add it to PATH for me** made; or, as a note beside the
  not-found message, your PATH names a folder through a variable set after the
  app started).
- On Windows, when Claude Code is in none of the folders PATH names, the app also
  asks Windows PowerShell, with your profile, where it is (for example when
  fnm puts Node.js and Claude Code on PATH only in your profile). It looks
  only in the folders of that PATH that start with a drive letter, never a
  network path that starts with two backslashes; a drive letter mapped to a
  network share counts as a drive. It asks once: after you change your
  profile, restart the app (or press **Check again** on the Claude Code row in
  Settings, Accounts when it shows one). A profile that takes more than
  about 10 seconds to load is not waited for; add the folder that holds
  Claude Code to your PATH in Windows settings instead, then restart the app.
- An npm command needs Node.js. When the app does not find Node.js, the npm
  command says so, and only **Copy** works for it.
- Node.js is optional for running sessions. Without it a new session starts
  Claude Code or Codex directly, with no resume list, a Claude Code session
  has no status line and the app's Codex hooks do nothing; in a Claude Code
  session `/resume` still lists earlier conversations. On Windows, after you
  install Node.js, restart the app before opening a new session (or press
  **Check again** on the Claude Code row in Settings, Accounts when it shows
  one).
- On Windows the npm commands run as `npm.cmd`. After a command you copied
  and ran yourself, press **Check again**.
- When OpenAI's installer asks whether to start Codex now, answer N: the app
  checks again when it ends.

## Code review between Claude and Codex

- From a Claude session, ask for a *Codex review*; from a Codex session, ask
  for a *Claude review*. Each session is offered only the other provider's
  reviewer, and only while a review could actually run.
- Each review is a separate, one-off reviewer: read-only, in the asking
  session's project, and nothing is saved as a conversation. It never uses one
  of your open sessions, and it cannot ask for another review.
- Reviews run on the reviewing provider's **reviewer** account, or on its
  **default** account when no reviewer is set. Set it with **Make reviewer**
  in the account's menu, for a Codex or a Claude account. A sign-in you
  confirm at each launch cannot review, so *This computer's Codex* (the account
  kept for a 2.1.1-beta.2 **Use this sign-in**) never does. On macOS, Claude
  reviews use your normal Claude sign-in.
- Each direction has its own switch on the **Agent tools** page (the spanner on
  the rail): *Codex review* (Claude sessions can ask Codex) and *Claude
  review* (Codex sessions can ask Claude). When a review cannot run, its row
  says why in a word or two (*Checking*, *Codex off*, *Claude off*, *Not set
  up*, *No account* or *Unavailable*); point at the switch for the whole
  reason. Changes there, or to the reviewer account on the Accounts page,
  apply to sessions started after them.
- Code review runs on this computer for a session on this computer, and is
  skipped for a session whose working directory is missing or resolves to your
  home folder.
- Through the session helper (in the app on every system), a
  Claude Code tab on a Linux x86-64 machine can ask for a Codex review, and it
  runs on that machine: the app reads the change there and starts Codex there,
  on the machine's own Codex sign-in, not one of your Codex accounts. Codex must
  be installed and signed in on the machine, and its last Check must have found
  it. The reply's last line names the machine, the model and the effort. An
  arm64 machine, a Mac or a Windows machine is not offered the review until it is
  proven there. A Codex session through the session helper on such
  a machine can ask for a Claude review the same way: it runs there, on the
  machine's own Claude Code sign-in, when its last Check found Claude Code.

## Known issues with Codex

- **No Codex review while your only Codex sign-in is `~/.codex` (if you chose
  Use this sign-in in 2.1.1-beta.2).** If you chose **Use this sign-in** in
  2.1.1-beta.2, that sign-in
  is confirmed at each launch, so it never reviews, and Claude sessions are not
  offered Codex review. Add a Codex account on the Accounts page, and choose
  **Make reviewer** in its menu if `~/.codex` is still your default; Claude sessions
  started after that are offered Codex review.
- **An `OPENAI_API_KEY` in your environment is not used by Codex sessions.**
  API keys in the app's environment are left out of every Codex session, so a
  session signs in only as the account you picked. Press **Add account** on the
  Accounts page instead and choose **API key** under **Sign in with**; the key
  goes to Codex, and the app never stores it.
- **Codex on another machine is a preview.** In the app on Windows, macOS
  and Linux alike, a Codex config can run on a Linux machine, a Mac or a
  Windows machine you added on the Machines page, through the session helper
  only. A Codex session on an arm64 Linux machine, such as a Raspberry Pi, has
  not been tried yet, nor has one on a Mac. On a Windows machine Codex starts,
  but a whole session there has not been tried yet.
  Where the
  helper cannot take a Codex config, nothing starts and the tab says what to
  change. Ask in the Feature Guide about Codex on another machine for
  what it has so far and the workarounds.
- **Hooks in your own Codex settings do not run in an account you added.**
  The app leaves them out of the account's settings, because they are programs
  that run by themselves. Put them in that account's own `config.toml` (its
  folder is under `codex-realms/` in the app's resources folder); Codex asks
  you to review them.
- **Codex asks you to review the app's hooks.** The first Codex session on an
  account opens on Codex's own *Hooks need review* screen; choose *Trust all
  and continue*. On a Linux machine through the session helper it asks for
  each account there, and again for the first session after an app update
  brings a new session helper to that machine. Without them the session works,
  but the attention dot does not light up for Codex's approvals, questions or
  finished turns, and on a machine its status line stays empty and Restart may not carry
  on with its conversation (ask in the Feature Guide what the
  hooks send and how to trust them later). Codex may also offer a newer model
  in an account's first session: *Try new model* moves the session to it, and
  *Use existing model* keeps the model the session was set up with.
- **One tab at a time per Codex conversation.** *Pick a
  conversation* marks a conversation another tab has open (*open in another
  tab*). With Codex 0.155.1, picking it shows Codex's own lock screen, which
  stays: close that tab and carry on in the one that has the conversation, or
  close that one first and pick again. Codex 0.153.4 starts a new conversation
  instead and says why.
- **On Windows, the app picks Codex's sandbox for each session.** It gives *MXC*
  where Codex 0.162.0 or later passed the app's check on this computer, else the
  *administrator sandbox* already set up for that Codex account, else the
  *non-admin sandbox*, which needs no setup. Codex no longer asks how to set one
  up, and the app never starts a new administrator setup. On the non-admin sandbox
  Codex asks before every edit on *Standard* and fails on *Auto*. A sandbox
  screen Codex still shows comes up as the tab's toast (*Sandbox setup* with
  *Stop*; a failure, or *Sandbox unavailable* for MXC, with *Restart*; a session
  that re-attached after the app restarted or updated shows *Sandbox unavailable*
  only once you restart it). Codex's own */setup-default-sandbox* is your choice
  to run: it asks for administrator permission, can take a long time on a large
  user folder, and gives Codex's sandbox accounts read access to most of your
  user folder. A Codex session on another Windows machine runs on the non-admin
  sandbox. Do not run the app as administrator. Ask in the Feature Guide how
  to remove an administrator sandbox.
- **On the Auto preset, Codex refuses the app's own tools** other than the canvas
  snapshot, review and inbox: the Agent Canvas render and its other tools, Vision, the
  push to the in-app browser and the Claude review.
  Auto starts Codex with no prompts, so it cannot ask before them. Use
  *Standard*, where Codex asks before each one, or *Unrestricted*.
- **The app copies its three canvas skills into your own Codex skills folder** for
  an account 2.1.1-beta.2 registered for the sign-in already on this computer
  (`~/.codex/skills`, or `skills` in the
  folder `CODEX_HOME` names), where Codex lists them for every session that
  uses that folder, started in the app or not. Only the skill folders the app
  marked as its own are rewritten or removed; they are removed when you turn
  Codex or Agent tools off (the browser skill also when you turn Vision off). A
  skill of your own with the same name, or a link of yours at that name, is
  never touched: the session then uses yours, and the canvas page names it.
  Rename yours, or run the session on a Codex account you added with
  **Add account** on the Accounts page. A Codex skills folder that is itself a link is never
  written into (the canvas page says the skills could not be put there). The
  copies stay if you uninstall the app: turn Codex or Agent tools off
  first, or delete the three folders afterwards.
- **Skills follow their switches.** A session is given the canvas review and
  canvas plan skills while Agent tools are on, and the browser skill while Vision
  is on too, here and on a machine you added. A Codex session on a machine gets
  them in that machine's own `.codex` skills folder. A Codex session starting
  there with a switch off removes them, for sessions already running in that
  folder too; a Check of the machine while Codex is off in the app removes them,
  and so does removing the machine. Another computer of yours that uses that
  machine puts them back at its next Codex start there.
- **Ask Conductor on Codex cannot pass on emoji typed into Codex's prompt.**
  When the question has to be typed into Codex's prompt, the app removes the
  characters it cannot take first, and the Ask Conductor row says how many. Say
  it in words.
- **Ask Conductor starts nothing when its documentation folder cannot be
  rebuilt**, usually because a program a Codex Ask session started is still
  running. End that program and open Ask Conductor again.
- **The first Codex session in a new folder may not stay read-only.** In the
  session in which Codex asks its first-launch questions (folder trust, and on
  Windows its sandbox setup), Codex runs as on *Standard* even when the session
  was started on *Read-only*: it can edit files in the folder, and commands you
  approve can run outside its sandbox. Later sessions keep the preset. Once you
  have answered those questions, Restart the session before relying on
  *Read-only*.
- **On Windows, a Codex session's tab can stay open after Codex quits** while a
  command Codex started in the background still runs. Close the tab: that ends
  the command too.

## Transcripts viewer

The conversation of every Claude and Codex session on this computer, except Ask
Conductor's, is indexed here (never leaves your machine); a Codex session's is
read from its own Codex account's folder. A tab on a machine you added has its
conversation copied to this computer and indexed the same way (below). The
**Transcripts** tab (called Logs before 2.2.0) is a
list of conversations with a chat-style transcript viewer and search beside it.
A conversation that was resumed into a new file is one conversation, and the
copy is hidden. A conversation is called by the name
you gave the session, else the assistant's own title, else its first prompt, so
a renamed session is easy to find later.

The list groups the same conversations five ways, chosen in the row of chips
above it: **Recent**, **Projects**, **Machines**, **Accounts** and **Dates**. A
group shows its newest five and **More**; a group with nothing in the last
seven days is its name and a count until you open it. The conversation you open
has an outline beside it: a tick for each of your prompts, a longer one where
it was resumed and a line for each new day; click a tick to jump to it. Search
(press **/** to put the cursor in the field) shows its matches in the list, with
the word marked; they stay until you clear the field. **More** on the page has
**Export all** (one Markdown file for each conversation, in a folder you pick,
never over a file already there), **Transcripts settings** (opens Settings, General,
at the Transcripts group) and **Delete all**, and **More** on an open
conversation has **Rename** (the title becomes a field; an empty name puts the
title back), **Open project folder** (on a Mac, one that may be a bundle is
shown in Finder), **Open in Tokenomics** and **Delete**,
which is off while the conversation is live; both Deletes ask first, and delete
the app's index only, never the conversation's own files. The first start after an update that
changes how conversations are kept builds them once, in the background, with
a moving line and the words Building list in the list until it ends, with how far it has come (for example
120 of 500 sessions). If the process that keeps the list stops answering, the list, a session's Transcripts
pane and the Size line in Settings say **Transcripts not answering** with **Restart**, and Services says
**Not answering**; Restart starts it again and the page reads again by itself.

The head of an open conversation says where it ran (its project, machine,
harness, account and when). The chips under it, **Messages**, **Tools** and
**Files**, show the messages or a list of what the conversation ran or of the
files its edits touched (none yet for a Codex conversation), most first, each
with its count; beside them are its
prompts, replies, hours of work and runs, and its cost when Tokenomics has it.
**Chat** and **Plain**, beside **More**, draw the messages as chat or as one
line of text each (the time, who and the words); the line at the top stays
where it was when you switch, and your choice is kept. A session's Transcripts pane
opens the conversation of its tab, drawn the same way. A long conversation
loads older and newer pages as you scroll, or when you press **Older** or
**Newer**.

**Resume**, in the head of an open conversation, opens a tab on the config the
conversation last ran on and carries on in that conversation. When the
conversation's file is gone it reads **Start from this** and opens a new tab on
that config, with the conversation's summary (or its first prompt and its last
20 messages, on one line, up to 8,000 characters) as the tab's first message.
On Windows, with a Claude Code that is not a native .exe, that message is cut to
what its command line has room for, and ends in an ellipsis; where hardly any
room is left the tab opens without it and says **Not sent: text refused**. The
button is off, with its reason beside it, for: **No config**,
**Other machine**, **Live**, **Already running** (a config that runs one
session at a time), **No folder**, **File gone**, **Codex off**, **Codex not set
up** or **Claude Code off**. **Export**, beside it, saves the
conversation as **Markdown** or **JSON** through the save dialog, or **Copy
text** copies exactly what Plain shows; an export takes the place of a file
only when it is whole, and the page keeps answering while an
export runs. **Export all**, in the page's More, writes a Markdown file for
each conversation into a new folder named Transcripts and the day, inside the folder
you pick, says **Exporting** while it works, then how many it saved and how
many failed. A word that says a press did not do what it said (**Failed**,
**Gone**) is red and stays until your next press or until you dismiss it.

Transcripts follows a running conversation live only while a Transcripts view is on screen,
the Transcripts tab or a session's Transcripts pane. With none on screen the app reads a
running session's transcript about once a minute, and a view that opens catches
up, so a conversation can trail by up to a minute until then.

**Conversations of your other machines.** A Claude Code or Codex tab on a
machine you added has its conversation copied to this computer as each turn
ends, and once the tab's connection is up after a start or an attach, by the
same switches as a session here: with Indexing off (for the app, that assistant or that config) only the
numbers Tokenomics counts are written, never a word, and with Tokenomics off
too nothing is copied. As for a session here, switching Indexing off stops the
words at once and switching it on counts for tabs started after; what was said
meanwhile is never taken, also in a conversation forked from one. A
conversation the app has not met before, begun before Indexing was last
switched on, is taken from where it then ends. It is listed,
searched and exported under the machine's name, and counted in Tokenomics. No
page waits for a machine. A file is copied up to 512 MB and one machine up to
2 GB; past that the tab's Transcripts pane says **Too large to copy** and
nothing more is asked for. A Claude sign-in made inside a tab is followed: what
is used from then on counts toward the account signed in; for Codex the tab
keeps the account it was started on.

A machine is read until you turn that off. To leave one out, turn off
**Transcripts and usage** in its bar on the Machines page (or untick **Read
transcripts and usage** in the bar's menu) and press **Stop reading**: its
copies and its rows in Transcripts and Tokenomics are removed from this
computer, and the machine keeps its own. Ticking it again takes them from the
files there, without what was said while it was left out or with Indexing off,
and words you deleted do not come back.
Removing the machine
deletes its copies and keeps the rows. Remove a machine and add it again, and it
counts as a new machine: its conversations are read from the start. Deleting a
conversation in Transcripts,
by hand or by Keep for, cuts its copy to the numbers, and **Delete all** does
that to every copy, with Indexing on or off; a copy in use at that moment is cut
at the next turn on that machine or at the app's next start. Words you deleted
do not come back; what is said after is copied as before. Resume from the
Transcripts page is not
offered for these (**Other machine**). The tab of a machine left out says
**Left out on the Machines page** in its Transcripts pane, with **Open
Machines**; a tab whose helper gives no conversations says the machine's name
over **Not read**.

**Indexing** (called Logging before 2.2.0; Settings, General, in the Transcripts group after Sentinel, or one saved
config's own setting) turns indexing off at once, for sessions already running
too; turning it on applies to sessions started after, and after a start with
Indexing off it takes effect once you restart the app (until then the Transcripts page
says *Could not load*). What a session writes
while indexing is off is never indexed, and a conversation a session resumes
carries on in the index where it left off, for Claude and Codex alike. The same
group has an **Index** row for each assistant (one assistant left out the same
way), **Index subagents** (what a conversation's subagents wrote; turning it
off applies to sessions started after) and **Size** with **Reclaim space**,
which gives the index's unused room back to the drive and says how much it
freed, or says **Not enough room** with how much it needs, and **Delete all**,
which removes everything from the index, after a dialog, but what a running
session has written since its tab, or the app, last started: a live conversation
that was resumed loses its earlier part from Transcripts.
A row is shown for the assistants you use.
With **Indexing** off the group keeps only Indexing and Size, with Reclaim space and
Delete all: the Transcripts page cannot be opened then. They work when Indexing is on, or
was turned off during the same run. After the app is started with Indexing off there
is no index to open, so Size is read from the stored index files, **Reclaim space**
is not shown (nothing is open to compact), and Delete all removes those files
without turning Indexing on or restarting.

**Keep for** (same group) removes the conversations older than 1 year, 90 days
or 30 days from the index; **Forever**, the default, removes none. Choosing a
shorter time always opens a dialog that says how many conversations it takes
(it can be none), with **Export first** (those conversations as Markdown files,
in a folder you pick), **Delete** and **Cancel**; a longer time saves at once.
When an export left some out, the dialog says how many were not exported and
the button reads **Delete anyway**.
**Keep for** is off until the conversations are built (the first start after an
update), as they cannot be counted before then. It never touches a
conversation you are in now and never runs on a timer: it works in small steps
when you choose it and when the app starts. When the app was last open more than
a week ago, or the computer's clock has gone back, it deletes nothing at that
start and deletes at the next one that is at least a day later; a gap of more
than 60 days between two starts waits again. A choice you make meanwhile
waits with it. It deletes the app's index only. A
conversation that Claude Code's or Codex's own files no longer hold exists
nowhere else once it is gone from the index, which is what **Export first** is
for.

On Windows, give a Claude config its working folder as Windows spells it
(choose it with the folder picker, or type it as File Explorer shows it, with
the drive letter in upper case). For a folder typed in another mix of upper
and lower case than it has on disk, with a lower-case drive letter, or by its
short 8.3 name, the app can look for the session's conversation in another folder
than Claude Code writes it to, so a restored tab may not reopen its own
conversation, and with the app's hooks and status line off the Transcripts page may
not show it. The conversation itself stays in Claude Code's files.

### Codex usage

The **Accounts** page (Accounts on the left rail) shows every account at once,
Codex beside Claude Code, one card each, grouped In use, Available and Not
usable now, each group in the order of the week. Each card shows its usage
and the hours to its reset, and its details show each limit as a pie with the
hours to its reset (the 5-hour one only while it is used up and the week is
not). Each Codex account shows its 5-hour and
weekly allowance and its plan:

- from an open session on the account, when there is one (**Updated**);
- otherwise, for an account signed in with ChatGPT, from a short check
  that the app's slow background check of idle accounts asks Codex to run in
  that account's own folder (about a second). The background check sends
  one request at a time, at least 10 minutes apart, and runs it for each
  account at most once every 3 hours, or, after a run the app itself made
  on that account, once 10 minutes have passed since its last reading; and
  when you press Refresh. A Codex account you add or sign in to again is
  usually read within about ten minutes (several, one after another, about
  ten minutes apart).
  Opening the page asks for nothing. It never runs for an API-key account,
  for *This computer's Codex*, or for an account a session or review is
  using;
- otherwise from the account's latest session. Point at the age beside Usage for
  where the reading is from: **Updated** for that check, **As of** for the
  account's latest session.

An account with no session yet says **No session** until its first one, and an
API-key account says **Per token**: it has no plan allowance. An
account on paid credits shows its credits in its details, in Codex credits (a
count, not money): *N credits*, or *Unlimited*. The
usage strip at the foot of the window shows one pill per person, grouped by
provider. Token use and cost are in Tokenomics (below).

### Tokenomics by provider and account

Tokenomics shows Claude Code and Codex apart once both have usage:

- The **Provider** filter appears when both assistants have usage. The
  **Account** filter lists each account under its provider, with *This
  computer's sign-in* for `~/.codex` and *Not recorded* for usage with no
  account, and the sessions table has an Account column.
- The KPI row (Life-to-date, Last 7 days and Cache efficiency) splits each
  figure between the two when both have usage and no filter narrows the
  view. The cost chart draws a line for each when both have spend in the
  range.
- Codex usage belongs to the account whose folder it was written in, and
  Claude usage to the account profile a local session runs under. A session
  resumed under another account profile counts toward
  that one from then on; what it used before keeps its account.
- Tokenomics counts this computer and the Claude Code and Codex tabs on the
  machines you added, as its header says (*This computer*, or *This computer and
  machines*): a session started on a machine outside the app is not counted.
- Older usage, sessions run outside the app and sessions with
  no account profile read *Not recorded*, and usage cannot be assigned by
  hand, with one exception: when a local session that reads *Not recorded*
  is later resumed in the app under an account profile, its earlier usage
  moves to that profile's account too.
- A model with no price yet reads **no price** instead of costing $0, and a
  notice names it and its tokens; its cost is not in the totals.
- The first start after updating sorts your earlier Codex history by account
  once. A notice shows its progress while it runs; the totals are complete
  throughout, and only the split by account fills in.

## Tokenomics, Memory, and the rest

[Every feature in detail](./features.md) has more on **Tokenomics** (cost and
usage) and the **Memory** page, each in a section of its own, and on
**Sentinel**, **Agent tools** (with Vision), **Codex**, the **GitHub panel**,
the **Browser pane** and **Snap**, under *And the rest of the surface*. **Dynamic workflows** is in the Feature
Guide. Codex accounts and code review are covered above.

**Orchestration preview** is the first page on the left rail, where Cloud Agents
was: a guided walkthrough of an orchestrated project in eight chapters (Plan,
Machines, Assignments, First gate, Parallel work, Handoffs, Verification and
Status), drawn from sample data. Walk the chapters with their buttons or the
arrow keys and press a card to inspect it. Nothing in it is real, nothing
starts or is sent, and **Close** in its header goes back to your sessions.

Cloud agents is being replaced in a later version with new features: in this
version no agent starts, and the agents you saved are kept. If you saved any, **Earlier
agents**, with its count, is in the preview's header and opens a read-only
list: each agent's name, how it ended (Completed, Failed, Cancelled or Stopped;
an agent still saved as running reads Stopped) and its date, and,
opened, its prompt, its output and its error if it saved one, with **Copy
prompt** and **Copy output**.

## Best practices

- **Name every long-lived session** (`F2`). It pays off in the tab strip, the
  window picker, and the Transcripts tab weeks later.
- **One config per project/role**, then spin up sessions as needed (with Multi spawn on for
  more than one at a time) — don't create
  a new config for every run.
- **Keep configs as stable templates.** Rename the *session* for per-window work;
  rename the *config* only when the template itself changes.
- **Use per-session accounts** rather than switching your global login, so
  parallel work doesn't contend on one token.
- **Mind the context meter** in the sidebar row; start a fresh session when a
  conversation gets long rather than fighting a bloated context. The meter
  comes only from the session's own status line, so a figure in the
  conversation (a reply that says 100% used, say) cannot move it, and a new
  session shows none until its status line first reports.
- **Testing changes to the app itself?** Run the dev build with `ccc` so it can't
  touch your real config/sessions — see the dev-alongside-prod guide.

## Keyboard shortcuts

These are the defaults; change any of them in **Settings → Shortcuts**. On a
Mac, give **Repaint terminal** and **Capture glyph diagnostic** a shortcut
without Option there.

| Action | Shortcut |
|---|---|
| New config | `Ctrl+T` |
| Close the current tab (session or page) | `Ctrl+W` |
| Next / previous tab | `Ctrl+Tab` / `Ctrl+Shift+Tab` |
| Rename active session | `F2` |
| Toggle sidebar | `Ctrl+B` |
| Paste clipboard image | `Alt+V` |
| Repaint terminal | `Ctrl+Alt+R` |
| Capture glyph diagnostic | `Ctrl+Alt+G` |

These two are fixed: Settings does not change them.

| Action | Shortcut |
|---|---|
| Jump to tab 1–9 (sessions first, then pages) | `Ctrl+1`…`Ctrl+9` |
| Move the focused session card or saved config, or the group whose header has the focus, up or down its list | `Alt+Up` / `Alt+Down` (`Option+Up` / `Option+Down` on a Mac) |

Every right-click and **...** menu is one menu, always inside the window:
the sidebar's, a tab's own, the terminal's, the status bar's **Model** and
**Effort**, Services,
Sentinel, Accounts, Machines, the Agent Canvas's History and review queue, a
tab's notice, **More tabs**, the launch notice, the tip card, the command bar's (a button's, a tool's, **Partner**'s, a
section's, a band's, the bar's own and **Add**'s) and **Snap**'s. In one,
the arrow keys walk every item, including one that cannot be used now (it
says why on a line under it); **Home** and **End** jump; **Enter** or
**Space** presses; **Escape** or **Tab** closes the menu and gives the keys
back to what opened it. On a row with a right-click menu, the menu key or **Shift+F10** opens it.
An item with **›** at its end opens its own menu beside it (**Colour** on a
command bar section, for one): **Right** opens it, **Left** or **Escape** goes back.
An item that asks something before it acts ends in **…**; **End**,
**Delete** and **Remove** are red.

## Removing the app

If you are leaving the app for good, first end the sessions and close the tabs
on each machine you added, then choose **Remove** for it on the Machines page
while it answers: that signs your accounts out there and takes the app's folders
off it. Uninstalling here does not. If you will install the app again and keep
your data, leave your machines as they are.

**Windows.** Uninstall from Settings → Apps. The uninstaller always removes
the program, the updates the app downloaded (`ccc-upd-*` in the data folder's
`updates` folder), the in-app browser's temporary profile
(`%TEMP%\chrome-debug-9222` or `edge-debug-9222`) and any copy of the
installer left in `%LOCALAPPDATA%\claude-conductor-updater`. It ends the
terminals the session helper still holds and removes the helper's folder.

Its second page, **Your data**, names your data and resources folders and
asks once:

- **Keep them** (the default): both folders, the app's own folder of browser
  sign-ins and caches (`%APPDATA%\claude-conductor`) and its registry key
  (`HKCU\Software\AI Code Conductor`) stay, and a reinstall picks up where you
  left off.
- **Remove them**: deletes what the app made in those two folders,
  `%APPDATA%\claude-conductor` and the registry key, so the next install opens
  on first-run setup, and the accounts you added need signing in again. If
  your data folder is not the default one, what the app made in its default data
  folder (`%LOCALAPPDATA%\AI Code Conductor`) goes too: what a first start
  wrote there before you chose folders, and any sessions and logs from before
  you moved your data. Anything else in those folders stays, and so do your
  own `~\.claude`, `~\.codex` and `~\.ssh` folders. From a folder that is not
  named after AI Code Conductor or an earlier name of the app, such as one you
  chose, only what no other
  program makes is removed: names another program could also use (`sessions`,
  `logs`, `CONFIG`, `scripts`, `skills` and the like) stay there, and so does
  the folder, whatever else is in it.

Before it finishes, the uninstaller names in one message any folder it kept.
Whichever you chose, that covers a downloaded update or the in-app browser's
profile it could not remove (a file still in use, say). If you chose **Remove
them**, it also covers any folder where something of the app's stayed: a file
still in use, a name another program could also use in a folder with none of
those names, or a folder it could not read, such as one on a
drive that is not connected. When it left a whole data or resources folder as it is, the
registry key stays too, so a reinstall finds that folder again. A silent
uninstall shows no message.

An uninstall for everyone needs administrator rights, and Windows asks for
them before the first page; the pages then show the folders of the Windows
user who signed in at that prompt. If an install just for you exists too and
you start the uninstaller from its own folder, Windows asks later, after
**Your data**. If it then runs as a different Windows
user from the one who chose **Remove them**, it removes none of the data and
tells you so before it finishes.

A silent uninstall (`/S`) keeps your data unless you add `--delete-app-data`,
which then removes what **Remove them** removes and nothing more. An update
never removes anything. After either choice the uninstaller's own
temporary copy (`Un_A.exe` in `%TEMP%\~nsuA.tmp` or `~nsu.tmp`) stays behind,
because a running program cannot delete itself: Windows removes it at the next
restart only when the uninstall was started as administrator, and otherwise it
stays until your temp folder is cleaned.

**macOS and Linux** have no uninstaller. Deleting the app leaves these
folders; delete them by hand for a clean start, and the app then opens on
first-run setup:

| What | macOS | Linux |
|---|---|---|
| Data folder (the resources folder is inside it by default) | `~/Library/Application Support/AI Code Conductor` | `~/.ai-code-conductor/data` |
| The settings file that names the data folder (`platform-config.json`), readable by you alone | `~/.ai-code-conductor` | `~/.ai-code-conductor` |
| The app's own folder of browser sign-ins and caches | `~/Library/Application Support/claude-conductor` | `~/.config/claude-conductor` |

A data or resources folder you chose at setup is wherever you put it. If the
folder, on any system, belongs to another account of the computer, the app asks
once whether to use it: **Use this folder**, or **Quit**. It asks the same where
Windows does not let your account see whose the folder is. An install from
before the app was called AI Code Conductor can use `Claude Conductor` (macOS)
or `~/.claude-conductor` instead. The in-app browser's temporary profile
(`chrome-debug-9222` or `edge-debug-9222`) stays in the system temp folder until
the system clears it. On macOS and Linux it is in the data folder instead when
that name is taken in the temp folder.

## Troubleshooting

- **CLI not found:** the CLI indicator at the foot of the window is grey while
  the app checks, green when Claude Code is found, and red when it is not.
  Click the red indicator to install
  Claude Code (see [Installing from setup](#installing-from-setup)), or, if
  you only use Codex, switch Claude Code off in **Settings, Accounts**. For Codex, see
  [Installing or updating Codex](#installing-or-updating-codex).
- **A tab reads "Not started" and names a provider:** that provider is off. Turn
  it on in Settings → Accounts, then Restart the tab.
- **A session on another machine says its folder is not there:** the app does not
  make the folder a config names. Make it on that machine, then press the button
  the tab names (**Restart** or **Reconnect**). Or close the tab, choose another
  folder under **Folder** in the config, and start it again: an open tab keeps
  the folder it started with.
- **"The file that says where your data is belongs to the account …" (macOS and
  Linux):** the app does not start, and changes nothing. Make the file it names
  your own, then start the app again.
- **No terminal cursor:** the caret is a thin bar; it shows a hollow outline when
  the terminal isn't focused. (A Claude Code or Codex tab draws no terminal
  cursor, on purpose.)
- **Slow first paint in dev:** use a current build — the boot-time backfill and
  dev source-watcher now run deferred/async.
- **Where's my data?** In the folder chosen at setup. On Windows a **new**
  install offers `%LOCALAPPDATA%\AI Code Conductor`, and an **upgraded** one keeps
  the folder it had, which may be `%LOCALAPPDATA%\Claude Command Center`: the
  installer reads that path from the registry and never moves your data. For
  macOS and Linux see the table under [Removing the app](#removing-the-app). A
  dev build uses a `dev` sub-folder under whichever data root applies.
