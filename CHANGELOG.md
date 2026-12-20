# Changelog

All notable changes to AI Code Conductor (formerly Claude Command Center) are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Generated file — do not edit by hand.** The source of truth is
> `src/renderer/changelog.ts`. After editing that file, run `npm run changelog`
> (CI enforces that this file is in sync via `npm run changelog:check`).

## [2.1.3-beta.42] - 2026-12-20

### Warnings
- Image paste and Snap into a tab through the session helper on a Mac you added now take pictures, the same way as on a Linux or Windows machine. In the app's tests for this release, a whole paste into the real Claude Code and Codex took a picture on an Apple silicon Mac with macOS 26, on a Linux x64 machine, a Linux arm64 machine, a Windows x64 machine and a Windows arm64 machine, each reached from the same type of computer, and from a Windows computer into a Linux in WSL; it was not tried with them on an Intel Mac or another macOS version, so a paste may still fail there. A tab started before this update, or on a session helper from an earlier version of the app, says Image paste not available here, with restart tab under it, and sends nothing: restart the tab. If a paste still does not work on your Mac, copy the picture to it another way (a shared folder, AirDrop or scp) and type its path in the prompt: Claude Code reads a picture from its path.
- The warnings of 2.1.3-beta.40 still apply, except the one about image paste on a Mac, which this release replaces.

> Image paste and Snap into a tab on another machine take one path on every system, a Mac you added included: the picture goes to the machine over the tab's own connection, the assistant's own paste key is pressed once, and the tab says in a few words when it could not.

### Added
- Alt+V, Ctrl+V with only a picture on the clipboard, and Snap into a tab on another machine take one path on every system, in Claude Code and Codex alike: the app sends the picture over the tab's own connection, presses the assistant's own paste key once it is there, and, on a Mac, tells that Mac when the picture's turn is over. A Mac you added takes pictures now; before, it sent nothing. When another picture is still being pasted on that machine the tab waits up to 10 seconds and then says Not pasted: machine busy, with try again under it; when the account is not signed in on that machine's own screen it says Nobody signed in there, with sign in there under it. The key waits at most 15 seconds after the picture is stored, and it is never sent after the connection was lost and came back: the tab says Not pasted: not connected instead.

### Changed
- A session a machine keeps for a tab (an SSH Persistent tab) no longer ends after about 95 seconds when its connection drops. One owner for each machine goes on trying it by itself, one try at a time however many tabs wait on it (quickly at first, then every minute, then every five minutes), and attaches the tab to the program it already runs once the machine answers. It never starts a program by itself. A machine that refuses your sign-in, or whose host key changed, is not tried again until you press Check or open a tab there. While it waits the tab reads Disconnected, and its Reconnect is still the restart it was, so leave the tab alone until it comes back. Any other tab on a machine (a plain terminal, a container, a tmux session) still ends after about 95 seconds, as before.
- The dot in a tab's header, the machine's on a tab on another machine and the part's on a local tab, is no longer green when the app refused to start the tab before it connected (a machine whose last Check failed, a provider that is off): it shows as a ring until the tab is started again.
- A slow start of git no longer holds the window. The address of a session's GitHub repository, the Local Git section, a session's branch and the list of worktrees a launch with the resume picker reads first now ask git away from the part of the app that draws the window, and the window goes on answering while git is slow. The Local Git section keeps what it showed until git answers. A launch with the resume picker goes on without its list after 5 seconds. A repository address git did not answer for is offered again when you open that screen again. On the last version two such starts held the window for 14 and 22 seconds. The diff of a review is not moved yet.
- A tab on a Mac that was kept running from before this update now says Image paste not available here, with restart tab under it, in place of Not on Macs yet. Tabs kept on Linux and Windows machines go on taking pictures as before.
- A command button that sends to every session, and Announce, can now go to only the sessions on this computer or only the ones on another machine. The Broadcast row of the button dialog has a switch beside it, All, Local or Remote, saved with the button; the chooser a press opens has the same switch, with the number of sessions on each side, for that press only; and Announce's box has it above its buttons. Send in Announce now goes at once to the side shown, with no question after it, and Choose sessions beside it opens the chooser on that side to pick by hand. A side with no session is off, and a press is never widened to All. A button shows a small pill that says all, local or remote, and a button saved before this version goes to All, as it did. A version before this one ignores the side and offers All or Choose sessions, as it did.
- The page that was called Logs is now called Transcripts, because it lists your conversations and not the app's own log. Its tab, its row in the left rail, its button in a session's command bar, its group in Settings, its row in Services, its card in the Feature Guide and the tips that name it all say Transcripts, and the Logging switch is now Indexing (Index transcripts in a config's Session behaviour group). Nothing you set changes: a button you hid, a switch you turned off, the days you keep and the conversations themselves read as before. Search the Feature Guide for logs, logging or transcripts and it finds the page. The app's own log keeps its name (Open logs, Show log, Debug Logging), and the notes of earlier releases keep the old one.

### Fixed
- A tab on a machine you added is no longer stopped at Press Check because the last Check could not reach the machine. That Check never got to the machine, so it says nothing of it: the tab starts, and its own connection is the look at the machine. A Check that did reach the machine and failed (a refused sign-in, a changed host key, a helper that did not pass its test) still stops the tab, and Press Check is still what mends it.
- When this computer's own firewall, or a route it forbids, stops the connection to a machine (SSH says Permission denied while it connects), the app now treats it as the machine not answering and tries again, as it does for any machine out of reach. It used to read as a refused sign-in and stop trying until you pressed Check.
- The Resume session dialog, which asks the account when the app reopens a session, no longer has two buttons that do the same thing: Keep this session's account and Launch both started the session on the account shown. It now has Not now and Launch. Launch starts the session. Not now, or Escape, starts nothing and keeps the tab as it was, not started, with its conversation, its account and its place, and says Not started: not now. Restart on that tab asks the account again, and so does the next start of the app. The dialog for a new session is as it was: Cancel closes the new tab. Escape with the account menu open still closes only the menu.
- A session that runs on another machine is no longer read on this computer. The GitHub panel used to run git in a folder of the same name here and open the newest conversation of that folder, so it could show the wrong branch, pull request and changes, or the branch main when there was no such folder. The panel, its Local Git section and the repository field of a session's GitHub settings now ask this computer's records first: for a session on another machine the header and every section but Notifications (the account's, not a session's) say Not read, no repository found here is offered, no sync is started for it, and a session that was moved there stops syncing. A repository you typed in by hand stays saved. The panel's buttons (Merge, Re-run, Ready for review and Reply) send nothing for such a session. A session on this computer is read as before.
- On a beta, Services no longer says Slow for a freeze that an update has already fixed: only the freezes of the version you are running make it say Slow, This week still lists the older ones, and the mark stays until you have seen its row there, which opening Services in Simple does not show; opened from the mark, Services goes to that row, marked with an amber dot.
- A session that a machine you added keeps for a tab no longer drops out of sight when you choose Don't open as the app reopens. The session went on running on its machine, but nothing in the app pointed at it, because only Leave running made an entry for it. It now has its card in the list of sessions left running, as if you had chosen Leave running: click it to resume, and the next start has it again. This is for a tab kept through the session helper on an SSH Persistent connection; a tab started with its connection set to SSH, and a Terminal only tab, end with the app as before and get no card. The session on the machine is not started, ended or attached by the choice.
- A click on an http link in a terminal now opens it in your browser. Before, only https links opened, so a click on http://localhost:3000, the address a dev server prints, did nothing and said nothing. An address the app finds in the text and one a program marks open the same way, and an address that is not http or https (a file, a script, another program's) never opens. An http address with a user name or a password in it opens nothing. A link whose text shows another web address than the one it goes to opens nothing, and a different scheme only (https shown, http behind) counts as another address. A link that did not open now says Not opened in the tab's toast, where it was silent. A link that names the computer it is read on (localhost or its loopback address) in a session on another machine is that machine's own address, so it opens nothing and the toast says On the other machine; forward its port to this computer, then open the address in your browser (right-click the link, Copy link address). An https link of that kind used to open on this computer and now opens nothing as well. A sign-in tab still opens https addresses only, and says Not opened for an http one.

## [2.1.3-beta.41] - 2026-12-20

### Warnings
- The warnings of 2.1.3-beta.40 still apply.

> Logs no longer gets stuck on an older index after the update to 2.1.3-beta.40. Where it was stuck, the list now comes, your sessions are indexed again, and the app no longer keeps one processor core busy in the background.

### Fixed
- The Logs page could stay empty for good after the update to 2.1.3-beta.40, with a placeholder and no message. The one-time step that turns an older index into the list of conversations never ended on some sessions, so nothing more was indexed and one processor core stayed in use until you closed the app. The step now ends, in seconds on an index with a million messages, and starts by itself the first time this version runs, and your index is kept. A conversation you started and closed while Logs was stuck is not in the list until you resume it in a tab; the assistant's own file still has all of it.

## [2.1.3-beta.40] - 2026-12-19

### Warnings
- Image paste and Snap into a tab through the session helper on a Mac you added are still not available: the tab says Image paste not available here, with Not on Macs yet, and sends nothing. Until they are, copy the picture to that Mac another way (a shared folder, AirDrop or scp) and type its path in the prompt: Claude Code reads a picture from its path.
- The Host screenshots switch in Agent tools is gone, with the tool it turned on: a session, one on another machine included, can no longer read a picture from this computer's screenshots folder. A choice saved in your settings stays in the file and does nothing. Alt+V and Snap are unchanged: they put the picture on the machine through the session helper.
- On a Windows machine whose Windows PowerShell has a very large set of modules (the Az modules, for example) and has not yet stayed open there for about 10 seconds since its modules last changed, a step the app runs there in Windows PowerShell, such as an After connecting command or a container config's command on the machine, can take about 25 seconds or more to start, until PowerShell has been open there for about 10 seconds. If steps there are slow, open Windows PowerShell on that machine once, run any command in it and leave it open for about 10 seconds. Once it has stayed open that long, steps there start in about a second.
- The warnings of 2.1.3-beta.39 still apply.

> On Windows, a window that takes no click after a start is much rarer. The title bar's statuses fold into one Statuses button, and a part slides out beside it only for news. Pages open in one page tab. Logs is a list of conversations, each one to read, search, resume and export. A Claude Code tab finds its conversation again where it used to open without it. Closing or updating the app lists the sessions that are still working. A tab on another machine that could not be attached again says Disconnected, with Reconnect. In a test, tabs at work used less processor than in 2.1.3-beta.39.

### Added
- The title bar has a Statuses button, just left of the theme toggle. It opens a list with a row for each group (the app's own, and each assistant you use) and a pin on each. A pinned group is on the bar as it was. A group that is not pinned is folded away, and one of its parts slides out beside the button only when it has news: Services Down, Degraded, Fallback or Slow, a machine whose link is lost while a tab is open on it, an assistant's status page that is not operational, a new breaking Sentinel finding or a Sentinel check that could not run. It goes back when the news clears, never as a toast. While an assistant's group is folded, Sentinel's count on its logo is in its row of the list. A setup page, Title bar statuses, asks once whether they are Hidden (every group folded) or Always shown (every group on the bar); it opens on what you have, so an install that is updated, which keeps every group on the bar, opens on Always shown and a new install on Hidden. Settings, General, Defaults has the same two choices under Theme, and with a mix of pins you set in the list neither is pressed. A pin is kept in your settings.
- The title bar names a machine whose link is lost, and the session that needs it, while a tab is open on that machine: Reconnecting once a tab's link has been on its way back for 10 seconds, Unreachable when a tab gave up its link, which This computer reads Disconnected, or Not reporting when its helper has stopped reporting. Reconnect is beside the session while its machine is Unreachable, and leaves a tab whose link is up alone. Two or more lost machines are one part that says how many. With no tab open on the machine, only its card in Services says so.
- Pages open in one page tab. A page from the left rail opens in one tab at the right end of the tab strip, after your sessions, and the next page you open takes its place. Nothing closes it by itself. Right-click it and choose Pin tab to keep that page as a tab of its own; Close, the x or Ctrl+W closes the tab and goes back to your sessions. A page with a form half filled or a sign-in running is not closed when you open another: it is kept as a pinned tab, with no question asked. Pages are not kept across a restart.
- The Logs page is a list of conversations, not of sessions, with the one you open beside it. The list groups them five ways (Recent, Projects, Machines, Accounts and Dates); a group shows its newest five and More. A conversation that was carried into a new file when it was resumed is one conversation here, and the copy is hidden, not deleted. An outline beside the open one has a tick for each of your prompts. The first start after this update builds the list once, in the background: it is grey bars until then.
- An open conversation in Logs says where it ran (its project, machine, harness, account and when), its prompts, replies, hours of work and runs, and its cost when Tokenomics has it. The chips Messages, Tools and Files show its messages, what it ran or the files its edits touched (Files is empty for a Codex conversation). Chat and Plain draw it as chat or as one line of text for each message, and your choice is kept. A long conversation loads older and newer pages as you scroll or press Older or Newer. A session's Logs pane opens the same conversation in the same view.
- Resume, in an open conversation's head in Logs, opens a tab on the config it last ran on and carries on in it. When the conversation's file is gone the button reads Start from this, and opens a new tab with the conversation's summary (or its first prompt and its last 20 messages, on one line, up to 8,000 characters) as the first message. On Windows, with a Claude Code that is not a native .exe, the message is cut to what its command line has room for, and where hardly any is left the tab opens without it and says Not sent: text refused. On Windows a percent sign in that message stays as written instead of being read as a variable's name, and an exclamation mark stays as written too. When Resume cannot work it is off, with its reason beside it: No config, Other machine, Live, Already running or No folder.
- Export, beside Resume, saves a conversation as Markdown or JSON, or copies its text exactly as Plain shows it. An export takes the place of a file only when it is whole. Export all, in the page's More, writes each conversation as a Markdown file into a new folder inside the one you pick, never over a file already there, and says how many it saved and how many failed.
- Logging has one group of its own in Settings, General, after Sentinel: the Logging switch that was in Security, one Index switch for each assistant you use, Index subagents, Keep for, and the index's Size with Reclaim space and Delete all (Clear index is gone from Security). Turning Logging or an assistant off stops indexing its running sessions at once; turning one on applies to sessions started after. When the app was started with Logging off, turning it on takes effect at the next start of the app. Size and Delete all work with Logging off too.
- Keep for removes old conversations from the Logs index: choose 1 year, 90 days or 30 days, and a dialog says how many that takes, with Export first, Delete and Cancel; when an export leaves some out, the dialog says how many were not exported and the button reads Delete anyway. Forever, the default, removes nothing. It never touches a conversation you are in now and never runs on a timer: it works when you choose it and when the app starts. When the app was last open more than a week ago, or the computer's clock has gone back, it deletes nothing at that start and deletes at the next start at least a day later; a gap of more than 60 days between two starts waits again. A conversation that Claude Code's or Codex's own files no longer hold is gone for good once it leaves the index, which is what Export first is for.
- Services, Advanced has This week under Freezes today (betas): the causes that froze the app in the last seven days, each with how many times it came and how long it held the app, a New mark on a cause the week before did not have, and Copy for the rows. When a cause keeps coming back (3 times, or 60 seconds, in the week), or a background process of the app uses over 5 percent of a core for six hours in a row, the Services part of the title bar says Slow in amber, once for each cause until you open Services, and never as a toast. A stable build shows none of this.

### Changed
- Sentinel remembers which findings you have opened it on, so a folded bar slides its part out for a finding it has not shown you and puts it back once you have opened Sentinel. The list is remembered across restarts, the newest 200, and an update shows an existing breaking finding once.
- Search in Logs shows its matches in the list, with the word marked, and they stay until you clear the field; the conversation you have open stays open. / puts the cursor in the field, Escape clears it, and Up and Down move through the rows.
- An open conversation's More in Logs has Rename, Open project folder (on a Mac, one that may be a bundle is shown in Finder), Open in Tokenomics and Delete; the page's More has Export all, Logging settings and Delete all. Delete is off while a conversation is live. Delete all keeps, of a live conversation, only what was written since its tab, or the app, last started, so one that was resumed loses its earlier part from Logs. Both ask first, and remove the app's index only, never Claude Code's or Codex's own files.
- Closing or updating the app now lists each session it would end that is still working or has background tasks, with its state, Tell session and Go to tab. Tell session types a closing note into that session (stop background agents, write a resume prompt, then say ready). Nothing waits on it, because an agent can take minutes: end the session yourself first, or close anyway. Closing asks each session on this computer to exit and stops what still runs after 5 seconds; an SSH session its host does not keep is disconnected at once; an update ends the sessions it does not keep at once. The app never answers Claude Code's question about background work for you. The window goes as soon as your sessions start to close, and no longer waits on screen for them to end.
- On the Accounts page each card's harness pill now names its assistant, Claude or Codex, beside its logo. While you have accounts of both, two chips after the views, Claude and Codex, list only that assistant's accounts; press the pressed one again for both.
- Services in the title bar says Slow for a freeze that is slow now, on every build, in place of the beta Froze toast: one freeze of 20 seconds or more, or three of 5 seconds or more ending within 10 minutes of each other. A press opens Freezes today, which every build lists now, with a Copy report in its header. A freeze with nothing in flight says whose it was: App when the app's own work used most of it, PC busy when the PC was loaded or the app's watchdog could not run, and Not tracked when it was a wait inside Windows.
- Services in the title bar says Down, Degraded or Fallback only after 10 seconds, so a service that comes back at once says nothing. This computer's card in Services says which tabs its session helper keeps running for you while the app is closed or a tab is waiting to be taken over: Kept, and their names.
- The update check asks GitHub's public address only, and once more after 3 seconds when that gets no answer, so a check takes at most 23 seconds. The GitHub CLI is no longer used to check for an update or to download one; the rule that nothing is installed without the release's CHECKSUMS.txt is unchanged.
- The older way of starting a tab on another machine, over ssh with tmux, is removed from the app. A tab there starts through its machine's session helper, or starts nothing and says why on the tab. Your saved configs are read as before, what an older version left on a host is not touched, and a session an older version left running under tmux is still ended from the update's Machines page.
- While tabs work, the app uses less processor than 2.1.3-beta.39 did. A build of this release from before the move back to Electron 44 was measured: about a third less with 10 or 25 tabs at work, about a sixth less with one, and the same with tabs at rest.

### Fixed
- On Windows, the app's window could ignore every click and key after a start, though it was drawn, until you closed the app and started it again. It came in a few starts in a thousand since 2.1.3-beta.33, which moved the app to Electron 45. The app is back on Electron 44, where it is much rarer but not gone: once in several thousand test starts. Known issues in the Feature Guide has the way out if you meet it. Your accounts, sign-ins, saved passwords and settings are read as they are.
- A Claude Code tab restored after the app restarts, or restarted from its status line, now carries on with its conversation when that conversation is kept under the tab's own folder but its first recorded folder is one inside it: the tab used to open without it. When a conversation still cannot be found, a restored tab says Conversation not found, with Pick one, which restarts the tab with the list of conversations open, and a restarted tab opens that list. Where the list cannot start on this computer (its script is missing, or on Windows there is no node.exe it can start), the tab says Conversation not found without Pick one, and the toast's hover says to type /resume in the tab.
- A tab on another machine that could not be attached to its session again now says Disconnected in its toast, with Reconnect, and Reconnect on its status line is the one control that takes a press. Before, it ended with a grey exit line and told you to press Restart, which could not attach it again. Restart on a tab there that has ended now starts it again.
- The Not restarted notice on a tab on another machine no longer stays once the tab runs again: it goes with the tab's next start, and when a later Restart goes through. Updating helper, which could stay the same way, goes with the tab's restart too.
- The CLI dot at the bottom left no longer starts red while Claude Code is installed. It is grey while it checks, then green, and turns red only when a second check about two seconds later says the same.
- Tokenomics keeps the sessions you loaded with Load more when you leave its page and come back to it: it used to show the first 50 again.
- Stopping the browser, turning Vision off or closing the app while the browser is still starting no longer leaves a browser running. What is left: closing the app on Windows before the session helper has said that it started the browser, or a session helper that gives no answer, when that browser can run until the browser is next started.
- A slow or stalled drive holds the window in fewer places: following a Codex session's transcript, saving your usage figures and reading again the small files about your web sign-ins, machines, saved configs and canvas reviews no longer wait for it there, and usually neither does the access check made when an account's sign-in is backed up or a setting is saved (a save still waits for that check when the app has not checked the folder since it started, or when the drive has left the check unanswered three times). Other file reads and writes still do, among them the backup itself and the search that finds a new session's transcript, so a drive that does not answer can still hold the window.

## [2.1.3-beta.39] - 2026-12-17

### Warnings
- No remote tab takes the usual SSH path any more: one the session helper cannot run starts nothing, and its tab says why. Opens a shell, with Edit config: the After connecting command of a Claude Code or Codex config opens a shell as another user or on another machine (su, sudo -i, ssh, a tmux or screen attach). Add that machine, or that user on it, as a machine of its own on the Machines page, point the config at it and remove the command, or make the command one that ends. No password sign-in, with Edit config, or Update ssh, with Check: the app cannot give the config's saved password here. Sign in with a key, or update ssh and press Check on the Machines page. Then Restart the tab.
- A tab whose session an older version left running under tmux is attached to that session and says Under tmux, with End. It shows the terminal only: no status line, no needs-you signal, none of the app's tools and no image paste. End ends that session and closes the tab; Restart ends it and starts a new session with all of those.
- A tab in a container now ends when the container's shell ends or when you close it, and is not kept on its machine. It no longer carries on at the machine's shell; the partner terminal beside it stays on the machine.
- Start stopped (a container's mode in its config's Runs on) now starts the container when it is stopped and then opens a shell in it; it no longer attaches to the container's main process, so the tab shows a shell and not what the container prints. A config that relied on that output should run its command from After connecting instead, which runs on the machine first (the next note), before the tab enters the container.
- A config that runs in a container (its Runs on) and has an After connecting command of its own now runs that command on the machine first, as a step of its own through the session helper, and starts the container only when the command ends with exit status 0. A command that fails says Command failed, with Retry, keeps its output above, and starts nothing in the container; end a command that can fail for a harmless reason with ; true. The saved sudo password never reaches the command, so a sudo in it asks in the terminal. What the command exports (DOCKER_HOST, say) does not reach the container's engine; the Feature Guide's known issue says where to set it on the machine instead. A config that names its container on its machine runs its command on the machine too.
- The warnings of 2.1.3-beta.38 still apply, except the one about saved shapes that start on the usual SSH path: none does now.

> New config and Edit config open one editor, where you pick the machine and type none of its address. Every remote tab now runs through the session helper, and one it cannot run starts nothing and says why. On a Linux machine, a Mac or a Windows machine, a tab in a Linux container now starts through the session helper, and each machine keeps its containers. A config's own After connecting command beside its container now runs on the machine first, and the container opens only when it succeeds. The Agent tools page has a row for each tool, with its state and the machines using it. Logs opens a long conversation at once and no longer shows unsupported entry rows. Tokenomics does no work while its page is closed. The Cloud Agents page is now the Orchestration preview.

### Added
- New config and Edit config open one editor, in place of the session dialog. Claude Code, Codex and Terminal are tabs at the top; below them are the name and its colour, the machine (This computer, or a machine you added), the folder, the account for a Codex config, and Model and Effort as menus for Claude Code and Codex. More holds Permissions, Secrets, Startup, Session behaviour and Organise, each saying what is set in it while it is shut. Nothing the old dialog set is gone.
- A tab in a container runs through the session helper. A Claude Code, Codex or Terminal only config whose Runs on is Container now starts through it on a Linux machine, a Mac or a Windows machine with a Linux container. The app places the helper in the container for the tab and removes it when the last tab there ends. A tab that cannot start says why: Stopped, with Retry; Not found, with Edit config; No engine, with Check; Needs sudo password, with Edit config; Not supported, for a Windows container or one without the assistant installed. The app's own tests show this on a Linux machine with Docker (x64 and arm64); a Mac with Docker Desktop, a Windows machine with Docker Desktop and podman are built the same way and have not been tried on a real engine.
- A machine keeps its containers. The first start after this update writes each container your saved SSH configs name onto its machine: its name, engine, mode, sudo and shell, never a password or a folder. The update page lists them under each machine. No config is changed, and nothing is run on a machine or in a container to do it.
- A config that keeps a password now signs in through the session helper with an ssh older than OpenSSH 8.4 on macOS and Linux, and on Windows from an app folder whose name has a letter outside plain ASCII (a user name with an accent, for example). Check reads the ssh again, so an ssh you have updated is seen without restarting the app.
- The Cloud Agents page is now the Orchestration preview, first on the left rail and on its tab: a guided walkthrough of an orchestrated project in eight chapters, from Plan to Status, drawn from sample data. Nothing in it is real, nothing starts or is sent, and Close in its header goes back to your sessions.
- The agents you saved with cloud agents are kept. If you saved any, Earlier agents, with its count, is in the header of the Orchestration preview and opens a read-only list: each agent's name, how it ended and its date, and, opened, its prompt, its output and its error, with Copy prompt and Copy output. An agent still saved as running reads Stopped. Nothing starts or changes, and your saved list is left as it is for 2.2.

### Changed
- A config on another machine is made by picking the machine: its address, port and user come from the machine you added, so none of them is typed. A config that names a machine you have not added shows it as its own row, Needs helper. Browse picks a folder on This computer only; on a machine the folder is typed.
- In a config's Runs on, a container its machine keeps shows the machine's engine, mode, sudo and shell, and a change to them is saved on the machine and on the config. Saving a config that names a container its machine does not keep yet adds it to the machine.
- A saved sudo password is the container engine's alone: the machine's sudo reads it to run the engine and it goes nowhere else. A Windows machine has no sudo, so it is never sent to one.
- An After connecting command now runs through the session helper on fish, csh, tcsh and other login shells outside the sh family, and on a Windows machine whose SSH shell is Git Bash or cmd.exe. One that ends in a shell of your own user (nix develop, nix-shell, poetry shell, pipenv shell, scl enable, or a plain bash, zsh or sh) has the assistant start inside that shell. Not on a machine whose login shell is fish, csh or tcsh, nor on a Windows machine: there the tab starts nothing and says Opens a shell.
- The Agent tools page says On or Off beside every switch: Agent tools at the top, then a row each for Vision, Codex review, Claude review and Host screenshots. The Agent Canvas has a row and no switch: it is always on while Agent tools are on, and one you turned off in an earlier build is on again. In use on shows each machine's mark and name; point at one for its sessions.
- Settings, General no longer has Built-in Tools: its switches are on the Agent tools page, and the account reviews use is in Settings, Accounts.
- Turning Vision off now stops its browser, and turning it on starts it. Start browser in Services says when Vision or Agent tools is off.
- An off switch on the Agent tools page, on the Providers card in Settings, Accounts and in the GitHub panel now has a thin ring, so it reads as off.
- A Logs transcript opens at once: its newest page loads first, so a long one no longer takes over ten seconds or ends in couldn't load. Deleting a conversation or clearing all now gives the space back on disk.
- Logs reads live only while a Logs view is on screen. With none on screen, a running session's transcript is read about once a minute, and a view that opens catches up, so a conversation can trail by up to a minute until then.
- A session on another machine says the machine's name over Not read in its Logs pane, and its Logs button reads the machine's name, then not read. That session's conversation is not read.
- Tokenomics does no work while its page is closed. Opening it reads what changed since last time, and a minute after you leave it the work stops. Services reads it as asleep, with Wakes on open on its Restart. Usage stays with the account it was spent on, also when a session changes account.
- A page that is not on screen does no work. A dialog opened on a page (Add account, Add profile, the question before you sign out of a provider's own sign-in) hides with its page when you switch tab and is back when you return; the identity editor in Settings, Accounts closes when you leave the page.
- A finding from Sentinel's analysis of release notes is now a warning; breaking is kept for what the app checks itself, such as a Codex older than it supports. Each finding has Dismiss, which removes it for good (Re-run does not bring it back; Mute can be undone), and the arrow beside it shows what was found.
- The not-responding window comes up only after the app has been silent for 20 seconds; the tray icon still turns amber after about 10. The window now follows Windows' dark mode, and changes with it while it is open.
- The app no longer puts a CI failed note in a session's prompt by itself when a GitHub workflow run fails: the built-in CI Self-Heal channel rule is removed. The GitHub panel still shows the run.

### Fixed
- A password or secret argument the keychain refuses to save is no longer marked as saved: the tab says it was not saved and the config goes back to what it was. A copy made with Duplicate no longer says Saved for a password, a sudo password or a secret argument it does not hold, and a config moved off Terminal no longer keeps its secret-argument mark.
- Default Working Directory in Settings is now used: a new config's Folder starts with it. It was saved and read by nothing.
- Logs no longer fills a transcript with grey unsupported entry rows. They were Claude Code's internal records; they are no longer kept, and the first start after this update removes the ones already stored, once, in the background (one 2.4 GB index became about 0.5 GB). No prompt, reply or tool call is removed.
- When a session ends, the rest of its transcript is read into Logs however much was unread. It stopped after the first 16 MB before.
- Tokenomics switched off in Settings now reads off in Services, with Off in Settings on its Restart. It read stopped, as if it had failed.
- Sentinel no longer calls Codex's change to -c and --config breaking. A finding already shown for it closes at the next start; one you muted stays muted.
- The most common cause of the app freezing when the drive holding its settings file stopped answering is gone: the settings are now answered from memory. A change made to the file by hand while the app runs can take a little while to show. Other file reads can still wait on a stalled drive.

## [2.1.3-beta.38] - 2026-12-13

### Warnings
- A remote tab whose machine is not added on the Machines page no longer starts on the usual SSH path: it starts nothing and says Needs helper. Press Install on its toast to add the machine from the tab's config, then start the tab again.
- A few saved shapes the session helper cannot run yet still start on the usual SSH path, and say Usual SSH path on the tab every time: a Claude Code config in a container, a post-connect command on a login shell outside the sh family or one that opens a shell of its own, some post-connect commands on a Windows machine, a password sign-in the app cannot answer here, and a session already under tmux, until it ends. The Feature Guide's Known issues lists each, with what to change.
- A container session an older version left under tmux whose sudo asks for a password is not ended by End on the machines page: it shows Needs sudo and the command to run on that machine.
- Claude Code and Codex sessions through the session helper is turned on once by this update, even where you had turned it off. Turn it off again in Settings, General, under Terminal; it then stays off.
- The warnings of 2.1.3-beta.37 still apply.

> Every remote tab now runs through the session helper: there is no remote sessions setting and no old path to choose. A tab that cannot start says its state on the tab, with the one action that mends it, and the first start after the update lists each machine your saved SSH configs reach, to install the helper there. Claude Code and Codex sessions on this computer start through the session helper by default, and on Windows they outlive a crash: each comes back running in its tab at the next start within 30 minutes. The Conductor MCP page is now Agent tools, behind a spanner on the rail, and Start browser and Stop browser are in Services. Every right-click and ... menu is one menu, with the same keys and words. Every session's status bar has Model and Effort menus, and a Codex session's shows the account's credits. A command button can show in Selected configs, and a Command button can hold several secrets by name. On Linux a terminal now closes with the app.

### Added
- One remote path. The Remote sessions through the session helper setting is gone, with its row in Settings, and a value an earlier version saved is never read: every SSH tab goes through the session helper on its machine, but for the few shapes the helper cannot run yet.
- A remote tab that cannot start says its state in its terminal and in its toast, with the one action that mends it on the toast's button and the whole reason when you point at it: Needs helper, with Install; Not checked, with Check; Helper update failed, with Retry; No helper build; Saved password not usable, or Runtime not valid, with Edit config; Launch not made, with Check. A tab on the usual SSH path says Usual SSH path, with End when its own session is under tmux.
- Install, on a tab whose machine is not added, opens Add a machine on the Machines page, filled from the tab's config. Nothing connects until you press Connect there, and nothing is installed until you agree.
- Once, at the first start after this update, a Machines page follows the notes, listing each machine your saved SSH configs reach, with its configs. Install asks the same question the Machines page asks before anything is installed, Install all asks it for each machine in turn, and Skip leaves a machine for its tab's Install. A session an older version left under tmux is listed under Sessions, with End to end it. Continue records what you left as skipped, and the page is not shown again on this computer. Nothing an older version saved is rewritten, but for End: a session it ends leaves the saved list of running sessions.
- On Windows, after a crash, or when the app is ended in Task Manager, each Claude Code and Codex session the session helper holds on this computer comes back running in its tab at the next start, on its own account, with nothing asked: the same session, not a resumed one. A held session waits 30 minutes for the app, not 2. A tab whose session ended in the meantime is offered in Resume, and the restore notice says it stopped once it is back.
- On Windows, with the session helper on, the tray icon counts down the 30 minutes a held session waits for the app after a crash, and turns red in the last 5. A small notice says once when the app closes or stops answering, with Open app. Task Manager names each keeper AI Code Conductor session keeper. A Claude Code or Codex session now waits 30 minutes through an app update, not 2.
- Claude Code and Codex sessions on this computer now start through the session helper by default, on a new install and on update. Turn it off in Settings, General (Claude Code and Codex sessions through the session helper); an off stays off. On Windows, the first time, one quiet notification from the tray says your sessions are kept there, and the tray turns amber when the app's window or page stops answering, its notice saying your sessions are safe.
- The Conductor MCP page is now Agent tools, behind a spanner on the rail: one row each for Vision, the Agent Canvas and Code review, with the machines whose sessions are using that tool now (This computer, or the machine's name, and the count of its sessions there) and its switch. Code review has its two switches there, Codex review and Claude review, and pointing at one that cannot be on says why. One switch in the header turns them all on or off. The Vision row also has the Host screenshots switch, which keeps an off you saved in Settings or onboarding.
- A button can show in Selected configs: pick them under More, Shows in.
- A Command button can hold several secrets, each by name: write {secret:NAME} where its value goes.
- Every session's status bar has Model and Effort, each a menu: Model lists the current models with older versions under More versions, and Effort only the levels the running model runs, its tick that tab's own (a level picked on one tab no longer shows ticked on another). Claude Code types /model and /effort as before. On Codex 0.164.0 or later a pick applies at once; on an older Codex both open Codex's own picker; a Codex session that is not running keeps the pick for its next start. The Codex Model pill and model list on the bar are gone.
- The Codex model picker now also offers the models a signed-in Codex account's own list has, before your installed Codex carries them. That list is read in an account no session is open on, and its models are kept for 7 days; Privacy and data in the Feature Guide says when.
- A Codex session's status bar shows the account's credits after its 5-hour and weekly meters, where a Claude session shows extra usage, and stops waiting for a window Codex does not report; the usage strip at the foot of the window does the same for a Codex account in use on this computer, and the Accounts page shows the credits of an account that reports no window. The Codex part of its header has the same refresh as a Claude session's, which checks both sign-ins again, and Pick a conversation is now a choice in the Restart warning.

### Changed
- A config that saves a sudo password while its post-connect command calls no sudo by that name, and one on a Windows machine with a post-connect command, now go through the session helper, and that sudo asks in the terminal (Sudo asks in terminal). An SSH Persistent tab on a Linux machine whose logind gave the Check no answer goes through the helper not kept (Not kept). A machine last checked by an older version starts no SSH Persistent tab until you press Check.
- The Conductor's tools come from one list for a session on another machine: a tool not on it is neither listed nor run there, and the log says why. Every tool such a session had before is on the list.
- The Agent tools button on the rail has no dot: the Services pill and its MCP server row say whether the tool server is running.
- The MCP server row in Services shows Port, Up and Restarts in Advanced, and its menu has Start browser and Stop browser for Vision's browser, which the Agent tools page has not. The event log now lists the MCP server's own events (each start with its port, a start that failed and why, Relaunch, and a stop) and, under This computer, the session helper's: starting, ready, failed or not installed with the reason, and off.
- The update hand-over notice and the Machines page use the tab's own state words: Needs helper, where they said Machine not added, and Not kept, or Not checked with Check, for an SSH Persistent machine.
- Every right-click and ... menu in the app is now one menu, with one look, arrow keys and Escape, always inside the window, and one set of words: the sidebar's (a session, a saved config, a group's heading, Quick Start's, New, the sidebar's own, a dock card's and a remote session's card), a tab's own, the terminal's, the status bar's Model and Effort, Services, Sentinel, Accounts, Machines, the Agent Canvas's History and review queue, a tab's notice, More tabs, the launch notice, the tip card, the command bar's (a button's, a tool's, Partner's, a section's, a band's, the bar's own and Add's) and Snap's. An item that cannot be used now says why on a line under it, an item that asks something before it acts ends in an ellipsis, and End, Delete and Remove are red. The arrow keys walk every item, Escape and Tab close the menu and give the keys back to what opened it, and a press outside a menu closes it without reaching what is under it, so a right-click outside a menu never pastes into a terminal. Switch account, in a session's right-click menu, opens its accounts beside the menu instead of unfolding them in it: Right opens them, Left or Escape goes back. Compact view is on the sidebar's own right-click menu (and in Settings), no longer at the end of every sidebar menu. The command bar's menus say where a button or a section shows as the button dialog does, All configs or This config only, and Show in, Move to section and Move open beside the menu, and Show in and Move to section tick where the button is now. The command bar is always one row: the One row and Two rows choice is gone from its menu and from Settings, and a bar saved with two rows shows every button on one row, the rest in N more.
- Start session lists your accounts as Switch account does: Not in use first, then In use, the least used this week first, each with its weekly use and its hours to reset.
- New button opens on the kind you picked last, Prompt the first time. Shows in reads All configs or This config only, Where it runs shows only when there is a choice, and the line a button types is shown again. The notes list groups its notes under All configs and This config only.

### Fixed
- On Linux, a session no longer keeps running unseen after the app crashes or is killed: its terminal now closes with the app, unless the session helper holds it.
- Security: the dependency updates of the 2.1.3 releases since 2.1.2 also fix these publicly known vulnerabilities, by package, each by its CVE id or, where it has none, its GHSA id: @hono/node-server (CVE-2026-118663); cross-spawn (CVE-2026-137197, CVE-2026-137199); dompurify (GHSA-cg2g-xh64-v4q7); qs (CVE-2026-110816); zod (CVE-2023-54404).
- Compact, Model and Plan mode now work in a Codex session on a model the app had not heard of, such as GPT-6.3-Astra, which the model list now has. Model, Effort and the session card show the model and its reasoning level as Codex names them, and the usage chip says GitHub Copilot.

## [2.1.3-beta.37] - 2026-12-13

### Warnings
- A throwaway account whose day has already passed becomes inactive the first time this version starts. Make it active again in Accounts if you still want it picked; it then stays active.
- The warnings of 2.1.3-beta.36 still apply.

> An account whose usage window has passed its reset with no newer reading now says No reading since reset, with the age of its last reading, instead of 0%. Refresh reads that one account now. Most sign-in links the app opens go to a private window of your default browser, and a Claude sign-in on this computer or a Codex sign-in that ends as another account is caught (the Codex one once the app has read that account's sign-in). A saved config starts on the account it last ran on. On Windows, with the session helper on, an icon in the notification area says what became of your sessions when the app stops answering or closes. A sidebar group moves by dragging its header, the command bar has a Compact view, a font change reaches the terminals already open, and a freeze the app never comes back from leaves its own record. Canvas decisions no longer ask you to type in one the agent still gets, and an approval can be taken back. Codex up to 0.177.1 is tested, and Cloud agents is being replaced in 2.2.

### Added
- Compact view, in the command bar's right-click menu, draws each command button as its symbol alone, in a square the size of Announce, so more buttons fit on the row before N more. Point at a button for its name. A button that sends to every open session, carries a secret or runs on This computer keeps that mark in a corner, and Announce keeps its own colour and its place first. The choice is kept between runs.
- Refresh, on the card and in the details bar of an account in that state, reads that one account now, at most once a minute and never while a rate limit pauses its host. If its sign-in has lapsed, or Anthropic refused it, it says so and offers Sign in: nothing renews a sign-in, and a refused one is not sent again until the account is signed in again.
- A throwaway account becomes inactive on its day. Making it active again in Accounts sticks, and a later day arms it again. The primary and the last active account are never changed, and a running session is left alone.
- A sign-in link the app opens for you opens in a private window of your default browser, so the sign-in does not start from the browser's own saved sign-in: Chrome, Chromium and Brave in an incognito window, Edge in an InPrivate window, Firefox in a private window. This covers every link in a sign-in tab on this computer; every link in a sign-in tab on another machine but a Claude account's own sign-in link, which still opens in that account's own window in the app when this computer holds it; the sign-in link of a Claude account this computer does not hold or that signs in with SSO; and the address a Codex sign-in shows in Accounts. Private windows of one browser share one session while any of them is open, so close the others first.
- On Linux, a Codex browser sign-in on this computer opens in that private window too. Elsewhere it opens your normal browser, as before.
- In the sidebar, drag a group by its header to move it, with all its sessions, above or below another group, in Running and in Saved; a group of one session or config moves too. Alt+Up and Alt+Down on its header move it one place. The tab bar follows the same order, and the order is kept.
- A freeze the app never comes back from now leaves its own record. A watcher of its own writes it down while it lasts, with the file and the drive the app was waiting on, and writes down a drive the app keeps its files on that stops answering. When the app had to be ended during a freeze, the next start says Not responding, for how long and from when, on the tab you are in, with Copy report. Stable builds do this too.
- On Windows, with the session helper on, AI Code Conductor has an icon in the notification area that stays when the app stops answering or closes. It is green while the app runs, amber when the app is open but has sent nothing to its sessions for over a minute, and red when the app has closed while Claude Code or Codex sessions are held, with how long until they end: just under two minutes after the app went, or at once when the app is opened again, which the icon says (after an update the new version keeps them for their tabs instead). Its menu has Open AI Code Conductor, and End all sessions, which asks first. The icon goes once the app has closed with no session held.

### Changed
- Editing a Codex config shows the account it last ran on. Pick another account there and the config starts on that one next time.
- Deleting an account, or archiving a Codex account, takes it off every config, so nothing starts on it again. An account only made inactive is kept: a config goes back to it once it is active again.
- Where no private window can open (another default browser, or one the app cannot find), the link opens in your normal browser and the tab or dialog says Normal window, with the reason on hover.
- A tab's header shows its groups in one order in every tab: the app's (the account and the Watchdog), the assistant's, where the session runs, then GitHub. A tab on this computer now has a Local group with This computer, as an SSH tab has its machine; it turns green with a link mark, Local-Persistent on its hover, while the session helper on this computer holds the session.
- Cloud agents is being replaced in 2.2 with new features. The Cloud Agents page now says so and nothing else, and no cloud agent starts. An agent that was running when you updated is not resumed. The agents you saved are kept as they are, for 2.2.
- Sentinel judges Codex as it judges Claude Code: a Codex newer than the app was tested with raises no warning of its own, and the analysis of its release notes says whether it breaks anything. Its Checks still show the version found against the newest tested. Settings, Accounts and Set up Codex no longer call such a Codex newer than tested, and a warning an earlier version left for it closes at the next start. A too-old finding, shown as breaking, now closes once Codex is updated and Sentinel checks again.

### Fixed
- A change to the terminal font, Font Size or Line Height in Settings now reaches the terminals already open, not only the ones opened after it. Each keeps its scrollback and its cursor, and a terminal on a tab not on screen takes the new size when it is shown.
- A saved config starts on the account it last ran on, on This computer and on each machine through the session helper, so a start after Don't open or after a crash, and after Switch account, no longer goes back to the config's first account or the primary. Each config keeps its own, and a restored tab keeps the account it was saved on.
- A usage window past its reset with no newer reading shows No reading since reset and the age of its last reading, never 0%, on the Accounts cards and bar and in Switch account. Such an account sorts after every account with a known figure, there and in Sentinel Auto.
- A tab through the session helper no longer files another account's usage under its own. A reading whose windows disagree with the account's held reading is refused, a start on another account does not replay the earlier account's figures, and an attach to a kept session files its usage under the account the session was launched on.
- What earlier betas filed under the wrong account is repaired once. An account's first full reading clears the other account's points and the false reset from its weekly history, and the readings of removed accounts are dropped at start. Removing an account now drops its readings too.
- Menus that open from a button or a line, such as the three-dot menus on the Machines and Accounts pages and the Accounts page's right-click menu, no longer close by themselves when something else in the window scrolls (the tab strip bringing a tab into view, for one). They move with the button or line they opened from, and still close when you scroll with the wheel or a touch drag, click elsewhere or press Escape.
- A Claude sign-in on this computer that ends as another account than the one it was for is caught at once: the account keeps its name, its card shows Other account with Sign in instead of a reading, and its tab says Other account and stays open for a sign-in as the right account.
- A Codex sign-in is now checked against its account by the ChatGPT account it names. Sign in again as another ChatGPT account becomes a new account for you to name, one that is another account here already is refused, and an account signed in again in its own folder as another one is held until you confirm it (a sign-in that is already another account here cannot be confirmed: see Known issues in the Feature Guide). On a machine, a sign-in tab that ends as another email shows Other account. An account set up before this version is checked from its first Check sign-in, or from a Sign in again while it is still signed in, which reads its sign-in first; that first reading is taken as the account, unless it is already another account here: Check sign-in then holds the account, and Sign in again goes by the new sign-in.
- In Settings, Font & Size, the size sliders (Size, each region's Size, the terminal's Font Size and Line Height) no longer jerk the window while you drag them. The value and the sample line follow the slider, and the new size is saved and applied once, when you let go; each arrow or Page key step takes effect at once.
- A canvas decision a Claude session is still waiting to take, two minutes after you filed it, no longer shows on the canvas as one the agent did not get, with a suggestion to type it in yourself. It was never dropped: it still goes in on its own as soon as the prompt reads ready, and typing it as well made the agent get it twice. The canvas and the tab say it is still waiting.
- After you approve a canvas, which completes it, telling the agent in chat that the approval was a mistake and to go back to a version now works: the agent brings that canvas back with the version open for review. With another canvas of the session open, the agent says to use Reopen on its row in the Canvas library instead.
- In a Codex session that sends turn events, a canvas decision it could not take because it was busy or showing a question no longer shows on the canvas as one the agent did not get, with a suggestion to type it in yourself. The app writes it again when the session's turn ends, and typing it as well made the agent get it twice. The canvas and the tab say it goes in when the next turn ends, or to clear the input box or answer the question, then press Send again.
- In a Codex session that sends no turn events (its hooks not trusted for the account, or the HTTP Hooks Gateway switch off), a canvas decision it could not take because it was busy or showing a question no longer shows as still waiting on the canvas and the tab: nothing writes it again there. Press Send again, or type it into the session yourself.
- A canvas decision a Codex session's prompt could not confirm, that was too tall for it, or that a question interrupted just after the line was typed, is no longer written again when the session's turn ends. The canvas hands it to you (send it or clear it in the session, or type it in), and doing that as well made the agent get it twice. Send again stays on the canvas.
- The time an error box waits for you is no longer recorded as a freeze.
- Codex 0.174.0 and later draw a line above and below their prompt when they get no answer in time to their question about the terminal's background colour. The app normally answers that question itself, at once, for a Codex session on this computer; a session on another machine waits for its tab's answer, which can come too late. Where Codex drew the lines, the app did not read its prompt as ready, so a prompt button, a canvas note or a Watchdog retry was not typed into it. The app now reads that prompt as it reads earlier versions, and a text holding an emoji is confirmed as Codex shows it, where before it could be taken back as not shown. Codex 0.174.0 and later also take an Enter that comes too soon after a typed text as a new line, so the app now waits a moment before pressing it, and says a text was sent only once Codex's prompt is empty again; before, a prompt button, a canvas note, an Ask Conductor question or a Watchdog retry could be reported sent while it stayed in the prompt.
- Codex up to version 0.177.1 now counts as tested: Sentinel's Checks show it in range, not newer or untested, and a closed Codex account's usage card fetches a fresh reading instead of showing its last one.
- A Terminal only tab on another machine opens in its config's folder; a folder not on the machine opens your home folder, with one line. Over the usual SSH path, a config with an After connecting, run command still opens in your home folder.
- A session helper that a slow start on this computer left running is now ended when the app finds it, instead of running on until its own clock ran out. A helper start that fails now gives the helper's own reason, in the log on this computer and in the tab's note on another machine, where a note a Windows machine prints first used to hide it or cut it short.

## [2.1.3-beta.36] - 2026-12-12

### Warnings
- A session on a machine whose session helper is older than this version shows a line of dashes in that machine's Usage, and Sessions adds up only the sessions that answered. Restart that tab to start it on this version's helper.
- Going back to 2.1.3-beta.35 runs a command button set to This computer in the partner on the session's machine, as every partner button ran there before: that version does not know where a button runs. On a session on another machine, a button with a secret set to This computer is greyed there.
- A Sentinel account you never chose now means Auto: each assistant is checked on its usable account with the most weekly allowance left, where before Sentinel used the primary account for Claude Code and the review account for Codex. Choose an Account for each in Settings, General, under Sentinel, to keep one.
- The warnings of 2.1.3-beta.35 still apply.
- To go back to 2.1.3-beta.35, download its installer from the GitHub releases page and run it over this version.

> In the Services overlay's Advanced view, a chevron reads where the CPU and memory go, once, when you press it: the app itself, apart from its helpers, and each machine's helper and sessions. Nothing reads usage in the background. Sentinel opens beside Services, one row for each assistant you use, and its result shows on that assistant's group in the title bar; it never opens by itself. A session on another machine has a second partner terminal, on This computer, and a command button runs where its short dialog says: on that machine or on This computer. A session is now ended and cleaned up where it was left running or kept what it held: a start that fails after its process launched, a broken input or output, and a process that ends without reporting it. On Windows a registry that does not answer no longer holds the app's start for good.

### Added
- In the Services overlay's Advanced view, the chevron after App (its whole line) reads the app itself on this computer, once: the AICC app's total, then main (the main process and its services), window and GPU, each with its CPU and memory and the time it was read. Press it again to close it; opening it again reads again.
- Each machine card in Advanced has a chevron after its name that reads that machine, once: its Helper, then Sessions, their total and one line per session, named and coloured as in the sidebar. It is off while the machine is not healthy; a machine lost while it is read closes its read, and one already read keeps its figures. A figure that could not be read is a dash.
- The session helper (0.4.0) answers that read: its own CPU and memory and its session's, measured only when asked, with nothing kept between reads. A session on Windows leaves out the console host beside its terminal, and one on Linux or macOS a program it started that made a session of its own.
- Sentinel opens where Services opens, under the AI Code Conductor group in the title bar, and one of the two is open at a time. It has one row for each assistant you use: its version and one result (checking, not checked, breaking, warnings, untested, info or no issues). Open a row for its findings, its checks (the version found against the newest tested, the models found against the ones the app knows) and the account it ran on.
- Each assistant's group in the title bar carries Sentinel's result for it: a red count of breaking findings, or an amber count of warnings. Press it to open Sentinel at that assistant's row.
- Each assistant is checked on its own account. Settings, General, under Sentinel, has one Account for each assistant you use, Auto first. When a check stops for the account you chose (a limit, signed out, inactive), its row offers Use with the best other account, and one press chooses it and checks again.
- A session on another machine has a second partner terminal, on This computer. Partner opens a menu of the two, the machine by its own name and This computer, and both stay open. The header above a partner names where it runs, switches between the two, shows its folder and goes back to the assistant; while a partner is in view, the Partner button is green and reads the assistant's name.
- A command button on a session on another machine runs where you choose: on that machine, or on This computer. Where it runs, in the button's dialog, offers the machine by its own name and This computer. A press of a button set to This computer opens This computer's partner, brings it into view and types once its shell is up, and the button ends in a small This computer mark. Hovering a button on such a tab shows where it runs; a tab on this computer has one partner, and every button runs there.
- A command button's secret reaches a shell on this computer only: on a session on another machine, a button with a secret set to the machine is greyed with this computer only, and This computer's partner takes it. A Windows program such a button starts is checked, and its output captured, in your home folder here, never in the session's folder on the machine.

### Changed
- In Advanced, a machine card's line of figures starts with Helper, so its CPU and memory are not read as the app's.
- When the window is short, the Services overlay's sections scroll under its head, and fade at the foot while there is more below. Opening a usage read brings it into view.
- Sentinel never opens by itself, at startup or after a check, and the Auto-open findings panel setting is gone. Its dot in the title bar is the worst result of the assistants you use, and its hover says it in a few words.
- In a Sentinel row, a finding has Mute and Open: where it meets the app, the version it started in and its evidence, with Copy. Copy report, in the menu, copies a section for each assistant, the open row's first.
- The button dialog is short: New button or Edit button with the button itself beside it, one switch for Prompt, Command or Page (a new button opens on Command, and its icon and colour follow until you pick one), its label and its prompt, command or page, then Where it runs. Icon, colour, section, where it shows, arguments, secret, Send to all and page watch are under More. Ask Conductor is no longer in the dialog.
- The upgrade review in the button dialog is one line: each reason in a few words, the whole sentence when you point at it, its one-click fix, and Keep. Settings, Custom Commands lists each button's kind, where it runs and where it shows in a few words.
- The marks on the command bar say less: one Partner terminal mark opens the shell buttons, a button that runs on this computer from a session on another machine ends in the This computer mark, and the badge that named the machine is gone.

### Fixed
- The Services overlay stands 8 px under the title bar, and a long note in its head ends in an ellipsis.
- Security: the dependency updates of the 2.1.3 releases since 2.1.2 fix these publicly known vulnerabilities, by package, each by its CVE id or, where it has none, its GHSA id: @hono/node-server (CVE-2026-126210, CVE-2026-126343); @modelcontextprotocol/sdk (CVE-2026-104850, CVE-2026-111767, CVE-2026-111768, CVE-2026-111769, CVE-2026-111771, GHSA-f897-62hf-6gxq); body-parser (CVE-2026-111181); cross-spawn (CVE-2026-137198); dompurify (CVE-2026-140391, CVE-2026-144292, GHSA-c6gr-qvv4-5v3f, GHSA-mrv2-3pqr-j5jr); electron (CVE-2026-115570); fast-uri (CVE-2026-110095, CVE-2026-110180, CVE-2026-110306, CVE-2026-110725); hono (CVE-2026-111757, CVE-2026-126355, CVE-2026-126356, CVE-2026-126357, CVE-2026-126358, CVE-2026-126359); ip-address (CVE-2026-111997); katex (CVE-2026-103923); proxy-addr (CVE-2026-90711); source-map-js (CVE-2026-93749); ws (CVE-2026-140009). The Electron update (Electron 45) carries Chromium's and Node's security fixes, as listed in Electron's own release notes.
- Check for Updates now says Couldn't check, with the reason, when it could not ask GitHub, instead of Up to date, and links to the Releases page.
- A tab restarted as a different kind (for example Claude Code to a terminal) now lets go of the old session's account watch, gateway token and per-session files as soon as the old process ends, instead of keeping them until the tab is closed.
- Closing or quitting a session whose process ends without reporting it now finishes the session's clean-up a few seconds later, once the process is confirmed gone, instead of never.
- A session that fails to start after its process has launched is now stopped and cleaned up, and its tab is told it ended, instead of leaving the process running unseen.
- A session whose input or output breaks (a broken pipe or an I/O error) is now ended and cleaned up, instead of left running with nothing able to reach it.
- A session's effort level is now forgotten when the session ends mid-turn, so it can no longer carry over to the next session in the same tab.
- A session's canvas capture timing is now released when the session ends.
- On Windows the app no longer waits for good at start, with no window, when the registry does not answer (an antivirus scan, for one): each registry call now has a time limit. When the registry still does not answer where your data is, the app says so and closes, and never shows first-run setup in its place.

## [2.1.3-beta.35] - 2026-12-11

### Warnings
- On Windows the app now chooses the sandbox for each Codex session it starts (Unrestricted has none), and it can differ from the one you chose in Codex. A session gets the non-admin sandbox where it gets neither the MXC sandbox (Codex older than 0.162.0, or the app's check of MXC on this computer had not passed when the session started) nor the administrator sandbox, which the app gives only where one is already set up for its Codex account; a Codex session on another Windows machine always gets it.
- On the non-admin sandbox, the Codex versions read so far (0.153.4 and 0.155.1) ask before every edit on Standard (answer yes and the edit is made) and fail every edit on Auto, and PowerShell, Codex's usual shell on Windows, does not start in it, so commands can fail too. So use Standard, or update Codex to 0.162.0 or later to be given the MXC sandbox where the app's check of it passes. That check answers in the background: a session started just after the app, Codex or Windows was updated can start before it has, so restart that session to be given MXC where the check passes.
- Restart on a session's status line opens a short warning first, and there is no separate update pill or Restart menu. Restart on the Sandbox setup failed, Sandbox setup asked, Sandbox unavailable and Started without app tools toasts restarts the session at once, without that warning.
- The app no longer locks your Claude Code folder to your account at each start: it leaves the folder's access as you and your other programs set it, so access another program gave itself there stays. The files the app writes there that hold a session's access tokens are still locked to your account.
- Going back to 2.1.3-beta.34 ends the sessions an update kept running, as closing the app does. If 2.1.3-beta.35 stopped without closing normally (a crash, for one) while one of them still waited for you to open its tab, 2.1.3-beta.34 also ends it at its start, where 2.1.3-beta.35 would keep it, because it reads what 2.1.3-beta.35 left behind as a crash's. Before you go back, open those tabs in 2.1.3-beta.35 and let their work finish.
- The other warnings of 2.1.3-beta.34 still apply.
- To go back to 2.1.3-beta.34, download its installer from the GitHub releases page and run it over this version.

> A fixes-only release: starting a session no longer freezes the app when another program has given itself access to your Claude Code folder, and the sessions an update kept running are no longer ended by the start after one that did not finish. On Windows the app now chooses Codex's sandbox, so a Codex session no longer stops at Codex's question about it, and a Codex 0.172.0 session whose status line wraps onto two rows takes the app's prompts again in most cases.

### Changed
- If a Codex session still shows Codex's sandbox setup, its tab says so in a toast out of the status line: Sandbox setup, with how many minutes it has run and Stop, which ends the session. If the setup failed, or Codex asks how to set up its sandbox, the toast says so with Restart, and the next start uses a sandbox that needs no setup. If Codex could not run a command in the MXC sandbox, the toast says Sandbox unavailable with Restart, and the next start uses the next sandbox; a session that re-attached after the app restarted or updated shows it only once that session is restarted. A Codex session on another machine through the session helper shows the same toasts. Nothing is typed into those screens. An administrator sandbox already set up for a Codex account is left in place.

### Fixed
- Starting a session on this computer no longer freezes the app for many seconds, or for minutes, when another program has given itself access to your Claude Code folder. The app no longer locks that whole folder to your account at each start: it leaves the folder as you and your other programs set it, and locks to your account only the files it writes there that hold the session's access tokens, prepared in the background ahead of the start. Each start waits for its own, so tabs started together each get theirs; only if they cannot be made at all does that session start without the app's hooks or tools, and its tab then says so, with a Restart.
- After an update where you chose Keep running, a start of the new version that did not finish (the app was closed, crashed or was ended while it started) no longer makes the next start end the sessions the update kept: the next start keeps them for their tabs, and the tabs take them over as usual.
- A Codex session on Windows no longer stops at Codex's question about how to set up its sandbox, and no tab sits on Input disabled until setup completes. The app now chooses Codex's sandbox for every Codex session it starts on Windows: MXC where the installed Codex is 0.162.0 or later and the app's check of it on this computer passed, else the administrator sandbox where it is already set up for that Codex account, else the non-admin sandbox, which needs no setup. The app never starts a new administrator setup. A cloud agent run takes its sandbox by the same rule, and a Codex review, the session analysis and Insights run on the non-admin sandbox. A Codex session on another Windows machine runs on the non-admin sandbox.
- On Codex 0.172.0, a Codex session whose project folder is too long for one row of Codex's status line takes the app's prompts again, where that status line fits on two rows. Codex wraps the folder onto a second row, and the app did not recognise that screen as Codex ready for a prompt, so it typed nothing into the session and a prompt sent from the app said not sent. A status line on three rows or more, one that wraps at a space inside the folder or just before the conversation's title, or one cut beside a character of the folder name that is not a letter, digit or ordinary punctuation (such as a Chinese or Japanese character or a long dash), is still not recognised: widen the pane.

## [2.1.3-beta.34] - 2026-12-11

### Warnings
- Restart is now the one control for restarting a session: the separate update pill and the Restart menu are gone, and every press of Restart opens a short warning first, so a restart is never one click. Nothing restarts by itself.
- Closing an SSH tab on the usual SSH path while it waits at its password prompt can hold the window for about 5 seconds, then the window answers again. Nothing is lost and it ends by itself.
- Switch account lists only the accounts signed in on the tab's machine. For another account, press Other accounts, at the end of the list. Pressing Sign in there leaves the dialog open over the tab: close it to reach the sign-in prompt.
- The other warnings of 2.1.3-beta.33 still apply.
- To go back to 2.1.3-beta.33, download its installer from the GitHub releases page and run it over this version.

> The Memory page is one tree of Claude Code's memory and rules, for this computer and each machine you added. One Restart, at the right of every session's status line, restarts the assistant where it runs, here or on a machine, and applies a waiting update after a short warning; the separate update pill and the Restart menu are gone. After an update where you chose Keep running, a notice says what came back. Claude Code starts with the tab's name as its session name, and /rename in it renames the tab. On a beta, a freeze of 5 s or more shows Froze on your tab, with Copy report. Ask Conductor on Claude Code 2.1.337 or later has a band of your machines and accounts, and /machines and /accounts panes.

### Added
- The Memory page is new: one tree of Claude Code's memory and rules on each machine. A card for This computer, then each machine you added, read through its session helper (counts and sizes only), or Not read with when it was last read. Each card has the global rules, shared by all your accounts, and a row for each project: its rules files (AGENTS.md says Not loaded where Claude Code does not read it), its notes, its MEMORY.md as a pie against the 200 lines or 25 KB Claude Code loads (Near limit, Over limit), the sessions running there now and the accounts they are on. A moved project's memory says Left behind. Open a project for its files, In index or Not in index, with Open, Reveal and Copy path; Delete stays on This computer's notes. Search finds any file by name. The dashboard, its charts and the reading drawer are gone, and so is the list of each Codex account's own memories.
- The app records each freeze: when its main process is held for 2 s or more, or its window stops answering, one line goes to freezes.jsonl beside app.log, saying how long it lasted and what was running. On a beta it also holds the stack the app was in. On a beta, Services, Advanced lists today's freezes, and a freeze of 5 s or more shows Froze N s on the tab you are in, with Copy report. A stable build records freezes and shows nothing.
- Claude Code now starts with the tab's name as its session name, on every kind of tab, and keeps it through Restart, resume and an account switch. Rename the session with /rename in Claude Code and the tab takes the new name, on this computer, over SSH and on a machine through its session helper. Codex takes no name at its start, so its tabs keep the app's name.
- Ask Conductor has a look of its own on Claude Code 2.1.337 or later: the app's mark in its welcome, Conducting while it works, Ask Conductor in its empty prompt, and a band above the prompt with your machines online, their session helpers healthy or needing a check, and your accounts by their week, live from the app. /machines and /accounts show the same figures as a pane; Esc, or the same command again, closes it. They only read, the session answers questions about them from the same figures, and only the Ask Conductor session has any of it. An older Claude Code, or Ask Conductor on the other assistant, starts as before. In its header the sentence under the title is gone, and Past discussions is a small pill.
- One Restart, at the right of every session's status line, on this computer and on another machine alike, for both assistants: it ends the assistant where it runs and starts it again on the same conversation. An SSH tab under tmux and an SSH Persistent tab through the session helper now really restart too, where before they only attached again; a tab whose machine keeps its session has Reconnect beside it for that. The separate update pill and the Restart menu are gone, and the caret in a session's header keeps Pick a conversation.
- Every press of Restart opens a short warning first, Restart session, with the session's state (idle, working, or idle with its background tasks), the update it applies and, on another machine, the machine. Tell session asks the session to stop its background agents and write a resume prompt; nothing restarts until you press Restart, and nothing ever restarts by itself.
- With an update waiting, Restart says so beside it, then installs the update where the session runs, on this computer or on its machine through the session helper, says Updating while the terminal stays live, restarts, and says Updated with the new version. An update that fails ends nothing: the toast says Update failed and why, with Retry, and Restart without update in its More menu. Both assistants' updates are advertised: Claude Code's when it says one is installed or available, and the other's when its newest stable release, read every few hours while it is on, is newer than the one installed.
- On the Machines page, Other machines has a menu (the three dots) with How it works, which opens the Feature Guide on its Machines card.
- In Services, an MCP server that could not start says why (for example Port 19333 is in use), with Relaunch beside it: that starts the MCP server again, without restarting the app. A hooks gateway running in the app's own process says how many times its process exited.
- After an update where you chose Keep running, a notice at the top right of the tabs says what came of them, only when there is something to say: how many tabs are back and how many kept running, each SSH tab that waits for a click with why it was not kept, and the terminals and sessions that start when you open them. A session that stopped in the update because its session helper ended while the app was closed is named first, in amber, and restarts with its conversation. A tab's name in the notice goes to that tab; Start the rest starts every tab still waiting without switching to it, and Dismiss puts the notice away.

### Changed
- Closing a remote tab asks Close and its name?, with where it runs, and two choices: Leave running, to reattach later, or End session, which stops it there. Close tab leaves it running; with End session picked the button reads End session, in red.
- The confirmation before a session starts on an account the app has not verified is shorter: Start and the session's name?, with where it runs, then the account and not verified. Use another account, in its More menu, opens Switch Account for that tab; Open Accounts is there too.
- Hiding tips or Ask Conductor from the sidebar asks with one line, Show it again in Settings, and Hide.

### Fixed
- Saving the open tabs and changing a machine you added no longer hold the window while the disk catches up: the flush to the disk runs in the background, and the save still completes before it is reported.
- Installing an update no longer holds the window while the app's settings folder is locked to your account: that now runs in the background first. Closing the app starts it in the background too, so a close is usually not held either.
- Text typed into a tab with no program running (before it starts, or after it ended) is now dropped at once, instead of being kept in memory and thrown away when the tab started again. The log names the tab and the number of bytes.
- Text typed just after a quick Restart is no longer run by the shell before the program starts, or lost: it is given to the program once it starts.
- In Running, the session cards line up on one left edge again: since 2.1.3-beta.33 the cards in a section sat a step to the right of the cards in a group or under Ungrouped. A section's own headings still sit a step in. The rows in Saved line up on one left edge too, in a section, in a group or under Ungrouped.
- Tokenomics, Logs and Conductor MCP no longer show an old Sentinel note in their header: Sentinel closes the notes it no longer lists, once, and shows what it finds in the title bar only. Tokenomics now says This computer in its header, the one machine it counts, and its notices and settings are short states.
- A Claude Code tab on Windows that the session helper holds now uses the helper for its hooks and its Conductor tools from the moment it starts. Claude Code could read its settings before they were switched to the helper, and then sent its hook events, its start included, the old way.
- Restarting an SSH tab under tmux no longer reads as the session ending on the Services page: the end of its old connection counts as the restart.
- Installing or updating no longer ends a running copy of the app without first asking it to close when another program opens or closes a window at that moment.

## [2.1.3-beta.33] - 2026-12-10

### Warnings
- Ctrl+1 to 9 and Ctrl+Tab now follow the sidebar's order, as the tab bar now does, so a number can open a different tab than it did in 2.1.3-beta.32. They also switch tab from inside a terminal, so a program in a terminal no longer receives Ctrl+3 to Ctrl+8 (the Escape and other control keys they type) or Ctrl+Tab.
- The GitHub button over the corner of the terminal is gone. GitHub is now the last group in each tab's header: press it to show or hide the GitHub panel, or to open Configure GitHub for this session. Ctrl+/ still shows or hides the panel.
- The Ungrouped heading in Running no longer has Close. Close those sessions one at a time with Close session in a card's right-click menu or the tab's close button, or Ctrl+click several cards (Cmd+click on a Mac) and press Close All.
- Image paste and Snap into a tab through the session helper on a Mac you added are not available yet: the tab says image paste is not available and sends nothing. Until they are, copy the picture to that Mac another way (a shared folder, AirDrop or scp) and type its path in the prompt: Claude Code reads a picture from its path.
- The Agent Canvas cannot open a page by its file path for a session on another machine, because the file is on that machine and the canvas reads only this computer's folders. Ask the agent to send the page itself instead (canvas_render with the page in html, not htmlPath). A built site on another machine cannot be shown yet.
- After an update, each machine you added can read Needs Check on the Machines page until a tab starts there or you press Check, while its session helper is from an earlier version. Either one installs this version's helper there; a tab that starts there waits for that first.
- Claude Code keeps each conversation with the account that started it, and stops one resumed on another account at its own question, This session belongs to another account, with Exit Claude Code picked. Switch Account asks first: Carry conversation, or New conversation; if you carry it, choose Copy to the account and continue at Claude Code's question (or Continue, and don't ask again, where Claude Code offers it): Exit Claude Code, picked when the question opens, ends the session.
- The other warnings of 2.1.3-beta.32 still apply.
- To go back to 2.1.3-beta.32, download its installer from the GitHub releases page and run it over this version.

> Switch Account lists your accounts by their week: the ones not in use first, the least used at the top, each with its weekly share and the hours to its reset, and the account on a session's status line opens it. The Accounts page shows each account as one pie of its week. The sidebar, the title bar and the tab headers are redrawn from one design: a long sidebar list gets a Search, a Compact view draws the sidebar at about half the height, and the tabs follow the sidebar's order. A tab that is re-attaching or restarting shows it, Copy buttons on claude.ai work in the app, and a conversation carried to another account keeps its background workflows resumable. Built on Electron 45 (Chromium 156, Node 24).

### Added
- Switch account, in a session's right-click menu, lists the accounts signed in on the tab's machine in two groups, Not in use first and then In use, each with the least used of its week at the top. Each account shows a pill with its share of the week, coloured as the Accounts page colours it, and the hours to its reset. Other accounts opens the same list as a dialog with every account: one not signed in on the tab's machine has Sign in, which signs it in there, and one that cannot be used is shown with nothing to press, its reason when you point at it. Pressing the account at the far left of a session's status line opens that dialog too. The notice that an account is not signed in on a machine is now this dialog, and the question before a conversation is carried is its title and three answers: Carry conversation, New conversation and Cancel.
- The Accounts page shows each account as one pie of its week, with the share used beside it. A red 5h mark shows beside the pie only while the 5-hour window is used up and the week is not. The small graphs and bars are gone, from the cards and from the Usage rows of an account's bar. Cards keep one width in two columns that do not stretch (one column in a narrow window), so opening the bar moves no card, and a card lifts a little under the pointer, as a machine's card does. A running account with no reading says No reading.
- The sidebar is redrawn. Every group heading has one small style, its name as you typed it, with a count. Under Saved and Running is one row: Search, New and Select. Search is there only while the list is longer than the panel: type part of a name, Up and Down walk the matches, Enter goes to one and Escape clears. A saved config is one line, the same in Saved and in Quick Start: a click starts it, or opens it while it runs, and its other actions are under More and on a right-click. Ask Conductor and the tip are cards at the sidebar's foot, and the tip card counts the tips you have not seen, with Next.
- Compact view, ticked in the sidebar's right-click menu or switched on as Compact sidebar in Settings, General, draws the whole sidebar at about half the height with smaller text. It is one setting, kept between runs.

### Changed
- The title bar's status pills are joined groups, each led by its logo: Services and Sentinel together under the app's logo, and one group for each assistant that is on. Sentinel switched off is a ring with nothing to press, and a healthy dot is green. The bar no longer tints during an outage: the part that is not well says so. A session helper that needs you turns the Services dot amber, beating a few times, and pointing at Services says the state in words.
- A tab's header is one row of groups that never wraps: the app's, with the account the session is on (press it for Switch account) and the Watchdog; the assistant's, with its web sign-in and its CLI; SSH, with the machine (its address when you point at it); and GitHub. While a tab is re-attaching, restarting or disconnected, the account, figures and controls on its status line dim and take no press.
- The tabs follow the sidebar's order, as it changes: each section's groups and sessions, then the groups in no section, then the sessions in no group, and Ask Conductor last. Ctrl+1 to 9 and Ctrl+Tab follow the same order.
- A tab whose session is re-attaching or restarting shows its lamp as a ring on its tab and in its header, and grey dots on its sidebar card, each filling in when the session is back. Restart on the status line reads Restarting until then.
- One colour rule for every share used: green under 50%, amber from 50%, red from 90%, on the Accounts page, in Switch account and in the dots of the minimal multi-account footer, so a dot at 50% to 69% now reads amber where it read green.
- Switch Account with Carry conversation keeps background workflows resumable: their journals go with the conversation to its new session id, on this computer and on a machine through the session helper, so a workflow started before the switch still resumes by its run id.
- The Machines page has a close cross, as the Accounts page does. A tab no session helper holds has End, asked first, beside Go to tab. Each machine's accounts are listed least used of the week first, as the Accounts page orders them. Add a machine opens on its Address field, and every time of day reads on the 24-hour clock, as the Services overlay writes it.
- The resume prompt, Announce and its session chooser say less: a state and a few words, with the reason when you point at it. The buttons of Close the app match the rest of the app's dialogs.
- Built on Electron 45 (Chromium 156, Node 24). Dependency updates include this round's security fixes.

### Fixed
- Copy buttons on claude.ai now work in an account's browser pane and its Artifacts window. Only a page on claude.ai may write the clipboard there, and nothing may read it.
- The multi-account footer stays one row on a narrow window: what does not fit folds into +N, so the terminal keeps its height.
- The Services overlay takes the focus when it opens, so Escape closes it however you opened it, and gives the focus back to Services.
- A session card names its model from its first draw (Fable 5.2, not the name in its config). A running Quick Start or saved row that runs one at a time has no start control that does nothing; Start another on it opens the Multi Spawn prompt.
- Ctrl+1 to 9 and Ctrl+Tab switch tab from inside a terminal too: Ctrl+3 to 8 and Ctrl+Tab went to the terminal as control keys and did not switch tab. After a restart and Resume, the first time you open a restored tab its terminal has the keyboard.

## [2.1.3-beta.32] - 2026-12-09

### Warnings
- On Windows, a Claude Code tab now starts without PowerShell when Claude Code is the native install. What your PowerShell profile sets in the environment still applies: the app reads it in the background and applies it to each start. If something your profile sets up is missing in a Claude Code tab, turn on Settings, General, Terminal, Start in PowerShell, and restart the tab.
- Copying from a Claude Code or Codex session now joins a command the CLI wrapped over several rows into one line. At narrow widths, a code block's next line can join the line before it. Shift+right-click a selection (Shift+Ctrl+click on a Mac), then Copy as shown, to copy exactly what is on screen.
- On Windows and Linux, a right-click made while Shift is still held after a Shift+drag selection now opens the terminal menu, with Copy first, where it used to copy at once.
- Pictures are no longer kept on disk. The pictures earlier versions kept in the screenshots folder stay there until you press Clear in Settings, Custom Commands, Snap; the app deletes none of them by itself, and Delete screenshots automatically is gone.
- After this update, each machine you added can read Needs Check on the Machines page until a tab starts there or you press Check, because the session helper changed. Either one installs this version's helper there; a tab that starts there waits for that first.
- A canvas decision (an approval, or a version sent back) reaches the agent at the end of its turn only in a Claude Code tab the session helper holds. Every other tab gets it at the session's idle prompt instead: a Claude Code tab on this computer that the session helper does not hold, a tab on the usual SSH path, every Codex session, a tab whose session helper is older than this version until you restart that session once, and a Claude Code tab the session helper holds on this computer that started while the HTTP Hooks Gateway was off, until you turn it on and restart the tab. A tab's note can say to turn the HTTP Hooks Gateway on and restart the tab to get it at the end of the turn. That works for a Claude Code tab the session helper holds; for any other tab on this computer it changes nothing in this version. No decision is dropped any more: one that waits says why on its tab and on the Agent Canvas.
- What held four canvas decisions at Claude Code's prompt on 6 December is not known yet. The app now logs the rule that held a decision and says it on the tab and the Agent Canvas, with Send again and Copy.
- Claude Code keeps each conversation with the account that started it, and stops one resumed on another account at its own question, This session belongs to another account, with Exit Claude Code picked. Switch Account now asks first whether to carry the conversation or start a new one; if you carry it, choose Copy to the account and continue at Claude Code's question (or Continue, and don't ask again, where Claude Code offers it): Exit Claude Code, picked when the question opens, ends the session.
- Image paste into a Claude Code tab the session helper holds on this computer is changed in this version, not fixed: the app now reads that tab's screen from the session helper, and the hint says why a picture was not seen. If a picture does not show, check the prompt for [Image #1], or the conversation if you sent it, and, if it is not there, press Alt+V in the session.
- An update onto this version from 2.1.3-beta.27 or earlier still asks you to resume your sessions, once, because those versions do not mark the tabs they save for an update. You see the resume prompt and, with Settings, Accounts, Resuming sessions set to Ask each time, the account question for each tab. On Windows, if the update kept Claude Code or Codex sessions running, answer the resume prompt within five minutes of this version opening, and each tab's account question within five minutes of that tab first showing, or those sessions are ended. An update from 2.1.3-beta.28 or later reopens your tabs by itself, with nothing asked.
- On a Windows machine you added (a preview, off by default) that the app reaches with an SSH key, Windows cannot protect or read saved data for your account there, because a key sign-in never gives Windows your password, which that protection is unlocked with. A CLI that keeps its sign-in that way cannot sign in on that machine, or cannot read its sign-in at the next start. Reach that machine with its password instead: keep the password saved in its config, and leave the key out of your SSH configuration for that machine, both to sign an account in there and for the sessions that use it.
- Not tried by the app's tests, so not yet known to work: two computers of different systems (a Mac app reaching a Windows machine, for example, or a Windows on Arm app reaching an x64 Windows machine); a domain account, written DOMAIN\user or user@domain; signing in to Claude Code or Codex with a real account, on any machine; the installed app, so neither the signed app's own key for saved passwords on Windows nor its Keychain item on a Mac; Windows 10, and Windows 11 on x64; a real Windows on Arm PC, and the app on Windows on Arm reaching another machine; a Mac app reaching a machine on your local network, for which macOS asks for its Local Network permission (the tests reach their own computer, which needs none); WSL as a Windows machine's SSH shell; the usual SSH path to a Linux machine or a Mac with a folder or home folder that holds a space or an apostrophe, over a real connection (the lines it types there were run in real shells on the test computers); security software that flags encoded PowerShell commands; Codex's hooks running on a Windows machine, where no Codex account was signed in; the app's window with a PowerShell as a Windows machine's SSH shell; and image paste, Snap and account sign-in on a Windows machine over SSH, whose PowerShell ran only on the test computers themselves.
- Signing a Claude Code account in on a Mac you added (a preview, off by default) has not been tried with a real account. Claude Code on a Mac keeps its sign-in in the Mac's keychain when it can, a session over SSH finds that keychain locked, and the app reads the sign-in from a file in the account's own folder there. If Claude Code's sign-in over SSH does not leave that file, the account reads as not signed in on that Mac, and a tab with no account, which runs on the Mac's own sign-in, may show Claude Code's Not logged in screen. Terminal only tabs and partner terminals there are not affected.
- A Claude Code tab over SSH is matched to one of your accounts by the email in the .claude.json file in your home folder on that machine. If you run Claude Code there with a CLAUDE_CONFIG_DIR of your own, signed in as another account, the tab's status line still names the account in that .claude.json file, so the Accounts page shows the tab's figures on that account's line and counts it In use. Leave CLAUDE_CONFIG_DIR unset on that machine for the tabs the app opens.
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- The app no longer renews a Claude Code account's sign-in. Claude Code renews it when you next open a session on that account. Until then an idle account whose sign-in has lapsed shows its last reading, marked as an estimate, and use made elsewhere on it does not show.
- On Windows, choosing Keep running at an update keeps the terminals and the Claude Code and Codex sessions the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly. The update dialog counts the sessions it keeps running and shows each one.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code or Codex account in on a Linux machine (a preview, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.31, download its installer from the GitHub releases page and run it over this version. Each machine you added then needs a Check there before its tabs go through the session helper again, because 2.1.3-beta.31 does not update the helper on a machine by itself.

> The Machines page is rebuilt as cards with a bar on the right: each machine by its own name, with its VMs and containers, and Add a machine by its address. The Accounts page shows each account as a card, ordered by its week. The session helper on a machine you added updates itself after an app update, and kept tabs re-attach with their screen held back until they draw. The Services overlay shows the session helper on every machine, with its health and use. Pictures are no longer kept on disk, a Claude Code tab on Windows starts without PowerShell, a long command copies as one line, a tab's notices rise from its status line, and the sidebar is refreshed.

### Added
- The Machines page is rebuilt as cards. This computer's card is full width on top and the other machines stand two to a row (one in a narrow list). A card shows the machine's name and state, its system and architecture, the VMs and containers on it, its sessions and how many accounts are signed in or in use there. Press a card for its bar on the right: Running, VMs and containers, Accounts and Software, and for another machine also its Name and Address, Connection, and Last seen with Check. All, Reachable, Needs Check and Not reachable, each with its count, replace the search, Kind and Sort.
- A machine is named after itself: the app reads the machine's own name when it reaches it, and a machine that took a saved config's name in an earlier version takes its own at its next Check, unless you named it. Rename it in place, with the pencil on its card or the Name field in its bar; an empty name gives it its own name back.
- Add a machine starts from the machine, not a saved config: its address, user, port, Key file or Saved password, and a name. Fill from config fills the form from any saved SSH config, an inactive one included. Add looks at the machine first, writing nothing there, and finds one added already at that address (Already added as its name, with Open); the install question then names the system it found. With Key file, type the path of a key or Browse for it; left empty, your own SSH keys are used. A tab on the usual SSH path does not use that key file: put it in your SSH configuration for that machine. With Saved password, type the password, or leave it empty and answer ssh's own question when the app first connects; it is kept in the app's credential store for that machine. A form filled from a config that keeps a password uses that config's password when you type none. Where the system has no credential store, Saved password is refused and Key file still works.
- The Services overlay is rebuilt. Simple, the default, gives each of the app's services one row and each machine's session helper a card: This computer, then every machine you added, by its own name, with its state, its sessions and the CPU and memory its helper reports. Advanced opens every row and card, a helper's last half hour of CPU and memory among them, and adds PTY integrity, the Session Watchdog and the event log. The overlay opens in the view you chose last. A failed helper on this computer has Start, a machine that needs you has Reconnect, and a card's menu has Open machine, which shows that machine on the Machines page. The Services pill in the title bar turns amber, with no word, while the helper on a machine you added needs you; point at it for which one.
- VMs and containers on each machine: Hyper-V, WSL and Docker Desktop on Windows, Docker and Podman on Linux, UTM and Docker on macOS, each with whether it runs and how many VMs, distributions or containers it has and runs. Only counts are read, never a name, and nothing is started or asked for. This computer's are read when the page comes to the front and on Refresh, whether the session helper is on or off; another machine's are as of its last Check. A count that could not be read in time says Not visible.
- A machine's Accounts list on the Machines page shows only the accounts signed in or in use there, as a count that opens, each with Open in Accounts; another machine's rows have Sign out. Remove is in the bar's menu and End on a session's row, and each asks first, with Keep it focused. Signing an account in on a machine, and Adopt, moved to the Accounts page.
- The Accounts page shows each account as a card, two to a row (one in a narrow list); the overview tiles are gone. A card has its usage mark (the 5-hour window over the week), its role (Primary, or a provider's Default), the hours to its reset as one number (Resets 100 h) and its sign-in, with a sign in button when that has ended and the app can sign it in again. In In use, Available and Not usable now, accounts are ordered by their week, and a card is judged by its week, and by its 5-hour window only while that is used up and the week is not.
- An account's bar has a Machines row: how many machines it is signed in on (2 signed in), opening the list of them, each with Open, which shows that machine on the Machines page. Its menu signs the account in on another machine, or offers Adopt where a machine holds a folder an earlier install of this app left. Rows that needed a sentence now say a short state, with the sentence when you point at it.
- The session helper on a machine you added updates itself. After an app update, the first tab that starts on a machine with an earlier helper installs this version's helper there first, its screen held back while its status line says Updating helper, and then starts. If that fails, a tab that needs the helper says Helper update failed, with Retry, and any other tab takes the usual SSH path and says so; a machine that could not be reached is tried again at its next connection. An earlier copy of the helper that a kept session still used is removed a few seconds after that session ends.
- A tab that re-attaches to a session its machine kept holds its screen back until the session draws, then fades it in. Update and restart, and Close the app, now show each running session as a chip with its machine's name, and count how many run and how many are kept, with Keep running (what Save sessions did), Close all (what Close sessions did) and Cancel. A kept session that is gone when its tab comes back says Remote session ended, with Start new.
- Smart copy. Copying from a Claude Code or Codex session joins a command the CLI wrapped over several rows back into one line, without its indent, so it pastes as one command. Two rows join only when the next row's first word could not have fitted on the row before and the next row starts with the CLI's continuation indent; boxes, rules and tables never join, and a Terminal only tab copies as before. It applies to the copy shortcut, a right-click on a selection and the menu's Copy.
- Shift+right-click a selection (Shift+Ctrl+click on a Mac) to open the terminal menu with the selection kept: Copy, Copy one line, which joins every selected line with single spaces, and Copy as shown, which copies exactly what is on screen. A plain right-click on a selection still copies at once. On a Mac, Option+drag now selects over a program that tracks the mouse.
- A tab's notices now rise as a toast out of the top-left of its status line, so nothing moves: the paste hint, a prompt that was not sent, a start's notes, Disconnected, and a canvas decision that did not reach the agent. One that needs you, or Disconnected, stays with its action (Send again, Reconnect); the others go after a few seconds, and stay while the pointer is on them. A prompt or announcement that was not sent, and a canvas decision, have three dots with Copy line. A tab with a notice waiting for you wears an amber dot, a tab that needs you lights in its own colour, and a restored tab's decision says the app restarted.

### Changed
- The sidebar is refreshed. A session card has one state pill at its top right, its machine by name on its own row (Local for this computer), the context bar on its own row, and its account beside one harness pill with the logo, the model and the effort in its level's colour, which gives up the effort, then the model, as the sidebar narrows. A card that needs you glows amber from its right edge, and the cards you are not on step back. Saved and Running are one switch, the Active Sessions label is gone, group headers are smaller, and Quick Start's rows sit in a tray, a Multi Spawn pin with a quiet xN beside its start.
- Tab headers say what their card says: an alert wears its mark at the tab's right end, and with more tabs than fit, the strip fades at its ends and a button at its end counts the tabs out of sight, in the colour of the one that most needs you, and lists them. The title bar's status pills are one capsule each, a provider's led by its logo.
- Pictures are no longer kept on disk. Snap, a pasted picture and the vision tool's screenshot stay in memory. The one file the app still writes, for a paste into a tab on the usual SSH path, is deleted a minute after that machine first fetches it, or ten minutes after it was written, and when the app quits. Settings, Custom Commands, Snap shows how many pictures earlier versions kept, and their size, with Clear, while there are any.
- The vision tool's screenshot takes saveTo: a session on this computer can have a copy written into its own project folder, its worktree or the temp folder. It never writes over a file that is there, and a copy it refuses says why, with the picture still returned.
- On Windows, a Claude Code tab starts without PowerShell when Claude Code is the native install (claude.exe), and opens faster. What your PowerShell profile sets in the environment still applies, read once in the background and again when the profile changes. To start through PowerShell as before, turn on Settings, General, Terminal, Start in PowerShell. An npm install (claude.cmd) still starts through PowerShell, and a tab restored when the app starts waits up to 12 seconds for the profile's first reading.
- Less redraw work for the window: a working session's mark holds still (the sweep along its context bar is gone), a session that needs you pulses three times and then holds, the update pill and the browser's loading dot pulse three times, and the looping ones rest while the window has no focus. All motion stops while the window is hidden. Signals that ask for you pulse again when the window gets its focus back.
- A Claude Code session whose turn has ended while its background agents or workflows still run stays working: it does not fall asleep, and its working mark holds, while the times on those task rows under its prompt keep changing.
- A terminal the session helper lost and the app started again says nothing when that worked. Lost again within the minute, its tab says Disconnected, with Reconnect.

### Fixed
- A session card's effort follows the main session only. A background agent's own effort no longer shows on the card while the agent runs.
- The command bar's prompt buttons and Announce work again on a Claude Code tab with a long name. 2.1.3-beta.31 refused them when the name was longer than 80 characters, or than the tab's width less 11, saying a question was on the screen. Canvas notes, the status strip's Compact, Model and Effort, and a pasted picture's check work there again too. A prompt that is not sent says why in a few words: question on screen, prompt not found, vim mode or scrolled back.
- A sign-in link Claude Code marks in its terminal opens when you click it; the click did nothing before. For an account this computer holds, it opens in that account's own window in the app, so that account's claude.ai session is used and never another's, and Copy works on the code page there; an SSO account's opens in your browser.
- A sign-in tab on another machine closes itself, with its card, once the sign-in ends and the machine reads the account as signed in. Any other end keeps it open with one word: Not signed in, Other account (signed in there as someone else) or Not read.
- Pointing at a link a program marks in a Claude Code tab no longer blanks the terminal.
- A right-click on the terminal menu's backdrop, the toolbar's pickers or the config-load-failed popover no longer falls through and pastes into the terminal under it.
- The Machines page no longer says No other machines and offers Add when this build carries no helper for other machines or the list could not be read: it shows why and holds Add back. Re-attach is no longer offered on a kept session while remote sessions are off.

## [2.1.3-beta.31] - 2026-12-07

### Warnings
- A canvas decision (an approval, or a version sent back) reaches the agent at the end of its turn only in a Claude Code tab the session helper holds. Every other tab gets it at the session's idle prompt instead: a Claude Code tab on this computer that the session helper does not hold, a tab on the usual SSH path, every Codex session, a tab whose session helper is older than this version until you restart that session once, and a Claude Code tab the session helper holds on this computer that started while the HTTP Hooks Gateway was off, until you turn it on and restart the tab. A tab's note can say to turn the HTTP Hooks Gateway on and restart the tab to get it at the end of the turn. That works for a Claude Code tab the session helper holds; for any other tab on this computer it changes nothing in this version. No decision is dropped any more: one that waits says why on its tab and on the Agent Canvas.
- What held four canvas decisions at Claude Code's prompt on 6 December is not known yet. The app now logs the rule that held a decision and says it on the tab and the Agent Canvas, with Send again and Copy.
- Claude Code keeps each conversation with the account that started it, and stops one resumed on another account at its own question, This session belongs to another account, with Exit Claude Code picked. Switch Account now asks first whether to carry the conversation or start a new one; if you carry it, choose Copy to the account and continue at Claude Code's question (or Continue, and don't ask again, where Claude Code offers it): Exit Claude Code, picked when the question opens, ends the session.
- Image paste into a Claude Code tab the session helper holds on this computer is changed in this version, not fixed: the app now reads that tab's screen from the session helper, and the hint says why a picture was not seen. If a picture does not show, check the prompt for [Image #1], or the conversation if you sent it, and, if it is not there, press Alt+V in the session.
- An update onto this version from 2.1.3-beta.27 or earlier still asks you to resume your sessions, once, because those versions do not mark the tabs they save for an update. You see the resume prompt and, with Settings, Accounts, Resuming sessions set to Ask each time, the account question for each tab. On Windows, if the update kept Claude Code or Codex sessions running, answer the resume prompt within five minutes of this version opening, and each tab's account question within five minutes of that tab first showing, or those sessions are ended. An update from 2.1.3-beta.28 or later reopens your tabs by itself, with nothing asked.
- On a Windows machine you added (a preview, off by default) that the app reaches with an SSH key, Windows cannot protect or read saved data for your account there, because a key sign-in never gives Windows your password, which that protection is unlocked with. A CLI that keeps its sign-in that way cannot sign in on that machine, or cannot read its sign-in at the next start. Reach that machine with its password instead: keep the password saved in its config, and leave the key out of your SSH configuration for that machine, both to sign an account in there and for the sessions that use it.
- Not tried by the app's tests, so not yet known to work: two computers of different systems (a Mac app reaching a Windows machine, for example, or a Windows on Arm app reaching an x64 Windows machine); a domain account, written DOMAIN\user or user@domain; signing in to Claude Code or Codex with a real account, on any machine; the installed app, so neither the signed app's own key for saved passwords on Windows nor its Keychain item on a Mac; Windows 10, and Windows 11 on x64; a real Windows on Arm PC, and the app on Windows on Arm reaching another machine; a Mac app reaching a machine on your local network, for which macOS asks for its Local Network permission (the tests reach their own computer, which needs none); WSL as a Windows machine's SSH shell; the usual SSH path to a Linux machine or a Mac with a folder or home folder that holds a space or an apostrophe, over a real connection (the lines it types there were run in real shells on the test computers); security software that flags encoded PowerShell commands; Codex's hooks running on a Windows machine, where no Codex account was signed in; the app's window with a PowerShell as a Windows machine's SSH shell; and image paste, Snap and account sign-in on a Windows machine over SSH, whose PowerShell ran only on the test computers themselves.
- Signing a Claude Code account in on a Mac you added (a preview, off by default) has not been tried with a real account. Claude Code on a Mac keeps its sign-in in the Mac's keychain when it can, a session over SSH finds that keychain locked, and the app reads the sign-in from a file in the account's own folder there. If Claude Code's sign-in over SSH does not leave that file, the account reads as not signed in on that Mac, and a tab with no account, which runs on the Mac's own sign-in, may show Claude Code's Not logged in screen. Terminal only tabs and partner terminals there are not affected.
- A Claude Code tab over SSH is matched to one of your accounts by the email in the .claude.json file in your home folder on that machine. If you run Claude Code there with a CLAUDE_CONFIG_DIR of your own, signed in as another account, the tab's status line still names the account in that .claude.json file, so the Accounts page shows the tab's figures on that account's line and counts it In use. Leave CLAUDE_CONFIG_DIR unset on that machine for the tabs the app opens.
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- The app no longer renews a Claude Code account's sign-in. Claude Code renews it when you next open a session on that account. Until then an idle account whose sign-in has lapsed shows its last reading, marked as an estimate, and use made elsewhere on it does not show.
- On Windows, choosing Save sessions at an update keeps the terminals and the Claude Code and Codex sessions the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly. The update dialog says how many of your tabs it keeps running.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code or Codex account in on a Linux machine (a preview, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.30, download its installer from the GitHub releases page and run it over this version. A decision the app holds for a tab is kept in a file 2.1.3-beta.30 does not read, so finish or copy any waiting canvas decision first.

> The Accounts page is now a dashboard, with a tile for each assistant, saved views, a details bar on the right and throwaway accounts that count down to the day they drop to the free plan. Announce sends one message to every open session, canvas decisions are never dropped and say why they wait, Switch Account asks whether to carry the conversation, and the sidebar reorders by drag or Alt+Up and Alt+Down. On a Windows machine you added, a session's folder can be a drive path. A Claude Code config's extra CLI arguments now take channels and seven more of Claude Code's options, each checked, and every option they refuse says its own reason.

### Added
- The Accounts page is now a dashboard. A tile for each assistant counts its accounts available now and draws a column per account for the share of its week left; press one to list only that assistant's accounts. The list gives each account one line, with its sessions, its last 7 days of use, its usage and its sign-in, in three groups: In use (a session over SSH counts, as a local one does), Available (Not in use before) and Not usable now. Click a line for its details in a bar on the right: its name and colour, Active, Group and links, its usage with every limit and the time to its reset, its sign-ins, the sessions running on it and Throwaway, with the rest in the details' menu. Right-click a line, or press Shift+F10 on it, for Open details, Rename, Make active or Make inactive, and Mark as throwaway. The Sort and assistant controls are gone: the tiles and the contexts take their place, and Add account opens in the right bar.
- Saved views on the Accounts page. Availability (the default, with a Hide in use switch) and All are joined by views of your own: New view takes a name and rules (In use, Weekly left, Provider, Throwaway, Expires within, Active), and pressing a view that is showing again edits it or deletes it.
- Throwaway accounts: mark an account that drops to the free plan on a day, and enter that day in its details, since the app cannot detect it. From 7 days out its line counts the days left, and on the day it says Free plan. An account added with no name now takes its assistant's name and the next number, such as Claude Code 3, and its details ask for a name you will know it by.
- Announce, the megaphone at the start of the Global buttons on every command bar but Ask Conductor's, sends one message you write to the open sessions. Write it in its box (Shift+Enter starts a new line; up to 8,000 characters), press Enter or Send, and choose All or the sessions you pick in Send announcement to. Each session takes it as it takes a prompt button's text, the tab you sent from says how many it reached, and what you write stays in the box until it is sent. It follows the Type it only setting for prompt buttons.
- Canvas decisions are never dropped. A Claude Code tab the session helper holds gets each decision from the session helper at the end of the agent's turn, and every other tab at the session's idle prompt, where a decision that waits longer than two minutes is still held and still goes in. Until a decision is with the agent, the session's tab carries a mark and the Agent Canvas lists it with why it waits and Copy, with Send again once it failed or its session ended, and Dismiss. A closed tab's decision is listed on the project's canvas front page. The line that tells the agent names its canvas, the agent's canvas_review, canvas_snapshot and canvas_version_verdict tools answer by that canvas even once it is complete, and a new canvas_inbox tool lists the decisions not yet with the agent. Resume on the canvas front page warns first when the session you resume in has a canvas in flight or a decision not yet with its agent.
- Switch Account on a Claude Code tab with a conversation open now asks first: Carry this conversation, or Start a new conversation. While Claude Code's own This session belongs to another account question is on the screen, a note in the tab says what each answer does, and if Claude Code ends at it, the tab offers Start a new conversation, and Switch back when the account it came from can still be used.
- Drag a session card or a saved config to change its place inside its own group or list in the sidebar, or move the one with the focus with Alt+Up and Alt+Down. A row moves only inside the list it is in, the tab strip follows the same order, and a new session joins the bottom of its group.
- A Claude Code config's extra CLI arguments now take channels: right after --channels or --dangerously-load-development-channels, give each channel as server:<name> or plugin:<name>@<marketplace>, several separated by spaces or one after an = sign. A channel can push messages into the conversation, so load only channels you trust. A tab that loads a channel, and its row in the sidebar, wear a small inbound-arrow mark: point at it for the channels it loads, and for the reminder that messages can arrive there that nobody typed and that a channel that relays permission prompts can answer them. Every other option that starts with --dangerously is still refused.
- A Claude Code config's extra CLI arguments also take seven more of Claude Code's options, each spelled exactly and checked: --mcp-config=<file>, which adds MCP servers beside the app's own; --plugin-dir=<folder> and --plugin-dir-no-mcp=<folder>; --strict-mcp-config; --agent=<name>, which runs the session as one of your agents; --teammate-mode=in-process; and --allow-dangerously-skip-permissions, which adds Bypass to the Shift+Tab cycle. A file or folder is given as its full path on the machine the session runs on. The session dialog warns under the field when an option lets messages in that nobody typed or lets Claude Code act without asking, and a tab's tooltip lists those of its options that change what it reads or may do. These were started with the real Claude Code through the session helper on Linux machines; a start on this computer or on the usual SSH path is checked by the app's tests only.

### Changed
- The command bar's buttons look the same on Claude Code and Codex sessions, with no assistant mark, and a Codex session's Permissions and Model pills moved to its status strip, beside Claude Code's Model pill, so every session's row folds the same buttons. On Codex, a prompt button's text that holds a line break now goes into Codex's prompt in one paste and is sent, where it was left in the prompt for you before; on Windows, Codex drops a character it cannot take, such as an emoji, from that paste, and the command bar says how many characters the prompt was sent without.
- On a Windows machine you added, a session's working folder can now be a drive path, with backslashes or forward slashes. A session config needs no setting for it: the app knows the machine is Windows from the machine you added, by its user, host and port, and the usual SSH path and End of a session left running follow that too. A drive path typed for a machine not added yet says what to do: save with a folder under ~ for now, add the machine on the Machines page, then change the folder.
- Image paste into a Claude Code tab the session helper holds on this computer now reads that tab's screen from the session helper, and when a picture does not show, the hint says why the app could not see it, for example because the session was busy with a turn or was showing its history. This is a change, not a fix: the cause of lost pictures there is still being looked into.
- A usage figure that has not arrived yet now says there is no reading yet, on the usage meter, its minimal dot and the account pill, instead of saying it waits for the status line.
- Every extra CLI argument a Claude Code config refuses now says its own reason under the field: what the option does and, where the app sets the same thing from a control of its own, that control, such as Starting model, Permission mode or the resume list; otherwise why it is refused, and, for one that would not be a conversation in this tab, such as --print, to run it in a Terminal only tab. --setting-sources and --restricted stay refused for now: the settings file the app gives every session carries your user settings and the hooks of your user, project and local settings files, so neither would keep out what it names.
- Saved extra CLI arguments of a Claude Code config that the rule refuses are still left out when the session starts, and the tab now says so: a note above the terminal at that start gives the reason, and the tab and its row in the sidebar wear a slashed circle that says why. Before, only the app log said so.
- The Accounts page no longer carries explanatory text under its list. Tokenomics, and the archived accounts or unfinished setups that Settings, Accounts keeps, are links in the page's header, and a session on an account that was refused, or that started with its project settings unchecked, shows one line in that account's details, under Running, with What to do. What was left out of each launch is written to the app log.

### Fixed
- Add on a Windows machine whose SSH shell is cmd.exe (Windows' own when no other is set) failed from a config that names no system, which every config made in the app is, saying the machine could not be reached although ssh had connected. Add now asks the Windows question there, and a line ssh prints only before any session starts still stops it at once.
- A colour swatch for an account read out the name of the colour it was first given, such as indigo for a green, when you pointed at it. In an account's details, in Add account on the Accounts page and in its Group and links editor, each colour now says its own name.
- On Windows, a Codex command the app runs in the background could leave a program it started running when it failed at once and Windows gave its process number to another program straight away. The app no longer goes by that number alone, so the program is ended.
- A prompt button's text, sent or typed only, and Announce now go into a Claude Code session only while its prompt box is on the screen, ready or working on a turn. Before, a prompt button typed without a look at the screen, so its text could land in a question Claude Code was showing. While it shows one of its own, such as folder trust, an approval or the warning it shows before it loads a development channel, nothing is typed, and the command bar says why (Announce counts that session among those it did not reach). The app never types into that warning, a canvas decision included: answer it yourself in the tab.
- On a tab started with --agent, a right-click on the prompt box's border pastes again, and the Watchdog reads the prompt box there as it does on any other tab.
- Pasting a picture into a Claude Code tab no longer says the session did not show it when you had already sent it, except that with the HTTP Hooks Gateway off, a picture sent within a fraction of a second of pasting it can still get that line. When the app cannot tell, the hint says the picture may already be at the prompt or sent, to check the prompt or the conversation for [Image #N], and to press Alt+V only if it is not there; while the HTTP Hooks Gateway is on, the hint goes away as soon as you send the prompt.

## [2.1.3-beta.30] - 2026-12-06

### Warnings
- An update onto this version from 2.1.3-beta.27 or earlier still asks you to resume your sessions, once, because those versions do not mark the tabs they save for an update. You see the resume prompt and, with Settings, Accounts, Resuming sessions set to Ask each time, the account question for each tab. On Windows, if the update kept Claude Code or Codex sessions running, answer the resume prompt within five minutes of this version opening, and each tab's account question within five minutes of that tab first showing, or those sessions are ended. An update from 2.1.3-beta.28 or later reopens your tabs by itself, with nothing asked.
- On a Windows machine you added (a preview, off by default) that the app reaches with an SSH key, Windows cannot protect or read saved data for your account there, because a key sign-in never gives Windows your password, which that protection is unlocked with. A CLI that keeps its sign-in that way cannot sign in on that machine, or cannot read its sign-in at the next start. Reach that machine with its password instead: keep the password saved in its config, and leave the key out of your SSH configuration for that machine, both to sign an account in there and for the sessions that use it.
- Where the remote sessions preview was tried for this beta. The app's tests ran the built app, from its build folder, on GitHub's own runners, each reaching itself over SSH and signing in by key and by a saved password: a Linux x64 computer, a Mac with Apple silicon (its saved password read back from a keychain of the test's own), and a Windows Server 2025 x64 computer (there with cmd.exe as its SSH shell, signed in as an account whose name has a space, which the usual SSH path signed in as too). The app's own remote code, run without its window, reached a Linux arm64 machine, an Intel Mac, the Windows Server 2025 x64 machine under cmd.exe, Windows PowerShell, PowerShell 7 and Git Bash as its SSH shell, and a Windows 11 Arm64 machine under cmd.exe and Windows PowerShell, there also once from the x64 build of Node. Sign-in names with an accented letter and with a space, profile folders with an accented letter and with an apostrophe, and an administrator account were tried on the Windows Server 2025 x64 machine only. Real Claude Code took a turn through the session helper on the Linux x64 computer, the Linux arm64 machine, the Mac with Apple silicon and both Windows machines (there with cmd.exe as the SSH shell), also with Git for Windows hidden on the x64 one. Real Codex started through the session helper on both Windows machines and showed its own sign-in screen there.
- Not tried by the app's tests, so not yet known to work: two computers of different systems (a Mac app reaching a Windows machine, for example, or a Windows on Arm app reaching an x64 Windows machine); adding a Windows machine from a session config saved in the app, which cannot yet mark its machine as Windows (the tests marked theirs by hand, so the question Add asks again once it finds Windows ran only in unit tests); a domain account, written DOMAIN\user or user@domain; signing in to Claude Code or Codex with a real account, on any machine; the installed app, so neither the signed app's own key for saved passwords on Windows nor its Keychain item on a Mac; Windows 10, and Windows 11 on x64; a real Windows on Arm PC, and the app on Windows on Arm reaching another machine; a Mac app reaching a machine on your local network, for which macOS asks for its Local Network permission (the tests reach their own computer, which needs none); WSL as a Windows machine's SSH shell; the usual SSH path to a Linux machine or a Mac with a folder or home folder that holds a space or an apostrophe, over a real connection (the lines it types there were run in real shells on the test computers); security software that flags encoded PowerShell commands; Codex's hooks running on a Windows machine, where no Codex account was signed in; the app's window with a PowerShell as a Windows machine's SSH shell; and image paste, Snap and account sign-in on a Windows machine over SSH, whose PowerShell ran only on the test computers themselves.
- Signing a Claude Code account in on a Mac you added (a preview, off by default) has not been tried with a real account. Claude Code on a Mac keeps its sign-in in the Mac's keychain when it can, a session over SSH finds that keychain locked, and the app reads the sign-in from a file in the account's own folder there. If Claude Code's sign-in over SSH does not leave that file, the account reads as not signed in on that Mac, and a tab with no account, which runs on the Mac's own sign-in, may show Claude Code's Not logged in screen. Terminal only tabs and partner terminals there are not affected.
- A Claude Code tab over SSH is matched to one of your accounts by the email in the .claude.json file in your home folder on that machine. If you run Claude Code there with a CLAUDE_CONFIG_DIR of your own, signed in as another account, the tab's status line still names the account in that .claude.json file, so the Accounts page shows the tab's figures on that account's line and counts it In use. Leave CLAUDE_CONFIG_DIR unset on that machine for the tabs the app opens.
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- The app no longer renews a Claude Code account's sign-in. Claude Code renews it when you next open a session on that account. Until then an idle account whose sign-in has lapsed shows its last reading, marked as an estimate, and use made elsewhere on it does not show.
- On Windows, choosing Save sessions at an update keeps the terminals and the Claude Code and Codex sessions the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly. The update dialog says how many of your tabs it keeps running.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code or Codex account in on a Linux machine (a preview, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.29, download its installer from the GitHub releases page and run it over this version. Going back on a Windows on Arm PC has not been tried.

> Remote sessions through the session helper (a preview, off by default) now run from the app on a Mac or a Linux computer as well as on Windows, and the Machines page adds a Windows machine, x64 or Windows on Arm, beside Linux machines and Macs, where Claude Code and Codex start through the session helper. Sign-in names and folders with a space or an accented letter work there, and so do folders with an apostrophe. One Windows installer now installs the app on an x64 PC and on a Windows on Arm PC alike.

### Added
- Remote sessions through the session helper (a preview, off by default) now run from the app on a Mac or a Linux computer too. Settings, General, Terminal shows the switch, Remote sessions through the session helper (preview), on every system, and the Machines page lists Other machines, with Add, Check and Remove, on a Mac and on Linux as it does on Windows. The Mac and Linux packages carry the session helper for every kind of machine, a saved password signs in from them as it does from Windows, and image paste and Snap into a tab through the helper are no longer refused there. The warnings above say where this was tried.
- The Machines page now adds a Windows machine, x64 or Windows on Arm, running Windows 10 version 1809, Windows Server 2019 or later, with its OpenSSH server on. Add asks first, then puts three files there through Windows PowerShell (the session helper and its two console files, in AppData\Local\aicc in your profile folder), checks each one's SHA-256 and runs a self-test; nothing is typed into the machine's shell. Its card shows the Windows mark, the version and architecture, its SSH shell (cmd.exe, Windows PowerShell, PowerShell 7 or Git Bash), and whether SSH Persistent tabs are kept there after a disconnect, which the Check reads from the machine. Claude Code tabs, Codex sessions, Terminal only tabs and partner terminals there then run through the session helper, with the config's post-connect command, the status line, hooks and the Conductor's tools, and Git for Windows is not needed there. Accounts sign in on the machine from its card, and image paste and Snap put the picture on that machine's clipboard for the assistant to paste. Not on a Windows machine yet: code reviews, a container, and a Claude Code tab or a Codex session whose post-connect command the session helper cannot run there (with Git Bash as the SSH shell, or a cmd.exe command holding %, for example), which keeps the usual SSH path and says why. The Feature Guide's known issues say what else to know.
- Codex now starts on a Windows machine you added, through the session helper, where every Windows machine refused it before. Its hook commands are written so that PowerShell, which Codex runs them in, reads them, also when your profile folder there holds a space, an accented letter or an apostrophe, and its status line is read after each of its hook events, as on Linux. Those hooks have not yet been seen running there (see the warnings above).
- Windows on Arm. The Windows installer, AI-Code-Conductor-<version>.exe as before, now carries the app for x64 and for Arm64 and installs the one that matches the PC, so a Windows on Arm PC runs the app natively, with its own session helper, instead of the x64 app under emulation. Updating an x64 install on a Windows on Arm PC moves it to the Arm64 app; on an x64 PC it stays x64. The installer is larger, as it carries both. The Machines page adds a Windows on Arm machine with its own Arm64 session helper.

### Changed
- Through the session helper, a sign-in name may hold letters of any script, digits, a space inside it and the other characters Windows allows in a user name, and the usual SSH path now takes a space inside a name too. A name with an apostrophe, a backtick, & ( ) { or } cannot be reached yet: ssh 9.6 and later, and the 9.5p2 that Windows ships, refuse such a name on their command line, so Add and Check say so before connecting. On a Windows machine, a profile folder with a space, an accented letter or an apostrophe works for Claude Code, its hooks included, with Git for Windows there or not; Codex starts there too, with hook commands written for such a folder that have not yet been seen running.
- A session config's remote directory may hold letters of any script, digits, spaces and an apostrophe beside . _ - ~ /. On a Windows machine, give it under your home folder there, as in ~/My Work: a drive path such as C:\Users\me is refused for now, since a session config cannot yet mark its machine as Windows. Any other character is refused where you type the folder, and at a tab's start, with a sentence that names it, for example: The remote directory cannot hold & (U+0026). The usual SSH path to a Linux machine or a Mac takes such a folder too, quoted where it reaches the machine's shell, and there a folder such as ~bob/x is now a folder named ~bob in your home folder, as the session helper reads it, not the home folder of a user named bob. A folder of dots alone (. or ..) is now refused, so a saved config with one says so until you change it.
- With Remote sessions through the session helper on, a tab that takes the usual SSH path for any reason now says why in one line above its terminal: This tab took the usual SSH path, not the session helper, because, and the reason. A Check also finds Claude Code and Codex when a file your shell reads at login gives an alias or a function their name, and a machine whose Check found no Claude Code says so in one quiet line on its card.

### Fixed
- A config with no password saved for it was called unreadable on the Machines page, as though its saved password could not be read. Add and a sign-in now say that no password is saved for it on this computer and to save one in the config; only a saved password that cannot be read is called unreadable. The page reads the list of configs to add again as soon as you save a password in one.
- On Windows, the console host (conhost.exe) of a terminal whose program had ended could, now and then, be left running until you quit the app, when an older process still named the number Windows had given it. The session helper now goes by when each process was made, so such a host is ended with its terminal.

## [2.1.3-beta.29] - 2026-12-04

### Warnings
- An update onto this version from 2.1.3-beta.27 or earlier still asks you to resume your sessions, once, because those versions do not mark the tabs they save for an update. You see the resume prompt and, with Settings, Accounts, Resuming sessions set to Ask each time, the account question for each tab. On Windows, if the update kept Claude Code or Codex sessions running, answer the resume prompt within five minutes of this version opening, and each tab's account question within five minutes of that tab first showing, or those sessions are ended. An update from 2.1.3-beta.28 reopens your tabs by itself, with nothing asked.
- Signing a Claude Code account in on a Mac you added (a preview on Windows, off by default) has not been tried with a real account. Claude Code on a Mac keeps its sign-in in the Mac's keychain when it can, a session over SSH finds that keychain locked, and the app reads the sign-in from a file in the account's own folder there. If Claude Code's sign-in over SSH does not leave that file, the account reads as not signed in on that Mac, and a tab with no account, which runs on the Mac's own sign-in, may show Claude Code's Not logged in screen. Terminal only tabs and partner terminals there are not affected.
- A Claude Code tab over SSH is matched to one of your accounts by the email in the .claude.json file in your home folder on that machine. If you run Claude Code there with a CLAUDE_CONFIG_DIR of your own, signed in as another account, the tab's status line still names the account in that .claude.json file, so the Accounts page shows the tab's figures on that account's line and counts it In use. Leave CLAUDE_CONFIG_DIR unset on that machine for the tabs the app opens.
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- The app no longer renews a Claude Code account's sign-in. Claude Code renews it when you next open a session on that account. Until then an idle account whose sign-in has lapsed shows its last reading, marked as an estimate, and use made elsewhere on it does not show.
- On Windows, choosing Save sessions at an update keeps the terminals and the Claude Code and Codex sessions the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly. The update dialog says how many of your tabs it keeps running.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code or Codex account in on a Linux machine (a preview on Windows, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.28, download its installer from the GitHub releases page and run it over this version.

> On Windows, the Machines page now adds a Mac, Apple silicon or Intel, and runs Claude Code, Terminal only and partner tabs there through the session helper (a preview, off by default). The Machines page shows each machine as one card, and each session there names its tab and its account. The Accounts page counts each reset down, and a Claude Code session's context meter reads against the level where it compacts.

### Added
- On Windows, the Machines page now adds a Mac, Apple silicon or Intel, the way it adds a Linux machine, with Settings, General, Remote sessions through the session helper on (a preview, off by default). Turn on Remote Login on the Mac, save an SSH config for it that signs in with a key or with a saved password, and press Add a machine. The installer carries a session helper for each kind of Mac beside the Linux ones, and Add picks the file by the machine's system and its architecture. Claude Code tabs, Terminal only tabs and partner terminals to that Mac then run through the session helper there, and a Codex config to it is taken but has not been tried. The app's tests add Macs, check them and run sessions on them on GitHub's own Macs, signing in with a key; a Mac of your own has not been tried yet, and neither has a saved password on a Mac. Image paste and code reviews are not available on a Mac yet, and a project in Documents, Desktop, Downloads or iCloud Drive cannot be read over SSH there: the Feature Guide's known issues say what to do.
- A Mac's card on the Machines page shows a plain laptop outline, and names macOS with its version as the Mac gives it (macOS 15.1, for example) and its architecture, arm64 or x86-64.

### Changed
- An SSH Persistent tab to a Mac you added is kept until you end it, as on a Linux machine that keeps your processes when you log out: a Mac has no logind, and the app reads it as such a machine.
- On a Mac you added, a session through the session helper gets LANG en_US.UTF-8 when your login there sets none, because C.UTF-8, the default on a Linux machine, is not on every Mac. A LANG your login sets is kept.
- The Machines page shows This computer and each machine you added as one full-width card: the mark of its system in relief at the top left, its name, its state and one line of facts, then the sessions it holds, in columns. Each session's row says first whether a tab of the app shows it, In a tab or No tab, names the account its tab runs on, as the Accounts page names and colours it, and has Go to tab when the app has that tab open. This computer's card no longer lists your accounts: they are on the Accounts page.
- The Accounts page has a Resets column. It counts down to each limit's reset while the page is on screen, for example in 2h 14m, or in 3d 4h when the reset is a day or more away, rounded up, so it never reads sooner than the reset. A used-up limit says when it is back, for example back in 2h 14m. Point at it for the exact day and time.
- The Accounts page sorts by Resets soonest too: the line whose 5-hour or weekly limit resets soonest comes first, a used-up limit by when it is back, and lines with no reset ahead come last. The page keeps your choice.
- A per-model weekly limit at 90% or more is named over the bar of the line's last limit, for example Opus 92% used, so the line keeps its reset in the Resets column.

### Fixed
- From Claude Code 2.1.336, the share of the context window that Claude Code reports is a share of the level where it compacts the conversation, not of the whole window, so a session's context meter could read 64% beside 258k / 1.0m. The meter now reads the tokens against that auto-compact level, with the whole window in brackets, for example 258k / 400k (1.0m), and its percentage, bar and colour follow that level, so they show how close the session is to compacting. The session's card in the side panel shows the same percentage. Claude Code does not name that level, so the app works it out from the figures it sends, usually from the first reply; until then, and where there is no such level (2.1.335 and older, or auto-compact off), the meter reads against the whole window, for example 258k / 1.0m.
- On a narrow status line, the end of a working session's row was cut. Now, once the context bar is at its narrowest and the window in brackets has gone, the duration gives way whole, then the lines changed, then the API-equivalent cost. Point at the cost to see the figures that gave way.
- A Check on a machine whose .aicc folder in your home folder is not private to your user now says that, instead of saying the helper file there did not pass its hash check. The machine was right to refuse the folder; only what the Check said about it was wrong. A Linux machine and a Mac are alike in this. Starting a tab on such a machine, the list of kept sessions on its card and a code review run there now say so too, instead of saying the machine did not answer, and so does the app's log when it reads a tab's account there. Each of them names any other reason the machine gave for not starting the session helper in the same way.

## [2.1.3-beta.28] - 2026-12-04

### Warnings
- The update onto this version still asks you to resume your sessions, once, because 2.1.3-beta.27 and earlier do not mark the tabs they save for an update. You see the resume prompt and, with Settings, Accounts, Resuming sessions set to Ask each time, the account question for each tab. On Windows, if the update kept Claude Code or Codex sessions running, answer the resume prompt within five minutes of this version opening, and each tab's account question within five minutes of that tab first showing, or those sessions are ended. From the update you make from this version on, Save sessions reopens your tabs by itself, with nothing asked.
- A Claude Code tab over SSH is matched to one of your accounts by the email in the .claude.json file in your home folder on that machine. If you run Claude Code there with a CLAUDE_CONFIG_DIR of your own, signed in as another account, the tab's status line still names the account in that .claude.json file, so the Accounts page shows the tab's figures on that account's line and counts it In use. Leave CLAUDE_CONFIG_DIR unset on that machine for the tabs the app opens.
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- The app no longer renews a Claude Code account's sign-in. Claude Code renews it when you next open a session on that account. Until then an idle account whose sign-in has lapsed shows its last reading, marked as an estimate, and use made elsewhere on it does not show.
- On Windows, choosing Save sessions at an update keeps the terminals and the Claude Code and Codex sessions the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly. The update dialog says how many of your tabs it keeps running.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code or Codex account in on a Linux machine (a preview on Windows, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.27, download its installer from the GitHub releases page and run it over this version.

> The close and update dialogs now say what Save sessions and Close sessions do to each kind of tab you have open, with a count for each. After an app update where you chose Save sessions, the new version reopens your tabs by itself, with nothing asked, starting with the update you make from this version. On the Accounts page, several lines can be open at once, every closed line has one shape, and a Claude Code tab over SSH now counts toward its account.

### Changed
- After an app update where you chose Save sessions, the new version reopens your tabs by itself, with nothing asked, once you close the pages it opens with (such as the release notes). There is no resume prompt, and no account question for each tab, even with Settings, Accounts, Resuming sessions set to Ask each time: each tab carries on on the account it was on. On Windows, a session the update kept running waits for its tab however long those pages stay open. This starts with the update you make from this version on. A quit, a crash, the same version starting again, and an update made while the resume prompt was still unanswered still ask with the resume prompt.
- The close and update dialogs now say what each button does to the tabs you have open, with a count for each kind. Under With Save sessions, the update dialog says how many keep running through the update and come back in the same tabs, how many SSH sessions keep running on their hosts and reconnect, how many restart and pick up their conversations, how many SSH sessions restart, and how many terminals restart as new terminals. The quit dialog does the same for the next launch. A tab that has not started (it reads Not started) comes back as it is, and a tab the app opened to sign in on a machine you added, or to install or update a program, closes and does not come back. The last line says what Close sessions does. A line with a count of none is left out.
- The help text under Resuming sessions in Settings, Accounts now says the choice applies when you open the app again and resume your sessions, and that after an app update where you chose Save sessions each session keeps the account it was on, with no question.
- On a slow PC, a session that starts while the app is still starting can start a little sooner: the start-up checks it waits for now run side by side instead of one after another. It still waits up to 5 seconds for the check that brings its status line and resume list. If that check takes longer, the session starts without them: restart the tab once the app has started.
- On the Accounts page, lines open and close on their own: any number can be open at once, and Escape closes the open line you are in.
- Every closed line on the Accounts page has one shape: the name and plan, then the email and the account's roles, with the email shortened first when there is not room. How many tabs run on an account is on its open line, in a Running row. A per-model limit at 90% or more is named in place of a reset time, for example Opus 92% used. A stronger rule now parts one account from the next.
- A figure on the Accounts page that is an estimate is marked ~, for example ~36% used, on its line and in the Most room now summary. The open line's Readings row is now called Usage read. It holds where the figures come from, the sentence that says an estimate is in use, and the age of any figure kept from an older reading. How readings work says what ~ means.
- When Anthropic's rate limit makes the app's background check wait, the Usage heading now says so once for the page: Background check rate limited, with a countdown to when it retries. An open line says Rate limited and the countdown on its Usage read row. A closed line no longer says it.
- What account isolation changed for your sessions is now said once, at the foot of the Accounts page behind What account isolation changed, with each change under the names of the accounts it was made for. An account's own line now shows only a launch that was refused or that started with something unchecked.
- A name, email, role, reset time or note on an account's line that does not fit shows its whole words as a tooltip, and only while it is cut.

### Fixed
- The close and update dialogs said that sessions you close are gone. An SSH Persistent session keeps running on its host when you choose Close sessions, and the dialog now says so.
- A Claude Code tab over SSH, on the usual SSH path rather than through the session helper, now counts toward its account on the Accounts page: the account shows In use with the tab's live figures. Before, an account you used only that way kept its last background reading and read Not in use while the tab showed live figures.

## [2.1.3-beta.27] - 2026-12-03

### Warnings
- The Account usage page is now the Accounts page. Its button, the person icon on the left rail, now sits after Machines and is always shown, even with one account or none. The usage bars, the In use, Not in use and Not usable now groups, the Room, Weekly and Name sort, the choice of Claude Code or Codex, the Rate limited countdown, the Most room line and the link to Tokenomics are on the new page, one line for each account.
- A card's On machines lines are not on the Accounts page. Signing an account in on a machine, signing it out and Adopt are on the Machines page: open that machine's card and its Accounts list.
- Settings, Accounts no longer lists your accounts. Its account rows, its All, Active and Inactive filter and its Add account buttons are gone: each line on the Accounts page does what its row did, and Add account is at the top of that page. Settings, Accounts keeps the Providers card, Code reviews, where claude.ai sign-in and artifacts open, archived accounts with Restore, unfinished setups with Resume and Discard, and Resuming sessions. Its first line opens the Accounts page.
- Machines' Manage button for this computer's accounts, Insights' Sign in again for a Codex account, the Accounts links in Code review (Settings, General, Built-in Tools) and Open Accounts in a launch notice about an account now open the Accounts page. A notice about Codex itself, not set up or not checked, still opens Settings, Accounts.
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- The app no longer renews a Claude Code account's sign-in. Claude Code renews it when you next open a session on that account. Until then an idle account whose sign-in has lapsed shows its last reading, marked as an estimate, and use made elsewhere on it does not show.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code or Codex account in on a Linux machine (a preview on Windows, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.26, download its installer from the GitHub releases page and run it over this version.

> The Accounts page replaces the Account usage page. Its button is on the left rail after Machines, always, with one account or none, and the page holds every Claude Code and Codex account as one line: its usage, its sign-in and its claude.ai or chatgpt.com web session. Open a line to manage that account in one place: its name and colour, whether it is active, the tabs running on it, how it signs in, and its web session. Settings, Accounts no longer lists your accounts. It keeps the Providers card, Code reviews, where claude.ai opens, archived accounts and unfinished setups.

### Added
- A new Accounts page replaces the Account usage page. Its button, the person icon on the left rail after Machines, is always there: with one account, with none, and on macOS. It shows every Claude Code and Codex account as one line: its usage, its sign-in (for Claude Code, the date it must be signed in again by) and its claude.ai or chatgpt.com web session. Lines are grouped In use, Not in use and Not usable now. With more than one account you can sort by Room, Weekly or Name, and with both Claude Code and Codex listed you can show only one of them.
- Open a line to see and change everything about that account in one place: its name and colour (Edit), Make active or Make inactive, the tabs running on it, its credits and where its reading came from when there are any, how its assistant signs in on this computer (with Sign in again, and Change for Claude Code), and Sign in, Sign out and, for claude.ai, Open my artifacts for its web session. One line is open at a time, a single account's line is open already, and Escape closes it.

### Changed
- Each line's menu (its three dots) holds Sign in again now, Make reviewer and Remove for a Claude Code account, and Make default, Make reviewer, Sign out and Archive for a Codex account, each only when it applies. When tabs stop an account from being made inactive, archived or removed, its line opens and names each tab, with a Go to button.
- Add account is at the top of the Accounts page, and in the middle of the page while there is no account yet. It is a menu when you can add both a Claude Code and a Codex account. On macOS, where Claude Code keeps one account, it adds Codex accounts only, so it shows while Codex is on.
- An open line's claude.ai or chatgpt.com row says who the web session is signed in as, and since when; an expired one says who it was signed in as. A Claude Code account's open line also names its organisation, when Claude Code records one that says more than its email.
- While one account's claude.ai sign-in runs, the claude.ai Sign in on every other line waits for it, and its hover text says another sign-in is in progress. The running one keeps its words and Cancel.
- An account that chose the in-app browser pane for its claude.ai sign-in before that became one choice for every account says so under its claude.ai row, until Settings, Accounts sets it for every account. The choice is now called In-app browser pane, where it read Internal browser pane.
- The foot of the Accounts page says, while Claude Code is on, that for Claude Code accounts the email is the account and the name is only a label, that memory, settings and history are shared between them, and that you pick the account when a session starts. On macOS it also says why there is one Claude Code account.
- A line that already has a reading keeps showing it while the page reads that account again. Before, the Account usage page animated a card's bars over its last reading while it read.
- Everything an account row in Settings, Accounts did is now on the account's line. Edit beside the name opens its editor (name, colour and the accounts it is linked with). A Claude Code account's sign-in row holds how it signs in, with the browser an SSO sign-in opens in. A Codex account's holds Check sign-in, and This is still my account once Codex has blocked a sign-in. Signing out of, or archiving, the sign-in Codex shares with other apps on this computer still asks first, now from the account's line.
- When an account's name or colour changed both in this app and in Claude Code, the top of the Accounts page shows both, with Keep this app's or Use Claude Code's. It used to sit at the top of Settings, Accounts.
- Settings, Accounts opens with a line that says your accounts are on the Accounts page, and an Open Accounts button. Which account each assistant's reviews use is now one Code reviews card. The choices of where claude.ai sign-in and artifacts open, one each for every account, are a card of their own too, where before they sat in each Claude Code account's row.
- A launch notice about an account opens the Accounts page in each of its cases: no Codex account to start on, an account that needs attention, and an account that signed in as someone else. In Code review (Settings, General, Built-in Tools), Change in Accounts beside the account reviews use now opens the Accounts page, where an account's menu has Make reviewer.
- Messages that sent you to Settings, Accounts, or to a card on the Account usage page, for an account now name the Accounts page. Among them: a tab refused for an inactive account, a sign-in tab with no account, a Mac launch that cannot tell your normal sign-in, a tab on another machine whose account needs attention on this computer, the Sentinel's messages about its analysis account, a Codex account that needs attention, the refusal to restore or sign in again the Codex sign-in already on this computer, and the hover text on a session's chatgpt.com sign-in.
- The Feature Guide has an Accounts card, and the page's tab reads Accounts. The tips, the guided tour, the training steps, Hello Codex, the What's New feature pages, the user guide, the README and PRIVACY.md now point to the Accounts page.

## [2.1.3-beta.26] - 2026-12-03

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- The app no longer renews a Claude Code account's sign-in. Claude Code renews it when you next open a session on that account. Until then an idle account whose sign-in has lapsed shows its last reading, marked as an estimate, and use made elsewhere on it does not show.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code or Codex account in on a Linux machine (a preview on Windows, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.25, download its installer from the GitHub releases page and run it over this version.

> The Account usage page was reworked, and remote sessions through the session helper now reach the Linux tab shapes that still took the usual SSH path. On the Account usage page, bars now fill as you use an allowance, cards are grouped In use, Not in use and Not usable now, and the plan name is the one the account reports. Opening the page asks Anthropic and Codex for nothing, the app no longer renews a Claude Code sign-in itself, one slow background check reads idle accounts, and a rate limit pauses it with a countdown on the cards. With Remote sessions through the session helper on (a preview in the app on Windows, off by default), a Linux machine you added now also carries Terminal only SSH tabs and partner terminals, After connecting, run commands, password and key passphrase sign-in, saved sudo passwords, Terminal only containers and SSH Persistent on machines that end your processes at logout, and a session there has a Restart menu. The context percentage no longer jumps to 100%, an Agent Canvas in a hidden session no longer hears keys, a GitHub sign-in ends with the window that started it, and a security update of two packages is included.

### Added
- Remote sessions through the session helper now reach the Linux tab shapes that still took the usual SSH path. The lines below say which, and which few still keep it. They need the setting on (Settings, General, under Terminal; a preview in the app on Windows, off by default) and a Linux machine you added and checked on the Machines page. Most of what they say was tried on a Linux x86-64 machine. Tests alone cover the rest, among it Codex sessions, the password and passphrase dialog, Claude Code's one-click Update installed offer, a sign-in tab, and a machine whose logind gives the Check no answer.
- A Claude Code or Codex session on another machine through the helper has a Restart menu in its status strip: Restart, as before, and Restart Claude Code (or Restart Codex) on its machine, which ends that program there and starts it again on the same conversation, so an update it installed applies. Claude Code's Update installed line offers that in one click, and a machine's card on the Machines page shows the Claude Code and Codex versions its last Check found.
- A config that keeps a password now signs in with it through the helper, for every kind of tab, and the Machines page can add a machine from it. The app answers ssh's own password prompt for that machine, once for each connection, and only on a host key this computer already knows: open an SSH tab to the machine once with the setting off to accept its key. A password the machine refused is not sent again, and nothing is asked for that machine, until you correct it in the config or press Check on the Machines page. Before, a config that keeps a password always took the usual SSH path.
- Where the app cannot answer ssh's password prompt (this computer's ssh is older than OpenSSH 8.4, or the app's folder has a letter outside plain English in its name and Windows keeps no short name for it), a tab keeps the usual SSH path, a Codex session starts nothing and says why, and no key passphrase is asked for either. The Windows ssh program part of password sign-in was covered by tests only.
- A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is now asked for in a dialog when you press Add, Check or Remove on the Machines page or open a tab there. It is held in memory only, never written to disk. One answer serves every step of what you started; tick Keep it for this run of the app to reuse it for the rest of the run. When you cancel a password question, or let it time out, the connection is ended first, so nothing is sent and the machine counts no failed try; a cancelled passphrase loads no key.
- A Terminal only SSH tab, and the partner terminal beside an SSH tab, now run through the helper. Each is the machine's login shell with nothing typed into it: a Terminal only tab opens in your home folder, and a partner in the session's folder, or in your home folder when that folder is not on the machine. Neither is kept: each ends with its tab.
- A config's After connecting, run command now goes through the helper too. In a Terminal only tab it runs first in the login shell, before any prompt, and then leaves you at your shell, also after Ctrl-C, even inside a loop (a tmux attach, for example). In a Claude Code or Codex session it runs as a step before the assistant, in your home folder, and the assistant then starts in the session's folder with what the command exported. If it fails, or you stop it with Ctrl-C, the tab says why and leaves you at your shell; end a command that can fail for a harmless reason with ; true.
- A Claude Code tab keeps the usual SSH path when its After connecting, run command opens a shell of its own (su, sudo -i, ssh, a tmux attach), and any tab with an After connecting, run command (or a Terminal only tab in a container) keeps it where the machine's login shell is not bash, zsh, sh, dash, ksh, mksh, ash or yash. In either case a Codex session starts nothing and says what to change.
- A sudo that an After connecting, run command calls by name is now answered with the config's saved sudo password through the helper, never typed into the terminal; a sudo that asks again is asked in the terminal, as su, doas and a sudo you type later are. A Claude Code or Terminal only tab whose command runs its sudo another way (inside a script, or as /usr/bin/sudo) keeps the usual SSH path, which types the saved password. A Terminal only tab whose config runs in a container now enters it through the helper too, after its command, and says when you are back on the machine. A Claude Code tab in a container keeps the usual SSH path, and a Codex session in one starts nothing.
- An SSH Persistent tab now goes through the helper on a Linux machine whose logind ends your processes when you log out, not kept there (the machine's card, the tab's SSH pill and its config's chip say so). It ends with its tab or its connection, and its next start carries on with its own conversation, by that conversation's id. Every tab through the helper on such a machine, a sign-in tab included, now stays up while its connection does, where before none could be kept up.
- On a Linux machine whose logind gave the Check no answer, a Claude Code SSH Persistent tab keeps the usual SSH path, as before; a Codex SSH Persistent session there now goes through the helper, not kept, where in 2.1.3-beta.25 it started nothing.

### Changed
- On the Account usage page, bars now fill as you use an allowance, so a used-up account shows a full red bar, and each says how much is used, as claude.ai does. They turn yellow from half used, orange from 70% and red from 90%. Before, the bars showed what was left, so a full bar meant an unused account.
- The Account usage page now groups its cards by whether a session is open on the account: In use, then Not in use (free to start on, most room first), then Not usable now (out until a reset, signed out or parked). An account in use stays in In use even when it is used up. The Most room and Some room groups and the Most room pill are gone; the line above the cards still names the free account with the most room. An account that reports no 5-hour limit is measured by its weekly one. The sort choices are now Room, Weekly and Name, where they were 5h left, Weekly left and Name.
- Opening the Account usage page now asks Anthropic and Codex for nothing, and the app no longer renews a Claude Code sign-in itself: Claude Code renews it when you next open a session on the account, and reading usage never changes the file that holds it. The app no longer contacts platform.claude.com. The page's Refresh button and a card's Read usage again are gone.
- An account with a session open reads live from that session's status line, however long the session has been idle, and an SSH session on one of your accounts counts too; before its first report, the card says it is waiting for it. An account with no session open shows its last reading, and a limit past its reset reads 0% used. A limit kept from an older reading than its card's says how old it is.
- One slow background check reads the usage, and only the usage, of accounts with no session open that are still signed in: one request at a time, at least 10 minutes apart, and each account at most every 3 hours. When Anthropic says it is asked too often, the Claude Code checks all wait, for the time it names or for a wait that grows from 15 minutes to 4 hours. The cards of idle accounts then say Rate limited, with a countdown to the next check, and keep their last reading. The wait carries over if you restart the app.
- The app's status line in a Claude Code session on this computer now reads the account's usage at most every 5 minutes instead of every minute, and none while the app waits out a rate limit.
- An account with no session open whose sign-in has lapsed or was refused is not checked: its card says Last reading, how long ago, and estimate, with each limit past its reset at 0%, and with no reading at all it says it reads when you next open a session on it. A read that Anthropic refused for an account's sign-in is not repeated until that account is signed in again, and then not before 3 hours have passed since the refused read.
- The same background check reads an idle Codex account signed in with ChatGPT, in turn with the Claude Code accounts, and after a failed Codex read it waits 15 minutes or more before the next one.
- A Claude Code tab through the session helper on another machine now counts its account as in use on the Account usage page, when this computer holds that account: its card is in In use with the 5-hour and weekly figures the tab reports, and the background check leaves that account alone. The tab's status line shows the reading this computer holds of the account, each limit past its reset at 0%. Before, the app asked Anthropic for the account's figures for the tab, at most once a minute, and the tab showed Model limits: not available when this computer had no current reading of it.

### Fixed
- A Claude Code account's plan on the Account usage page now shows the plan name the account itself reports, read from what Claude Code records for it, instead of a name the app kept in a list that had gone out of date. An account whose plan name Claude Code has not recorded shows no plan.
- Restart of a Claude Code tab through the session helper, and its restore when the app starts again, now carry on with that tab's own conversation, by its id. Before, a new start there took the newest conversation in its folder, so two tabs in one folder could come back on each other's. A tab with no message sent yet still carries on with the newest one.
- On a machine whose sudo is sudo-rs (Ubuntu's sudo from 25.10), the usual SSH path now types a config's saved sudo password at sudo's prompt for its After connecting, run command, as on any other machine, with the setting on or off. Before, sudo-rs's prompt was not recognised, so you had to type the password yourself.
- The context reading no longer jumps to 100% while pictures are pasted or sub-agents run. The bar, the percentage and the token count now come only from the session's own status line, one reading at a time, so a "100% used" in the conversation cannot move them. A Codex session shows no context meter until its first turn reports, and its token count is now the tokens in its context window, not a running total that could pass the window.
- A dollar figure or a "5h: 80%" in the conversation no longer changes a Claude Code or Codex session's cost or its 5-hour and weekly bars: those come from the session's own status line only.
- The AI usage popover no longer shows a Terminal only tab's figures as your Claude Code or Codex session's.
- A GitHub sign-in with a one-time code ends when the window that started it reloads, crashes or closes, so finishing it later in the browser no longer saves or replaces an account nobody asked for.
- An Agent Canvas in a session you have switched away from no longer reacts to Escape, the arrow keys or the zoom keys you press in the session in front.
- A Codex session on another machine (a preview) takes prompt buttons, canvas notes, Plan mode and pasted pictures right after you choose Try new model in Codex's offer of a newer model, with no first message needed.
- Security update of two packages the app is built with, ws and cross-spawn.

## [2.1.3-beta.25] - 2026-12-02

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code or Codex account in on a Linux machine (a preview on Windows, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.24, download its installer from the GitHub releases page and run it over this version.

> Codex can now run on another machine, and menus no longer hide behind the browser. With Remote sessions through the session helper on (a preview in the app on Windows, off by default), a Codex config can run on a Linux machine you added on the Machines page. It has its terminal, its conversation, the Conductor's tools, its status line, the Session Watchdog, typing into it, picture paste with Alt+V, Ctrl+V and Snap, and its account name with the weekly bars. So far only parts of this were tried on a Linux x86-64 machine, and a whole Codex session there from the app has not been tried yet. Codex accounts now sign in on a machine from the Machines page, and Claude and Codex reviews each run on a machine, both ways. A right-click now pastes only on the terminal's input line, and elsewhere it opens the menu. Menus and popovers are no longer hidden behind the browser pane or the claude.ai pane. Restart on an SSH tab through the session helper keeps its conversation, a Check names the ended sessions' files it removes, and on Linux the tips no longer show Windows text. The Windows uninstaller names a data folder whose path is too long for it to read, and the folder rights check now works for any account name.

### Added
- A Codex config can now run on a Linux machine you added on the Machines page. In the saved config, pick Codex, then Connection SSH or SSH Persistent, and the Codex account to run it on there. It needs Remote sessions through the session helper on (Settings, General, under Terminal; a preview from the Windows app, off by default). It starts the Codex that the machine's last Check found, through the session helper only, never the usual SSH path. It has its terminal, with what you missed after a dropped connection, and it carries on with its conversation across Restart and across a restart of the app. Where the helper cannot take it (the setting off, a machine not added or not checked, password sign-in, a container or a post-connect command, a Windows or macOS machine), nothing starts and the tab says what to change. So far only parts of this were tried on a Linux x86-64 machine; a whole Codex session there from the app has not been tried yet. Before, a Codex config could run only on this computer.
- A Codex session on a machine now has what one on this computer has. The Conductor's tools (the Agent Canvas, the in-app browser and the vision browser) act for that tab, its hook events light the attention mark when Codex asks for approval, and the Session Watchdog watches it. Prompt buttons, broadcast, canvas notes, Compact, the model pill and Plan mode's /plan are typed into it only while Codex waits at an empty prompt. Its status line shows the model, effort, tokens, context window and limits, read after each of Codex's hook events from Codex's own session file on that machine. Only numbers and labels leave the machine, never the conversation. So far only parts of this were tried on a Linux x86-64 machine; a whole Codex session there from the app has not been tried yet.
- Alt+V, Ctrl+V with only a picture on the clipboard, and Snap now reach a Codex session on a machine. The picture goes to the machine, and Codex reads it there with its own paste, from a private socket the session helper makes for that session alone. A paste that cannot show the picture says why. For example, when a program Codex is running there is reading the picture at that moment, it says Codex did not show the picture within 10 seconds and types nothing more. A machine needs one Check on the Machines page after this update to get the new session helper before its Codex sessions take pictures. So far only the session helper's part, the socket Codex reads the picture from, was tried on a Linux x86-64 machine; a whole paste from the app into Codex there has not been tried yet.
- The status line and the sidebar card of a Codex session on a machine now name the Codex account it runs on there. Point at the name for the email Codex there is signed in as. On the machine's own Codex sign-in, they show that email. The 5-hour and weekly bars are Codex's own figures from that machine. On one of your Codex accounts, while this computer has a current reading of that account, they show that reading instead, with the limits by model; otherwise a note says Model limits: not available.
- Codex accounts now sign in on a machine, as Claude Code accounts do. On a machine's card on the Machines page, Sign in on a Codex account runs Codex's own device sign-in there, which you approve in a browser. The sign-in stays on that machine, in a folder only your user there can read, and nothing is copied from this computer. Sign out ends it, Check reads who is signed in, and Remove signs the accounts out first. A notice offers a way on when a config's account is not signed in there, and Switch Account works on a Codex session on a machine.
- A Codex session on a machine can now ask for a Claude review, and it runs on that machine, on that machine's own Claude Code sign-in, when its last Check found Claude Code there. A Codex review asked for from a Claude Code tab on a machine still runs there, on that machine's own Codex sign-in. Both are Linux x86-64 so far: on an arm64 machine, such as a Raspberry Pi, the review is refused and nothing runs. A reviewer account cannot be chosen for a tab on a machine yet.

### Changed
- Codex asks you once to review the app's hooks in a session on a machine: for the first Codex session on each account there, and again for the first after an update brings a new session helper to that machine. Choose Trust all and continue. Without that, the session still runs, but the attention mark does not light up, its status line stays empty, and Restart and a restart of the app may not carry on with the conversation it was on (in Known issues).
- A machine that has Codex and no Claude Code now passes its Check. Before, its Check failed with Claude Code was not found. A Claude Code tab for it takes the usual SSH path, and an SSH Persistent tab whose session the session helper keeps there starts nothing and says to install Claude Code there. A Codex session starts as usual.
- A Check on a machine now names the ended sessions' files it removes. Its message says how many sessions' files it removed and how much space they took, and the log names each one. The list of kept sessions that the app reads at start-up and when the Machines page opens now removes none: files a quit or a dropped connection left stay until the next Check, where they are removed and named. Before, both removed them without saying so.
- The scripts the app runs on a machine now spell out the letters and digits they accept, instead of ranges that a machine's language setting can widen. On an older shell under a UTF-8 language setting, a Check could take a folder whose name only looked like a session's for one of an ended session.
- The Feature Guide, the guided tour, the onboarding notes, the tips and the Settings help now say where Codex runs: on this computer, and on a Linux machine through the session helper, as a preview in the app on Windows. They no longer say Codex runs on this computer only. On a Mac or a Linux computer, the session dialog now says that a Codex config for another machine starts nothing there and to choose Local. The Settings help for Classic terminal copy/paste says a right-click pastes on the input line only.

### Fixed
- Restart on a tab through the session helper whose Connection is SSH now carries on with the conversation the tab was on. Before, it started a new one, and you had to type /resume to pick the earlier one up. A tab whose first start failed, or one you closed and opened again, still starts a new conversation.
- A Claude Code tab that comes back to a session its machine kept (an SSH Persistent tab, after you quit or updated the app) takes pictures again. Before, it always said image paste was not available. It still says so in two cases, in Known issues: when its account does not read as signed in on that machine, and for a session started before 2.1.3-beta.21.
- A canvas note sent just as an SSH Persistent tab closes, restarts or the app quits is now sent. Before, its Enter could be lost and the note left unsent at the prompt. The tab now waits up to three seconds for that Enter. A note sent in the instant an update closes the app can still be left at the prompt (in Known issues).
- A right-click in a terminal with nothing selected now pastes only on the input line. With Classic terminal copy/paste on, which is the default, a right-click used to paste into your prompt wherever it landed, in the output, in blank rows, on the pane's edge or in its top right corner. Now it pastes on the line your prompt is on, or, for a program that draws a box around its prompt, such as Claude Code, on the rows of that box. Anywhere else it opens the terminal menu, so a paste there is one deliberate click. A right-click on a selection still copies, and one on a link still offers Copy link address.
- Menus, context menus and popovers are no longer hidden behind the browser pane or the claude.ai (artifacts) pane. Before, with either open, the session's right-click menu in the sidebar was cut off at the pane's edge, with Switch Account, Open artifacts and Close Session out of reach, and other menus near a pane were cut off the same way. While a menu is open over a pane, the pane shows a still picture of itself so nothing flickers, and it comes back live when the last menu closes. Dialogs and page tabs hide a pane as before.
- A drawer, menu or dialog left open on one page or session no longer affects another when you switch with Ctrl+Tab or Ctrl+1 to 9. Before, one left open in a tab you had left could keep a pane hidden in the session you switched to, take its Escape key, or, from the status strip's Switch account picker, switch the session's account when you typed a digit into a page.
- On Windows, the step that makes the app's own folders private to your user now works for any account name and folder path, in any language. Before, a name or path with a letter outside plain English, such as an accented letter or Japanese, made the check read as failed: it was logged for each folder, its work was repeated, and it was never counted as done. It now reads folder rights by account number instead of by name.
- The Windows uninstaller no longer says there is nothing to remove for a data folder whose path is too long for it to read, 260 characters or more. Before, after Remove them, it said nothing, deleted its registry entry, and left your data on disk. Now it keeps that folder and the entry, and names the folder in its message. It names Electron's folder, and a downloaded update it cannot read, in the same way. It also compares the app's folder names exactly, so a look-alike name, such as one with an invisible character in it, is no longer taken for one of the app's and removed.
- After a terminal or session the session helper holds is lost a second time within a minute, the note above it now says it was not restarted and points to Restart. Before, the terminal said it was not restarted, but the note above it still said the app had started it again. The words in the note and in the terminal are now the same.
- On Linux, the Credential Storage and Resources Folder tips no longer show Windows text. The first said passwords are protected by Windows DPAPI, and the second gave a %LOCALAPPDATA% path. They now name the folders and the keyring Linux uses. On every system the two tips are also corrected: Credential Storage says which file holds which secret and no longer says stored values carry an enc: prefix, and Resources Folder no longer lists a logs folder the app does not write there.
- With Sentinel off, the app no longer writes an error line to its log at every start (No handler registered for sentinel:getState). Nothing showed in the app, but the line sat among real errors when you sent logs. Sentinel's state read now answers while it is off, and its other actions stay off.

## [2.1.3-beta.24] - 2026-12-01

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code account in on a Linux machine (a preview, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.23, download its installer from the GitHub releases page and run it over this version.

> A fixes beta. The Windows uninstaller now removes its caches and asks whether to keep or remove your data. The first-run walkthrough now shows the Beta mark. After a relaunch, one Claude Code conversation is no longer resumed in two tabs. With the session helper on, the terminals and sessions it holds on this computer now keep running while the app stops answering for a while, and a tab that loses one starts it again by itself. On macOS and Linux, Claude CLI Setup is no longer offered again after each update when you finished it without sending a message. On Windows, the first Claude Code session you start after opening the app no longer freezes the window; on a busy computer that could take about a second. A Check on a machine you added now says how many earlier copies of the session helper it removed there.

### Added
- The Windows uninstaller now asks what to do with your data. Its second page, Your data, names your data folder and your resources folder and offers two choices. Keep them. Reinstall later and pick up where you left off. Remove them. Deletes what AI Code Conductor made in these folders. Accounts you added in the app will need signing in again. Nothing else in these folders is touched, and your Claude Code, Codex and SSH folders are never touched. Keep them is the default. Remove them also clears the app's own folder of browser sign-ins and its settings in the registry, so a reinstall starts from first-run setup. A silent uninstall keeps your data unless it is given --delete-app-data, and an update never removes anything. Before it finishes, the uninstaller names in one message any folder it kept, for example one with a file still in use.

### Changed
- Every Windows uninstall, a silent one included, now also removes the updates the app downloaded, the in-app browser's temporary files and the copy of the installer that Setup leaves in your local app data folder. Setup now removes that installer copy right after each install too, so that copy no longer stays there. The uninstaller's own temporary copy stays in your temp folder: a running program cannot delete itself, and Windows removes it at the next restart only when the uninstall was started as administrator. On a Mac or Linux there is no uninstaller; the User Guide and the Feature Guide list the folders to delete by hand.
- On the Machines page, a Check on a machine you added (the remote sessions preview on Windows) now removes the earlier copies of the session helper that updates left there, except any a session kept there still uses, and says so: its message names how many it removed and how much space they took, and how many it kept. Before, they were removed only when the machine kept no session at all, and without saying so. A copy it kept goes at the next Check after that session ends. A machine the app cannot reach keeps its earlier copies until its next Check.
- When the app stops answering for more than five seconds, its log now also names the last request it was handling, which helps find the cause.

### Fixed
- With Plain terminals through the session helper or Claude Code and Codex sessions through the session helper on (previews, both off by default), a terminal or session the helper holds on this computer now keeps running while the app is still running but has stopped answering for a while. Before, the helper counted the app as gone after a few minutes of silence and ended what it held, so every held tab ended with an error when the app woke up. Now it keeps them while the app's own process is alive, and each tab shows its terminal again, with what it printed meanwhile, once the app answers. If the app has really gone, they still end after two minutes, as before. A terminal or session that a version before 2.1.3-beta.24 started is not kept this way.
- With the same switches on, a tab whose terminal or session on this computer was lost all the same now starts it again by itself, at most once a minute, with a note above the terminal, instead of ending with an error. A Claude Code tab resumes the conversation it was on, or offers the resume list when the app does not know which it was. A Codex session starts as its Restart starts it. A partner terminal starts again on its own and leaves the session beside it as it is.
- After a relaunch, one Claude Code conversation is no longer resumed in two tabs. Before, when you opened a conversation in a second tab with /resume while the first tab's Claude Code had ended on it (or the first tab had not been opened yet since the app started), both tabs were saved on it, and after a relaunch both resumed it and wrote into it, with nothing on screen to say so. Now the tab you opened it in keeps it, and the other tab comes back on the resume list. A tab list saved by an earlier version that already holds two tabs on one conversation is put right at its first start: one tab keeps it and the other opens the resume list. A tab that would resume a conversation another tab's Claude Code is still running on starts a new conversation instead. The app sees a /resume only with session logging on, which is the default. With it off, a tab list that already holds two tabs on one conversation is still put right at the start.
- On macOS and Linux, Claude CLI Setup is no longer offered again after each update when you finished it without sending a message. Before, the app looked only for the folder Claude Code makes once a message has been sent, and Claude Code never makes it when you only answer its question about trusting your home folder. The app now also reads Claude Code's own record that its first steps, sign-in included, are done. On Windows it now also counts a trusted install folder, or a trusted folder above it; that has not been seen on a Windows machine yet. The screen can still come back if Claude Code was never set up under your own user account, for example when you sign in to Claude only through the app's accounts, or if you have set CLAUDE_CONFIG_DIR; Skip for now dismisses it, and it stops once you have saved a config or a command button (in Known issues).
- While the beta channel is in effect, which is the default on a beta or rc build, the first-run walkthrough now shows the Beta mark (RC on an rc build) beside the app name at the top. Before, the walkthrough covered the title bar and the footer, where the mark normally sits, so a fresh install of a beta showed none until the walkthrough ended. It shows none while the stable channel is in effect: a stable build with nothing else saved, or any build where you chose Stable only. The two screens before the walkthrough, the folders page and Claude CLI Setup, still show none. The mark is also easier to read in the title bar while a service problem tints the title bar.
- On Windows, the first Claude Code session you start on this computer after opening the app no longer freezes the window. On a busy computer that could take about a second. Before, the app made the folders the session uses private to your user one after another, and the whole window waited for each. That work now runs in the background first, and the session starts when it is done, or after a short wait if it is slow.

## [2.1.3-beta.23] - 2026-12-01

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code account in on a Linux machine (a preview, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you later install a stable release and want stable releases only, open Settings, General, Update Channel and choose Stable. A beta build can leave Beta saved, and a stable release would then keep offering betas.
- To go back to 2.1.3-beta.22, download its installer from the GitHub releases page and run it over this version.

> A fixes beta, with a new look for the Machines page. Each machine now shows what kind it is, with its mark (Windows, macOS, Ubuntu, Rocky Linux, Debian, Fedora, Raspberry Pi or Linux), and on Windows the machines you added say when they were last seen and can be filtered and sorted. After a crash or a power cut, a restored Claude Code tab now resumes the newest conversation it was on, not an older one. The footer Update button and Install now in Settings install only what a fresh check finds, a beta build checks the beta channel from its first start, a rebound image paste key is found for a Claude Code account, and a sign-in tab on an inactive account is refused. The Claude CLI Setup check now finds a folder whose path has a space, underscore or dot, and the built-in Codex Routing channel rule is removed, because it could never fire.

### Added
- The Machines page now shows what kind each machine is, led by its mark. This computer's card shows the mark of its system with its name, version and architecture, for example Windows 11 and x86-64. A Mac shows a plain laptop outline beside the word macOS, not Apple's logo. Each machine you added for remote sessions (a preview, off by default) leads with Ubuntu, Rocky Linux, Debian, Fedora, Raspberry Pi or the Linux penguin, and names its system, version and architecture, and for a Raspberry Pi its board. Check reads these, so a machine you added before this version shows plain Linux until you press Check for it.
- On Windows, each machine you added (the remote sessions preview) now says when it last answered: Seen just now, Seen with the time today, or a day or a date. A machine whose last Check could not reach it at all says Not reachable, with its mark greyed and when it was last seen. The list can be filtered by name or address, by kind and by status, and sorted by Last seen, Name or Kind. The count says how many show, and Clear shows them all again.

### Changed
- The rest of the Machines page is tidier. The section for machines you added is now called Other machines, not Linux machines. A card folds its accounts to one line, such as Work signed in, Personal not, and opens to the rows. Held terminals, kept sessions and accounts are one line each, and the longer sentence is there when you point at one. A held terminal reads Attached or Detached. A failed self-test now says why on the card, and How remote tabs work, beside the section's title, says which tabs go through the session helper and how accounts sign in. This computer's card now lists your Claude Code accounts, each signed in or not, with Manage to open Settings, Accounts.
- Nothing changes for you: the built-in Codex Routing channel rule is removed, because it could never fire. It was meant to send a Codex review of a pull request to the session that wrote the pull request, but the app never makes a review that names a pull request. A Codex review still comes back as the reply to the session that asked for it. The rule had no screen of its own; its saved entry is cleaned up unless you edited it by hand.
- The Feature Guide's picture of the Machines page is retaken to show the new page.

### Fixed
- After a crash, a power cut or a killed app, a restored Claude Code tab now resumes the newest conversation it was on. Before, a tab you had moved to a new conversation with /clear or /resume came back on the conversation it was on at the last save of the tab list, with nothing to show it was old. The app now saves a tab's place as soon as it moves to another conversation, and the saved tab file is flushed to the disk so a power cut cannot leave it half written. At the next start, a newer conversation record wins over an older saved one. This needs session logging on, which is the default; with it off a tab restores as before. A tab that never moved restores as before.
- The footer Update button and Install now in Settings now install only what a fresh check of the update channel finds. Before, a check that found nothing left the earlier offer in place. A beta tester who switched to the Stable channel could still install the beta on that copy from an offer that was still showing, and two checks that answered out of order could keep the older answer. Now, if the fresh check finds nothing or cannot reach GitHub, nothing is installed and the message says Installer not found.
- In Settings, Check for Updates now starts over when you change the update channel, so it never keeps offering what the earlier channel found, and Install now can be pressed again after an update was cancelled or failed. Before, it stayed on Installing until you opened Settings again.
- A beta or rc build now checks the beta channel from its first start. Before, it asked the stable channel until the Review page of first-run setup saved Beta, so a fresh install was not offered a newer beta for the first minutes, and a beta installed over a finished install on the stable channel was never offered one and showed no sign of it. The Beta mark in the title bar and footer, and the fuller logging meant for beta builds, follow the same channel from the first start. A choice you make is kept: choose Stable in Settings, General, Update Channel and a beta build stays on stable. A stable build checks stable unless Beta is already saved, by your choice or left by a beta build that ran here before; choose Stable to go back.
- Alt+V now finds an image paste key you rebound for a Claude Code account the app manages. Before, it read that account's keybindings file from the wrong folder, so a rebound key was missed: the app pressed the old key, nothing attached, and the hint named the wrong key. It now reads the .claude folder inside the account's own folder, where Claude Code itself looks (on a Mac, your own .claude folder).
- A sign-in tab for an inactive Claude Code account is now refused before anything starts, with a sentence that says to make the account active first (Make active in Settings, Accounts) and then sign it in again. Before, the tab opened, and after /login it could be used as a full Claude Code session on an account you had made inactive. A plain terminal is unchanged. An inactive account with no name is now named by its email in this refusal and in the one for a Claude Code tab, not as this account.
- The Claude CLI Setup check and the GitHub panel's Session Context now find Claude Code's folder for any path that has a space, an underscore or a dot. Before, both looked for a folder name Claude Code never makes for such a path. On a default Windows install, whose install folder has spaces in its name, the check could never pass, so with no saved configs or command buttons Claude CLI Setup showed again after every update even when you had finished it. Session Context showed no recent files or issue references from the conversation for a project with such a path. On macOS and Linux, a setup finished without sending a message is still offered again after an update while nothing is saved (in Known issues). On Windows this case has not been checked yet.

## [2.1.3-beta.22] - 2026-11-29

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code account in on a Linux machine (a preview, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- To go back to 2.1.3-beta.21, download its installer from the GitHub releases page and run it over this version.

> A fixes beta, from the beta.21 smoke test. A Resources folder chosen at first run now keeps that first session's settings, so the next start no longer repeats first run, loses What's New or falls back to the stable update channel, and a first run an earlier version already caught can be recovered. The sign-in tab for a Claude Code account now starts Claude Code itself, so you only sign in there, and it no longer trips Windows PowerShell's script policy. A Codex review no longer pastes its findings a second time into the session that asked, a beta's first run shows its waiting update, the Claude CLI Setup screen shows once, and the Windows exe's file properties show the full version.

### Changed
- Nothing changes for you on a packaged build: the old route that typed an image's file path into a session, kept for one beta behind a test switch, is deleted. Pictures reach Claude Code and Codex only through the assistant's own clipboard paste, as in beta.21. A tab on the usual SSH path still asks Claude to fetch the picture over the connection.
- Settings, Custom Commands, Snap no longer shows a Button colour. Choosing one did nothing: the Snap button had long stopped being drawn in it.

### Fixed
- A Resources folder chosen at first run now keeps that first session's settings. Before, the first session was saved in the default folder, and every later start read the chosen folder's empty settings: first run again, no What's New, and the update check back on the stable channel for a beta tester. Your settings folder now follows the Resources folder you choose. If a first session is still sitting in the default folder from an earlier version, the first start on this version can copy its settings across once. It adds only the files the chosen folder lacks, keeps any file already there, deletes nothing, and leaves a note, SETTINGS-COPIED-TO-CHOSEN-FOLDER.txt, in the old settings folder. Settings you saved on a start since then stay as they are.
- A Codex review no longer pastes an unrequested block, Codex review found N issues on #undefined, into the prompt of the session that asked for it. This happened after every successful review, here or on a machine. The findings come back as the review's own reply, as before.
- On Windows, when the vision browser's launcher hands off to another browser process and exits within two seconds, the app now tracks the browser that took its place. Closing the app's window, Close sessions, an update install and Stop then end it. Before, it was no longer tracked and kept running until the next start. A quit in the first few seconds after the vision browser starts can still leave it for the next start to end.
- The footer Update pill now checks again when the update channel changes. Before, on a beta's first run it checked once on the stable channel and showed nothing until the next scheduled check or a restart, even though Check now in Settings found the beta at once.
- A fresh install with Claude Code installed but signed out no longer shows the Claude CLI Setup screen twice in a row. It shows once, inside first-run setup, and a fresh install that chose Use Codex only no longer meets it again either. A later start of a new version with Claude Code still not ready asks for it again, as before.
- On Windows, the installed AI Code Conductor.exe now shows the full version, such as 2.1.3-beta.22, as its Product version in the file's properties. It showed 2.1.3.0. The installer, Add or remove programs and the app itself already named the full version.
- The sign-in tab for a Claude Code account (from adding an account in Settings, Accounts; from Sign in again, Sign in as its own account or Sign in again now on an Account usage card; or from Sign in on the Insights page) now starts Claude Code itself under that account, so you only sign in: when it asks, or by typing /login. Before, it told you to run claude, which Windows PowerShell can refuse for a Claude Code installed with npm (its default script policy blocks the script), and then the account was never signed in. The tab counts as Claude Code in use while it waits and while it runs, so you cannot switch Claude Code off while it is open. It never starts on this computer's own Claude sign-in, and the app still notices the sign-in itself.

## [2.1.3-beta.21] - 2026-11-29

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- A picture you paste or Snap now goes through your clipboard. Snap leaves its picture there, and an image file you copied and paste into Claude Code is replaced on the clipboard by its picture. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.
- Signing a Claude Code account in on a Linux machine (a preview, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- If you use the remote sessions preview, press Check once for each Linux machine after this update: Check installs the new session helper there, which carries pictures and reviews.
- To go back to 2.1.3-beta.20, download its installer from the GitHub releases page and run it over this version.

> Pictures now reach Claude Code and Codex through each assistant's own clipboard paste, and no file path is typed into any session. Alt+V and Snap put the picture on the clipboard and press the assistant's own paste key, Ctrl+V with only a picture pastes it too, and the very busy Windows computer that made Codex get the picture's file name instead is fixed. On Windows, with remote sessions through the session helper on (a preview, off by default), a Claude Code tab on a Linux machine takes pictures the same way, and a Codex review asked for from it runs on that machine (Linux x86-64 so far). Right-click a prompt button and choose Send to all sessions to send one press to every session, or the ones you pick.

### Added
- A picture you paste or Snap now goes into a Claude Code or Codex session through the assistant's own clipboard paste, with no file path typed. Alt+V and Snap put the picture on this computer's clipboard (nothing is written when it is already there) and press the assistant's own paste key, so it shows as [Image #1]. Click into the session first and only [Image #1] appears; with the focus elsewhere in the app, the app also sends a short sentence and presses Enter. This works on Windows, macOS (Option+V) and Linux. On Linux, Claude Code reads the clipboard with xclip (X11) or wl-paste (Wayland), and the hint names them when the one your desktop needs is not installed. On a Mac and on Linux this was checked on test computers only: Wayland desktops, and a Mac's own privacy prompt about pasting from other apps, are not checked yet (in Known issues).
- Ctrl+V (Cmd+V on a Mac) with only a picture on the clipboard now pastes it as a picture in a Claude Code or Codex session, on this computer or in a Claude Code tab through the session helper. With text on the clipboard it pastes the text, as before. In a plain terminal, a partner shell and an SSH tab on the usual path, it still says there is nothing to paste.
- On Windows, with remote sessions through the session helper on (a preview, off by default), Alt+V, Ctrl+V with only a picture, and Snap now work in a Claude Code tab on a Linux machine. The picture goes to the machine over the tab's own connection and Claude Code there pastes it with its own paste key, so it shows as [Image #1]. The machine needs no display. This was tried on a Linux x86-64 machine; an arm64 machine, such as a Raspberry Pi, has not been tried yet, and macOS and Windows machines come later.
- On Windows, with remote sessions through the session helper on (a preview), a Claude Code tab on a Linux x86-64 machine can now ask for a Codex review, and it runs on that machine: the app reads the change there and starts Codex there, on the machine's own Codex sign-in, so it reviews the copy the tab works on. Codex must be installed and signed in on the machine, and its last Check must have found it. The last line of the reply names the machine, the model and the effort. An arm64 machine refuses a review with a reason until it is proven there, and a tab on the usual SSH path is still refused (in Known issues).
- Right-click a prompt button that is not set to send to every session and choose Send to all sessions to send that one press to every open Claude Code and Codex session, or only the ones you pick: the same question, All or Choose sessions, that Shift+click on a Global button asks. It works for a Global prompt button or one that belongs to a single config, and the button itself does not change. The item is greyed out, with its reason, for a button with arguments or in Ask Conductor.

### Changed
- After Snap, the picture stays on your clipboard, as a Snipping Tool picture does, so you can paste it elsewhere. When the assistant does not show a picture, the app types nothing more and a hint above the command bar says why, with the picture still on the clipboard. It never types a path in its place. Claude Code's paste key is read from the account's keybindings file; when the app cannot send that key, the hint asks you to press Claude Code's own key.
- In a plain terminal, or a session's partner shell while its partner view is shown, Alt+V now goes to the program there as a key and no path is typed. Before, it typed the image's path. A program you start there by hand reads the clipboard itself.

### Fixed
- On Windows, a picture you Snap into a Codex session, or paste there with Alt+V from outside the terminal, no longer reaches Codex as text naming its file when the computer is very busy. Codex now gets one key press instead of a path whose characters had to arrive quickly enough to count as a paste. In the load test (eight presses each for Codex and Claude Code, with up to three busy processes on a test computer), every picture arrived as the picture.

## [2.1.3-beta.20] - 2026-11-27

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- Signing a Claude Code account in on a Linux machine (a preview, off by default) keeps that sign-in on that machine, in a folder only your user there can read. Nothing is copied from this computer. Sign out on the Machines page ends it, and Remove signs the accounts out first.
- To go back to 2.1.3-beta.19, download its installer from the GitHub releases page and run it over this version. If you signed accounts in on a Linux machine, Sign out each one on the Machines page first if you want it signed out: 2.1.3-beta.19 does not know about them.

> Every code review now says which model and effort it ran on, and the session that asks for one can choose both. The Account usage page is now one grid that shows every account at once, with sorting, a provider filter and a note on which account has the most room. The app now renews a Claude Code sign-in that is still valid by itself, and asks you to sign in again only when you must. On Windows, with remote sessions through the session helper on (a preview, off by default), you can sign a Claude Code account in on a Linux machine from the Machines page, a Claude Code tab there starts on its config's account, and Switch Account works on it.

### Added
- A Claude Code session can now ask for a Codex review, and a Codex session for a Claude review, on a model and an effort it chooses. It picks from the models and levels that reviewer offers; any other choice is refused with the list, and nothing runs. Left unset, a review runs as before.
- Every review now ends with a line that names the model and the effort it ran on, and where each came from: the asking session, the default, or the app's environment. Where nothing confirms a value, the line says it was requested, not confirmed. A Codex review with no model chosen says it ran on the reviewer account's default model, not named. While CLAUDE_CODE_EFFORT_LEVEL is set in the app's environment, a Claude review refuses a chosen effort and says why.
- The Account usage page is now one grid of cards, as many columns as fit, and every card appears at once with its last reading while its fresh one is on its way. Each bar shows what is left. Sort by 5h left, Weekly left or Name, and with Claude Code and Codex both on, show All or one of them; the page remembers both. Cards fall into Most room, Some room and Not usable now, the line above them names the account with the most room, and a Claude Code account's plan shows beside its name.
- On Windows, each Linux machine's card on the Machines page (remote sessions preview, off by default) now has How accounts sign in here, which offers Sign in on this machine, and Accounts here, which lists your Claude Code accounts with Sign in on that machine and Sign out. Sign in opens a tab on the machine that runs Claude Code's own sign-in, and the sign-in stays there, in a folder of its own for that account. Check reads who is signed in. If the machine was already signed in as one of your accounts, the app uses that sign-in, and Sign out asks first, naming it as the machine's own.
- With the remote sessions preview on (off by default), an account's card on the Account usage page now has On machines lines: this computer, then each Linux machine you added, saying signed in, signed in as another account (never used), not signed in, or not read yet, with Sign in on that machine where it helps.
- A Claude Code tab through the session helper now starts on its saved config's account on that machine, not on whatever the machine happened to be signed in as. If that account is not signed in there, nothing starts and a notice offers three ways on: Sign in on the machine, use another account that is signed in there, or Cancel. A config with no account still starts on the machine's own sign-in.
- Switch Account now works on a Claude Code tab through the session helper. Its list marks each account's sign-in on that machine; an account that is not signed in there opens the same notice. The conversation carries on, because every account's folder there shares its conversations. A tab the helper keeps until you end it is ended first and started again on the new account. Today's plain SSH tabs and terminal-only tabs still refuse it.

### Changed
- On the Account usage page, a card now says In use, Refreshing, Out of 5h until a time, Parked, or Sign in again. Each card's menu has Read usage again (it was Retry) and, for a Claude Code account, Sign in again now.
- The tab you get from Sign in again no longer says Setting up a new account. It tells you to run claude there, since a sign-in that is still valid renews by itself, and to choose /login as the same account only if you are asked.
- Remove on a Linux machine's card now lists the accounts signed in there, signs them out first, and then removes the helper. If the machine does not answer, it names the accounts left and where to end each, and offers Remove anyway. Sign out removes only that account's folder. Sign out is not offered while a tab runs on that account there; close the tab first.
- If a machine has an account folder that may be this computer's own from an earlier install of the app, the machine's card, the account's card and the notice say so and offer Adopt. It asks first and changes only the folder's mark: nothing is signed in, signed out or removed. A folder the app on another of your computers made is named as used by the app on another computer and left alone.

### Fixed
- A Claude Code account that is still signed in no longer asks you to sign in again. The app now renews its sign-in itself, through the same address Claude Code uses, and shows Refreshing meanwhile. The primary account is renewed by asking Claude Code itself (claude auth status), with no window. The card says Sign in again only when the sign-in has expired, has been revoked, is missing, is the same account as another, or is the wrong account, and it names which. The forced sign-in countdown now follows the new sign-in.
- On Windows, a Claude Code tab opened at start no longer waits 20 seconds or more before Claude Code starts on a computer with many Windows PowerShell modules installed and no list of them yet (Windows PowerShell writes that list only from a session that runs for a while). The app's PowerShell commands now name each command together with its module, so Windows PowerShell no longer searches every module first: a tab's start-up line, the folder checks at start, the look for Claude Code through your PowerShell profile, the app's checks of Codex and the vision browser, and the set-up on a Windows SSH host. A tab opened at start also no longer waits for the check of the folder kept ready for the next new account.

## [2.1.3-beta.19] - 2026-11-27

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- To go back to 2.1.3-beta.18, download its installer from the GitHub releases page and run it over this version. If you used the remote sessions preview, first End every session a machine keeps for an SSH Persistent tab (Machines page): 2.1.3-beta.18 cannot list or end one, and would start that tab again on the usual SSH path beside it.

> On Windows, the remote sessions preview (off by default) now adds arm64 Linux machines, such as a Raspberry Pi, as well as x86-64 ones; keeps an SSH Persistent tab on its machine until you end it, through a quit or an update; and names a helper tab's account on its status line, with its weekly limits by model and extra usage when this computer holds that account and has a current reading for it. In a narrow pane, a Codex 0.170.0 or 0.172.0 session now takes prompt buttons and canvas notes after its first prompt when its title wraps onto a second row, and Codex up to 0.172.0 counts as tested.

### Added
- On Windows, the Machines page can now add an arm64 Linux machine, such as a Raspberry Pi 5, as well as an x86-64 one, for the remote sessions preview (off by default). The installer carries a session helper for each, and the machine's own answer picks which file is sent.
- On Windows, a Claude Code tab through the session helper on a Linux machine you added (the remote sessions preview, off by default) now names the account it runs as. It shows the weekly limits by model and extra usage when this computer holds that account and has a current reading for it; otherwise it says they are not available and keeps the host's own five-hour and weekly bars.
- On Windows, SSH Persistent tabs can run through the session helper too (preview, still off by default): on a Linux machine whose logind does not end your processes at logout, the session is kept on the machine until you end it. Close it with Leave running, quit or update the app, and the next start brings it back where it was, with its status line, the hook events it missed and its tools; End ends it. The Machines page lists each machine's kept sessions with Re-attach and End, also while the switch is off. A config with a session still under tmux stays on the usual SSH path until that session ends.
- An SSH Persistent tab whose kept session has ended on its machine (for example after the machine restarts) says so at once and offers Restart, which starts a new session on the same conversation. A saved config's SSH-Persistent badge names the session helper when the helper keeps its sessions.

### Fixed
- Sessions held by the session helper on a remote Linux machine stay reachable when a clean-up of /tmp removes their connection file.
- Session settings a quit left on a Linux machine are removed at the next start, not only at the next Check.
- A Check on a remote machine now removes the session helper an earlier version of the app left there, when no tab runs there through the helper and no session is kept there.
- In a narrow pane, a Codex 0.170.0 or 0.172.0 session now takes canvas notes, Ask Conductor questions, the app's own Codex commands, Watchdog retries and prompt buttons after its first prompt, when the conversation's title runs onto a second row under Codex's prompt. Before this fix, the app typed nothing there and the command bar said the prompt was not sent.
- Codex up to version 0.172.0 now counts as tested. With such a Codex, the Set up Codex page, the Providers card and Sentinel no longer say it is newer than the versions this app was tested with, and a closed Codex account's usage card fetches a fresh reading instead of showing its last one. Before, Codex 0.172.0 got that notice.
- With remote sessions through the session helper on (a preview, off by default), a canvas decision line typed into a Claude Code tab on a Linux machine is now sent whatever its length. Before, a line of 63 characters or more would have been left typed at the prompt (an approval line is 59 to 61 characters today).
- With both helper switches off, a start now also removes the empty kept folder and the store folder (holding nothing, or only its lock) that an earlier run with the helper on left in the helper's folder, then that folder if it is then empty.
- Plain terminals through the session helper again send an Enter you typed during a reconnect straight away; Claude Code and Codex sessions keep the short wait they need.
- With remote sessions through the session helper on (a preview, off by default), the Session Watchdog now watches a Claude Code tab on a Linux machine you added, as it does a usual SSH tab: it shows its pill there and types its retry after a usage limit, an overload or a safeguard flag.
- The Session Watchdog now types its retry into an SSH tab whose screen still shows the message you sent above Claude Code's empty prompt, and into one in manual or plan mode. Before, it read that message as an unsent draft, or the manual or plan mode footer as a screen that was not Claude Code's, and kept waiting.
- The Session Watchdog now sends its retry whatever the length of your retry message in a Claude Code tab on this computer or over SSH, as it already did in a tab through the session helper on a Linux machine; before, a message of 63 characters or more could be typed there and not sent, and each retry added to it. In a Claude Code session on Windows it also waits while you have a message typed and not sent; before, it typed its retry onto yours and sent the two as one.
- A retry message changed in Settings now reaches the sessions already running, from their next retry; before, only sessions started after the change used it.
- With Claude Code and Codex sessions through the session helper on, Restart on a held Claude Code tab now carries on with its conversation, as on any other tab; before, it showed the list of earlier conversations.
- With Codex 0.172.0 on Windows, the app reads which conversation a resumed Codex session is on from the session's own hook events, as it does for a new one; before, it set them aside, with a warning in its log.
- On Windows, with Claude Code and Codex sessions through the session helper on, a session started after an update that kept another one running is held by the helper again; before, it ran the usual way. A tab the helper tried to hold and could not now says so in one line, before its program's output.
- Restart pressed while the Agent Canvas, the logs or the browser is in front of a tab's terminal now starts the session at once; before, it waited until the terminal was shown again.
- On Windows, a Snap press with no desktop to capture (a locked screen, or a session with no screen) now says so above the command bar; before, nothing happened.
- When Claude Code reports a weekly limit and no 5-hour one, a session's status line now shows the weekly figure and its reset, and the 5-hour meter says not reported; before, both meters showed as waiting for the status line. The usage popover the Copilot meter opens reads the same way.
- In a narrow window, a session's status line now gives these up before it cuts any rate-limit meter's label, bar or percentage: the Copilot meter, where shown, goes first, then the reset times shorten (the full time is in the meter's tooltip), then the token, cost, lines and time figures. Before, the weekly meter could be cut off at the end of the line while those still showed.
- A session that asks for you while a page such as Machines or Settings is in front now marks its tab and its card, also when it is the session you looked at last.
- The Feature Guide's Reference now shows each known issue as a paragraph of its own; before, the whole list ran together as one paragraph.

## [2.1.3-beta.18] - 2026-11-25

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- To go back to 2.1.3-beta.17, download its installer from the GitHub releases page and run it over this version.

> On Windows, a Claude Code tab through the session helper on a Linux machine you added (the remote sessions preview, off by default) now has its status line, its hooks and the Conductor's tools, and runs at the effort level set in your Claude Code settings on that machine. Also on Windows, a Codex session started on this version and kept running through an app update (the agent sessions preview) keeps the hook events it makes meanwhile, and a full uninstall now also removes the folders a Codex session's resume list left in your temp folder.

### Added
- On Windows, a Claude Code tab that runs through the session helper on a Linux machine you added (the remote sessions preview, off by default) now has its status line, its hooks and the Conductor's tools (the Agent Canvas, the browser, and image paste and Snap); its status line does not show the account, the per-model weekly limits or extra usage yet.

### Changed
- Under the hood, prompt buttons, broadcasts, canvas notes, Alt+V images and the Watchdog's retry now type into each session by that session's own assistant's rules, which is groundwork for more assistants; nothing you see changes.
- Checked in this version: a Snap picture, Rectangle or Whole screen, goes into a Codex session on this computer as Codex's own pasted image ([Image #1]) and is sent once also while Codex shows a warning count under its prompt, as an Alt+V image does. (Measured with Codex CLI 0.157.1 on a GitHub Windows Server 2025 runner, one 1024 by 768 display at 100%, 3 presses of each.)

### Fixed
- A Claude Code tab through the session helper (the remote sessions preview) now runs at the effort level set in your Claude Code settings on that machine, as a usual SSH tab does; before, it ran at the model's default effort.
- A full uninstall on Windows now also removes the folders a Codex session's resume list left in your temp folder, and finds the same temp folder the app used even when TEMP and TMP point to different places.
- On Windows, with Claude Code and Codex sessions through the session helper switched on, a Codex session kept running through an app update now keeps the hook events it makes during the update, so its tab is marked when a turn ends or asks for approval. This holds for a Codex session started on this version or later.
- A Claude Code tab through the session helper (the remote sessions preview) now shows one plain pill in its header, "Account not shown through the helper yet", instead of loading pills that never filled.
- On the Machines page, opening the Remove question now clears the notice an earlier Add, Check or Remove left, so an old answer no longer sits under the new question.
- A session card in the sidebar now keeps about ten characters of its name, or all of a shorter name, beside a full row of badges; badges that do not fit move to a second line instead of cutting the name short.

## [2.1.3-beta.17] - 2026-11-25

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- To go back to 2.1.3-beta.16, download its installer from the GitHub releases page and run it over this version.

> Every broadcast press now asks first: All, or the sessions you pick. On Windows, a preview runs a Claude Code SSH tab through the session helper on a Linux machine you add, and with the agent sessions preview on, an app update no longer interrupts your Claude Code and Codex sessions. An image pasted or snapped into a Codex session on this computer now goes in as Codex's own paste, a canvas decision reaches a Claude Code session while its background agents run, and the app types into a Codex session while Codex shows a warning count.

### Added
- Every broadcast press now asks first. Pressing a button set to "Send to every open session", or Shift+clicking any other Global prompt with no arguments, opens a small chooser: All sends the prompt once to every open Claude Code and Codex session, and Choose sessions lists them by tab name, Claude Code or Codex and SSH host, every one ticked, so you untick the ones to skip and press Send. Enter picks All; Cancel or Escape sends nothing. Terminal-only tabs and Ask Conductor are never listed.
- Remote sessions through the session helper, a preview that is off by default (Windows; Settings, General, under Terminal): add a Linux machine on the Machines page from a saved SSH config that signs in with a key. The app asks first, then puts one file into ~/.aicc in your account there, checks its SHA-256 against the installer's and runs a self-test; Check and Remove are on the machine's card. A Claude Code tab on a config whose Connection is SSH (not SSH Persistent), with no post-connect command and no container, then runs through the session helper there: nothing is typed into the host's shell to set it up or start it, and a dropped connection comes back within two minutes with what you missed. Not through the helper yet: the status line and usage, the Agent Canvas, the browser, the Conductor's other tools, hooks and image paste. Linux x86-64 hosts only. (Checked on Ubuntu 24.04 from Windows 11 build 22621.)
- On Windows, with "Claude Code and Codex sessions through the session helper" on (preview, off by default), an app update no longer interrupts your agent sessions: choose Save sessions, press Resume within five minutes of the new version opening, and each restored tab takes over the same running Claude Code or Codex session, with no resume, even a tab you open later. Until you open it, the session keeps the Conductor's tools, and its tab shows its attention mark when the session asks for approval, or about a minute after its turn ends, as an open tab does; it keeps its hook history when you open it. A Codex tab still on its resume list keeps the conversation you pick after the update. A restored tab takes over its kept session only when it is on the same account; if you pick another account for it, a new session starts on that account. If the version you update from did not keep sessions through an update (2.1.3-beta.13 or earlier, or that setting off), you first see this at the next update.
- Pasting or snapping an image into a Codex session on this computer now attaches it as Codex's own pasted image ([Image #1]) and sends it, instead of typing its file path. An image pasted with Alt+V goes in this way also while Codex shows a warning count under its prompt. (Measured with Alt+V and Codex CLI 0.157.1 on Windows 11 build 22621.)

### Fixed
- A canvas approval or send-back now reaches a local Claude Code session while its background or workflow agents keep working, instead of waiting until you prompt the agent. (Measured with Claude Code 2.1.330 on Windows 11 build 22621.)
- While Codex shows a warning count under its prompt (for example 1 warning, f2 to view), the app now types and sends canvas notes, Ask Conductor questions, its own Codex commands, Watchdog retries and prompt buttons in that Codex session. Before, it typed nothing until the count went away. (Measured with Codex CLI 0.157.1 on Windows 11 build 22621.)
- Compact, the model pill and Plan mode now work in Codex 0.157.1 sessions whose status line shows the model in capitals (such as GPT-5.5). Before this fix, the app said Codex was not at its prompt and sent nothing. The same fix applies when an image pasted with Alt+V falls back to typing its path. The app also types into a Codex session whose status line names a model with a space in it (seen with GPT-6.1 Terra in Codex 0.172.0): before, prompt buttons waited and sent nothing, and Compact and the model pill said Codex was not at its prompt.
- Snap on Windows: the Snap menu no longer ends up in your picture when the app is slow to redraw.
- After the app is closed by force, a start a day or more later removes the leftover folders a Codex tab's resume list left in your temp folder; the earlier Snap now closes its hidden page after each press.
- On Windows, a Claude Code tab that you make larger and then smaller again now shows its banner once, even when Windows redraws the screen before Claude Code does; before, the banner's top row or two showed twice above the screen. A narrowing also keeps your scrolled-up place, and a narrowing of the width alone keeps your text selection. (Found by replaying a recording from Windows 11 build 22621 with Claude Code 2.1.328.)
- Text you select in a terminal, whether a triple-clicked line or a drag over part of a line, stays the same text when the terminal gets narrower or wider, even after Claude Code redraws its screen, and the Live button shows after any scroll up.
- After a broadcast, the keyboard now goes to the pane the tab shows: its partner shell if that stayed up, or its agent pane once it is shown.

## [2.1.3-beta.16] - 2026-11-24

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- On Windows, Snap now takes its picture with the app's own capture and overlay by default. If a press cannot take a picture, the earlier Snap opens for that press; to use the earlier Snap every time, choose Settings, Custom Commands, Snap, Snap on Windows: Previous.
- To go back to 2.1.3-beta.15, download its installer from the GitHub releases page and run it over this version.

> On Windows, Snap now takes its picture with the app's own overlay, a rectangle or the whole screen, and the earlier Snap is a setting away. A Global prompt button can now send to every open Claude Code and Codex session. A Snap picture or an Alt+V image now reaches a Claude Code session on this computer as Claude Code's own pasted image. A Codex session the app starts no longer shows a warning count of the app's making, and on Windows a Claude Code tab you make larger keeps the lines above its banner.

### Added
- On Windows, Snap's Rectangle now shows the app's own overlay: drag an area and press Enter, or pick Whole screen; Esc cancels (there are no drawing tools). If it cannot take a picture, the earlier Snap opens instead, and Settings, Custom Commands, Snap, Snap on Windows: Previous brings the earlier Snap back. macOS and Linux keep the earlier Snap. (Checked on Windows Server 2025 with one display at 100%; a display scaled above 100%, several displays and mixed scaling were not checked.)
- A Global prompt button can now send to every open Claude Code and Codex session: turn on "Send to every open session" in its edit dialog, or Shift+click it and confirm. A small "all" pill and the button's tooltip mark these buttons. Only a prompt with no arguments can do this; terminal-only tabs and Ask Conductor never get it, and each session takes the prompt by its own rule, as a single press does.
- A Snap picture, or an image pasted with Alt+V while the focus is outside the terminal, now reaches a Claude Code session on this computer as Claude Code's own pasted image ([Image #1]), so the picture goes to the model with your message instead of only its file path. Codex and SSH sessions get the image as before. (Measured with Claude Code 2.1.330 on Windows 11 build 22621; macOS and Linux were not measured.)

### Fixed
- A Codex session the app starts (Codex 0.157.0 or later) no longer shows a warning count caused by the app's own launch, so prompt buttons, canvas notes, image paste and Ask Conductor questions are typed into it again. (Measured with Codex CLI 0.157.1 on Windows 11 build 22621.)
- On Windows, a Claude Code tab that you make larger now keeps the PowerShell lines above Claude Code's banner: scroll up and they are still there. (Measured on Windows 11 build 22621 with Claude Code 2.1.330.)
- On Windows, the app's entry in the installed programs list now names its install folder, and an uninstall ends a session helper process only while it is still the one it found.

## [2.1.3-beta.15] - 2026-11-23

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- To go back to 2.1.3-beta.14, download its installer from the GitHub releases page and run it over this version.

> On Windows, a terminal at its prompt that you make larger now keeps its last lines, and a tab you switch away from right after opening it now starts at its own size. With both session helper switches off, a start now removes the helper copies that earlier updates left behind. Quitting with a Codex session open at its hooks review screen or its composer no longer risks a five-second wait and a forced close.

### Fixed
- On Windows, a terminal at its prompt that you make larger now keeps its last lines. With Plain terminals through the session helper on (a preview, off by default), a held terminal brought back into a window of another size also keeps its long lines whole. The console built into Windows redrew its screen over older lines after each resize. Not changed: a resize while a program has the cursor hidden or draws its own screen, such as Claude Code, or while a command longer than one row is typed at the prompt. (Measured on Windows 11 build 22621; other Windows builds were not measured.)
- A tab you switch away from right after opening it now starts its terminal when you come back to it, at the tab's own size, not in the background at 80 columns, so the first screen fills the width.
- With both session helper switches off, a start now removes the helper copies that earlier updates left behind.
- Quitting the app with a Codex session open could wait five seconds and then force-close Codex; it no longer does. The quit now types keys that end Codex at its hooks review screen and at its composer (measured with Codex CLI 0.157.1 on Windows 11 build 22621). Not measured: a quit while Codex is replying or its composer holds a draft.
- On macOS, the session helper no longer fails when a connection has already closed before it is set up. The terminal title it keeps now matches the app's own terminal for titles that hold certain control characters or a long numeric kind.

## [2.1.3-beta.14] - 2026-11-22

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- To go back to 2.1.3-beta.13, download its installer from the GitHub releases page and run it over this version.

> On Windows, a terminal on this computer whose program ends by itself no longer leaves its console host running until you quit, and quitting with Close sessions no longer leaves a settings-<id>.json file in your .claude folder. The Codex model picker now lists the models your installed Codex offers. With Claude Code and Codex sessions through the session helper on, a held Claude Code session sends every hook event through the helper, and the app reads a held Codex session's screen from the helper before it types into Codex.

### Changed
- The Codex model picker now lists the models your installed Codex offers, each with its own effort levels, so a model a new Codex adds shows up without an app update.
- With Claude Code and Codex sessions through the session helper on (a preview, off by default) and the HTTP Hooks Gateway on, a Claude Code session the helper holds now sends its check before each tool runs (PreToolUse) through the session helper too, so every hook event of that session goes through it.
- With Claude Code and Codex sessions through the session helper on, the app now reads a held Codex session's screen from the session helper before it types into Codex (canvas notes, Ask Conductor questions, prompt buttons and the Watchdog's retry). It no longer keeps a second copy of that screen.

### Fixed
- On Windows, when the program of a terminal on this computer ends by itself (not a tab over SSH), the app now ends that terminal's leftover console host instead of leaving it running until you quit, including when several terminals end close together.
- Quitting with Close sessions no longer leaves a settings-<id>.json file in your .claude folder. The next start also removes the ones earlier versions left, where the file runs the app's status line for that session; any other file is left in place.

## [2.1.3-beta.13] - 2026-11-22

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- To go back to 2.1.3-beta.12, download its installer from the GitHub releases page and run it over this version.

> With Plain terminals through the session helper on, a terminal restored after the app was ended now brings its long lines back whole, and on Windows it comes back right under the earlier-output notice and takes your next command on the prompt's own row. With Codex on Windows and Linux, a canvas note sent while Codex replies now waits for the reply to end. The Usage page no longer asks Anthropic for an account a Claude Code session is using, and in Settings, Accounts an account keeps its place when you make it active or inactive, with a new All / Active / Inactive filter.

### Added
- Settings, Accounts has a new All / Active / Inactive filter at the top of the page. It narrows every account list on the page, and each choice shows how many accounts it holds; archived accounts are not counted.

### Fixed
- With Plain terminals through the session helper on (Settings, General, under Terminal; off by default), a terminal restored after the app was ended now brings its long lines back whole: its earlier output waits, for up to about 3 seconds, until the tab is at the size the terminal had. Before, a tab that opened at another size for a moment could show every long line broken. When the window's size changed between the two runs, the earlier output is still shown at the tab's new size (in Known issues).
- On Windows, such a restored terminal now keeps as many of a console's long lines as the tab holds (about 3,300 lines of three rows each, where it kept about 2,000), and its first kept line comes back whole, right under the line that says earlier output is not shown. The restore no longer loses a row, or draws your next command a line low after a second prompt.
- With Plain terminals through the session helper on, a terminal restored after the app was ended no longer answers the terminal queries in its earlier output a second time, which could put stray characters at its prompt.
- Codex on Windows and Linux: a canvas note, an Ask Conductor question or a Watchdog retry sent while Codex is replying now waits for the reply to end instead of being taken back, and Compact or the model picker says Codex is busy instead of typing into the reply.
- The Usage page no longer asks Anthropic for an account a Claude Code session is using, the primary account included. It shows the figure that session reported on its status line. An older figure reads "Last updated", never "couldn't refresh". Credits show as of their last fetch. Until a new session reports, its account shows its last figure, or says it is waiting for the session. With the status line switched off, accounts are fetched as before.
- In Settings, Accounts, making an account active or inactive no longer moves its row: each list keeps the order the accounts were added.
- Editing a Claude account (making it inactive or active, renaming it, refreshing its sign-in) no longer moves it to the end of the saved list, so the switch-account menu, Account usage and the launch chooser keep their order.
- The update log now names the full version being offered (for example v2.1.3-beta.14), so a beta can be told apart from the stable release.

## [2.1.3-beta.12] - 2026-11-21

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- To go back to 2.1.3-beta.11, download its installer from the GitHub releases page and run it over this version.

> With Plain terminals through the session helper on, a terminal shown again after the helper no longer holds its earlier output now says so in one line and asks its program, if it is still running, to draw its screen again. With Claude Code and Codex sessions through the session helper on, a session the helper holds keeps the Conductor's tools when the app's connection to the session helper drops and comes back. With Codex 0.170.0, the app now types into a Codex session while Codex shows its usual hint line under the prompt.

### Fixed
- With Plain terminals through the session helper on (Settings, General, under Terminal; off by default), a terminal the helper holds can be shown again after it printed more than the last 2 MiB the helper keeps (after a crash, after an update on Windows, or with Re-attach). It now first shows one line saying its earlier output is no longer held, and its program, if it is still running, is asked to draw its screen again. Before, the tab went on from the middle of the output with no word of what was missing, and could start with a broken character. A full-screen program that started before those last 2 MiB is then drawn on the normal screen until you start it again, and the line after the notice can start part-way (in Known issues).
- With Claude Code and Codex sessions through the session helper on (Settings, General, under Terminal; off by default), a session the helper holds now keeps the Conductor's tools when the app's connection to the session helper drops and comes back. A tool call made while the connection is down waits up to 30 seconds for the app, and if the app is not back by then, it gets the answer "AI Code Conductor is updating, try again shortly". Before, that session's tools stopped working until you typed /mcp in Claude Code or restarted the tab.
- With Codex 0.170.0, canvas notes, Ask Conductor questions, command bar prompt buttons, the app's own Codex commands and a Watchdog retry are now typed into a Codex session while Codex shows its usual hint line under the prompt. The same goes, with Codex 0.157.1 or 0.170.0, for that line when your Codex config moves the shortcuts key to F6. Before, the app typed nothing while such a line showed. It still types nothing when the shortcuts key is moved to any other key. Known issues lists that and three more cases where it types nothing, or takes its text back.

## [2.1.3-beta.11] - 2026-11-21

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- To go back to 2.1.3-beta.10, download its installer from the GitHub releases page and run it over this version.

> Codex up to version 0.171.0 now counts as tested, and the Codex model picker offers the four models Codex 0.170.0 and 0.171.0 list first. Sign in again on a Codex account now asks which account you are signing in to, the Code review row says that Codex's own sign-in on this computer cannot run reviews, and the update check names the version it offers in full. With Claude Code and Codex sessions through the session helper on, a session the helper holds now reaches the Conductor's tools through the helper.

### Changed
- With Claude Code and Codex sessions through the session helper on (Settings, General, under Terminal; off by default), a Claude Code or Codex session the helper holds now reaches the Conductor's tools through the session helper instead of the app's local port. If the app's connection to the helper drops and comes back, that session's tools stop working until you type /mcp in Claude Code or restart the tab (in Known issues).

### Fixed
- Codex up to version 0.171.0 now counts as tested. With such a Codex, the Set up Codex page, the Providers card and Sentinel no longer say it is newer than the versions this app was tested with, and a closed Codex account's usage card fetches a fresh reading instead of showing its last one. Before, any Codex newer than 0.156.1 got that notice.
- The Codex model picker now offers GPT-6.2-Sol, GPT-6.2-Astra, GPT-6.1 Terra and GPT-6.1-Sol, the four models Codex 0.170.0 and 0.171.0 list first, and 0.171.0 is the newest tested Codex. A new Codex config still starts on GPT-6-Astra, the first model every supported Codex lists, because older supported versions do not list the four new ones; pick one of them in the Model list when your Codex is 0.170.0 or newer. Sentinel's note on the Codex versions its model list was read from now names them as a plain list.
- A Codex account on one of the three plans Codex 0.170.0 added now shows its plan pill, with the name Codex gives it: Pro (Max), Academic Researchers or Academic Researchers Plus.
- Sign in again on a Codex account (Settings, Accounts, the account's menu) now asks which account you are signing in to, the same account as before or a different one, with neither chosen, and its sign-in button stays off until you pick one. Before, a box that started unticked sent the sign-in as a new account, which left two rows for one account.
- In Settings, General, Built-in Tools, Code review, when you have added no Codex account, the Codex row now says that Codex's own sign-in on this computer (~/.codex) cannot run reviews, and its Accounts link opens Settings, Accounts, where you add one. When no Codex account can review for another reason, the row keeps its short line and gains the same link. Before, it said only "No Codex account can run reviews. Add a Codex account." with no link, which looked like a bug for anyone already signed in to Codex outside the app.
- On the beta channel, Settings, General, Check for Updates now names the version on offer in full, for example v2.1.3-beta.12 or v2.1.3-rc.1, and so does the tooltip of the footer's Update pill. Before, a beta on offer read as v2.1.3, which looked like the stable release.

## [2.1.3-beta.10] - 2026-11-20

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- To go back to 2.1.3-beta.9, download its installer from the GitHub releases page and run it over this version.

> Command bar prompt buttons now send their prompt on every session, on this computer and over SSH, for Claude Code and for Codex, and a new setting makes them type only. With Codex 0.157.1, canvas notes, Ask Conductor questions, Watchdog retries and the app's Codex commands are typed into a Codex session again, and on Windows the app now sees a Codex that npm installed in a folder your PATH does not name, and offers to add that folder to your PATH.

### Changed
- New setting in Settings, Custom Commands: Prompt buttons, Send the prompt (the default) or Type it only. With Type it only, a prompt button puts its text in the session's prompt and leaves it for you to check and send with Enter, on every session. Shell line buttons always run.
- A Watchdog retry on a Codex session is now typed the way canvas notes and Ask Conductor questions are: only while Codex waits at its empty prompt, with Enter once the retry shows there, and not at all once the limit has cleared. When the app cannot confirm a line it typed into Codex, it now takes the line back only while Codex's prompt holds nothing else, so it no longer clears text you typed there meanwhile. A retry message that starts with /, such as /compact, is now typed but not sent: press Enter in the session. The default message, continue, is not affected.
- The session helper has a new part for a later release, which will carry a session's built-in tools through the helper. Nothing uses it yet, and nothing changes in this release.

### Fixed
- A command bar prompt button now sends its prompt on every session, on this computer and over SSH, for Claude Code and for Codex. Before, it could leave the text in the prompt unsent, on a Codex session and on some sessions on this computer. The text goes in first and Enter follows about a third of a second later. On Codex the prompt goes in only once Codex waits at its empty prompt: a press while Codex is working, or showing a question of its own, says so in the command bar and types nothing. Pressing a button twice quickly sends its prompt once. Shell line buttons run as before.
- With Codex 0.157.1, canvas notes, Ask Conductor questions, Watchdog retries and the app's Codex commands (Compact on the status strip, the model pill, Plan mode at launch, and the line Alt+V types for an image) are typed into a Codex session again. That Codex shows "? for shortcuts" on a line under its prompt, and the app did not recognise the screen, so it typed nothing.
- On Windows, a Codex that npm installed into npm's own folder (%APPDATA%\npm) is now seen when your PATH does not name that folder, as on a Windows account other than the one that installed Node.js. The Set up Codex page and the Codex row in Settings, Accounts now say Codex is installed but its folder is not on PATH, and offer Add it to PATH for me, in place of the install commands. Before, they said Codex was not found. In Settings, Accounts, a row that shows Codex or Claude Code as not found now checks once by itself when you first see it, so a notice like this one shows there without pressing Check again.
- Release dates in What's New and in the Feature Guide's release history no longer show a day early on a computer whose time zone is behind UTC, as in the Americas.

## [2.1.3-beta.9] - 2026-11-19

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, choosing Save sessions at an update keeps the terminals the session helper holds running only if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- To go back to 2.1.3-beta.8, download its installer from the GitHub releases page and run it over this version.

> On Windows, the installer now says why it could not end a copy of the app, the uninstaller names the files it could not remove, and an install for everyone asks the running app to close first. The console hosts a crashed run left are ended at the next start, an SSH session start no longer waits on a slow folder in PATH, and with Claude Code and Codex sessions through the session helper on, an Insights report for a Claude Code account runs inside the helper too.

### Changed
- With Claude Code and Codex sessions through the session helper on (a preview, off by default), an Insights report for a Claude Code account now runs inside the session helper too. The Machines page lists it as Insights report while it runs, with End, and a report the app could not end, after a crash for example, is ended at the next start. A Codex account's report, and every report with the setting off, runs as before.
- Every place the app types into a session by itself (Watchdog retries, canvas notes, Ask Conductor questions into Codex, channel messages and the keys it sends to close a session at quit) now goes through one part of the app. What is typed, and when, is unchanged, except that a quit now stops typing its keys into a session's terminal once a new terminal has replaced it, after a restart for example.

### Fixed
- On Windows, an SSH session start no longer waits on a slow folder in PATH, such as a network share, once the app has looked for ssh.exe in the background soon after it starts. It runs the one it found, picked by the same rule as before.
- On Windows, when the installer or uninstaller cannot end a running copy of the app, its details now say why: the copy had already exited, access was denied, or the Windows error number.
- On Windows, the uninstaller now names the files it could not remove from the install folder, such as those another user's running copy holds. After an uninstall for everyone from Program Files, those files are removed when Windows next restarts, and until then an install for everyone into that folder stops and asks you to restart Windows first.
- On Windows, an install for everyone that you approve with your own administrator account now asks your running copy of the app to close before it writes any file, or shows the box that says the app is still running. Before, the install could stop with a box that did not say why, or fail on the files the app held open.
- On Windows, when the app was ended from outside (in Task Manager, for example) or crashed, the console hosts its terminals left running (Console Window Host in Task Manager) are now ended at the next start.
- On Windows, after an update that keeps held terminals running (Save sessions), they keep running from their own helper folder: the new version no longer removes it at start. It goes at a later start, once no held terminal needs it.
- On Windows, the vision browser is now ended at quit and at the next start also for a user whose sign-in cannot read the process list through WMI. A vision browser the app could not end at quit is ended the next time the app starts.

## [2.1.3-beta.8] - 2026-11-18

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On Windows, the update to this version still ends the held terminals open in tabs, as before, because the version you update from decides what an update does. From this version on, choosing Save sessions at an update keeps them running, if the new version opens within two minutes of the old one closing. The installer's pages count toward those two minutes, so finish the installer promptly.
- To go back to 2.1.3-beta.7, download its installer from the GitHub releases page and run it over this version.

> On Windows, an app update can now keep the terminals the session helper holds running: choose Save sessions, and the new version shows them again. The session helper no longer needs the Visual C++ runtime on Windows, a Codex review runs on your reviewer account's default Codex model, and the vision browser is closed on every way the app exits.

### Added
- On Windows, with Plain terminals through the session helper on, choosing Save sessions on the update dialog now keeps the terminals the helper holds running through an app update. The new version shows each Terminal only tab and partner terminal again in its tab, with what it printed meanwhile. A held terminal that no tab shows, such as one a crash left, keeps running too, and the Machines page lists it again. Close sessions ends them, as before. The new version must open within two minutes of the old one closing. On macOS and Linux an update still ends them, and Claude Code and Codex sessions still resume their conversation instead.

### Changed
- With Claude Code and Codex sessions through the session helper on (a preview, off by default) and the HTTP Hooks Gateway on, a Claude Code session the helper holds now sends its hook events to the app through the session helper. The check before each tool runs (PreToolUse) still goes to the HTTP Hooks Gateway. The attention dot, the Watchdog and canvas notes work as before, and Codex sessions are unchanged.
- The session helper no longer wakes about 40 times a second for each terminal it holds, to check whether the program in it has ended. It now waits for that program to end instead.
- Codex reviews, Sentinel's analysis on Codex and Codex Insights reports now also run with three more Codex agent features switched off (multi_agent_v2, sleep_tool and the agents setting), which these runs do not need.

### Fixed
- On Windows, the session helper no longer needs Microsoft's Visual C++ runtime. Before, on a PC without it the helper could not start, and terminals started the usual way.
- A Codex review now runs on your reviewer account's default Codex model, at the same medium reasoning effort. Before, it always asked for GPT-5.5, which OpenAI retired from Codex with ChatGPT sign-in on October 14, 2026.
- On Windows, the vision browser no longer keeps the app's files open after the app ends.
- The vision browser is now closed on every way the app exits, including an update install.
- On Windows, the installer now closes only your own copy of AI Code Conductor that runs from the folder being installed. Other users' copies and the session helper are left alone. In a normal install it asks the app to close first, and while the app shows its save dialog the installer waits for you instead of ending it. A silent install over a remote or scheduled sign-in no longer waits forever on a box nobody can see.

## [2.1.3-beta.7] - 2026-11-17

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- Claude Code and Codex sessions through the session helper (Settings, General, under Terminal) is a preview and is off by default. When you switch it on, each Claude Code or Codex session on this computer that you start after that runs inside the session helper, launched exactly as before. SSH sessions start as before. Such a session does not survive a crash yet: when you open the app again, it is ended and its tab resumes the conversation. Quitting the app normally ends these sessions. On Windows, ending such a session also ends every program it started, even one it opened in a window of its own, so start a program that must keep running outside the session, or leave the setting off. To switch it off, untick it in Settings, General: sessions already open carry on until you restart or close them, and the Machines page lists them, with End.
- To go back to 2.1.3-beta.6, download its installer from the GitHub releases page and run it over this version.

> A second preview setting, off by default, starts Claude Code and Codex sessions inside the session helper. Terminal text with GPU rendering is in JetBrains Mono again. Usage bars redraw less often, and so do terminals you are not looking at. Quitting during an Insights report no longer leaves Claude Code running, and on Windows the installer keeps one look and the uninstaller removes the session helper's folder.

### Added
- New in Settings, General, under Terminal: Claude Code and Codex sessions through the session helper, a preview, off by default. With it on, a Claude Code or Codex session on this computer starts inside the session helper, launched exactly as before, so its status line, hooks, tools and resume list work as they did. After a crash, opening the app again ends such a session and its tab resumes the conversation. The Machines page lists these sessions as Claude Code and Codex under their tab names, with End (End asks first). SSH sessions are not affected.

### Changed
- Usage bars no longer redraw on every status update from every session, and the app listens once for all sessions' status, effort, Watchdog and account updates instead of once per session.
- Sessions you are not looking at now update their terminal once a second instead of on every piece of output. Switching to a tab still shows its latest output at once.
- The Windows installer and uninstaller now keep one light look on every page, with the brand in the header and the side art. Before, some pages were dark and others light.

### Fixed
- On Windows, a program running in a terminal the session helper holds now gets the Ctrl+C its terminal sends. Before, it ignored it, so Ctrl+C could not stop a command such as ping -t in a held Terminal only tab.
- A terminal the session helper holds no longer keeps any of the app's open files or network ports. Once the app has ended they are free, so the app can start again with the same ones while the terminal runs on.
- With GPU rendering on, terminal text is drawn in JetBrains Mono again. Since 2.1.3-beta.1 it could show in a small sans font, spaced out in its cells, because the browser inside the app ignored the font the GPU renderer asked for. A new terminal also waits briefly for its font before it first draws.
- At UI scale 1.3 with the sidebar at its narrowest, the Saved and Running tabs now fit. Their icons drop out when space is short, a label too long to fit is shortened and shows in full when you point at it, and the Running count always shows.
- The HTTP Hooks Gateway card in Settings, Hooks no longer shows a Desktop notifications (coming soon) box that did nothing.
- Quitting the app while an Insights report runs no longer leaves Claude Code running. The report is ended, and the next start marks it as interrupted, as before.
- On Windows, the session helper's self-test no longer leaves a console host (conhost.exe) running after it ends, even when it is ended by force.
- Uninstalling on Windows now ends the terminals and sessions the session helper still holds for you, and removes its copies and records from your local app data folder. An update keeps them, and anything in that folder the app did not make is left in place.

## [2.1.3-beta.6] - 2026-11-16

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- Plain terminals through the session helper (Settings, General) is a preview and is off by default. When you switch it on, each Terminal only tab on this computer, and the partner terminal of a session on this computer, that you open after that runs inside the session helper, a small program that comes with the app. SSH tabs and their partner terminals, a terminal run as administrator, and the tabs the app opens for a sign-in or to install or update a program start as before. On Windows such a terminal keeps running if the app crashes, and comes back in its tab, with what it printed meanwhile, when you open the app again within two minutes and resume your sessions. Where the Machines page says Windows keeps the helper inside the app's own job, such a terminal ends with the app instead. On macOS and Linux a plain terminal works through it, but surviving a crash is not promised there yet. Quitting the app normally ends these terminals. To switch it off, untick it in Settings, General: terminals already open carry on until their tabs close, and the Machines page lists them, with End.
- To go back to 2.1.3-beta.5, download its installer from the GitHub releases page and run it over this version.

> A new Machines page shows This computer and its session helper, which now comes with the app. A preview setting, off by default, lets local Terminal only tabs and partner terminals keep running through an app crash on Windows, and a Codex conversation in a linked folder now resumes and lists by the folder the link leads to.

### Added
- A new Machines page, on the left rail beside Tokenomics, shows This computer: what the session helper is doing (Off, Not installed, Starting, Ready or Failed, with the reason), its version, its last self-test with Run self-test, and the terminals it holds, each with Re-attach and End (End asks first). The page reads when you open it, when you come back to its tab and when you press Refresh.
- New in Settings, General: Plain terminals through the session helper, a preview, off by default. With it on, a Terminal only tab or a partner terminal starts inside the session helper and works as before. After a crash on Windows, opening the app within two minutes and resuming your sessions brings each one back in its tab with its scrollback, and nothing is typed into it again; one that no tab shows is listed on the Machines page, where Re-attach opens it in a Terminal only tab. Quitting normally ends them. Claude Code, Codex and SSH sessions (an SSH session's partner terminal included), a terminal run as administrator, and the tabs the app opens for a sign-in or to install or update a program start as before.

### Changed
- The installers for Windows, macOS and Linux now include the session helper, signed with the app on Windows and macOS. The app runs it from its own copy in your user folder and checks that copy against the installed one before each use. While the setting is off, no new terminal starts through it.
- The Services panel has a sixth card, Session helper, which shows how many terminals the helper holds. It reads stopped while the setting is off and nothing is held. With the setting on, it reads crashed, with the reason, while the helper is not installed or has failed, so the Services pill reads Down. It has no Restart, because each terminal the helper holds runs as a program of its own and a restart would end them.

### Fixed
- A Codex conversation started in a folder reached through a link (a symbolic link, or a junction on Windows) is now matched by the folder the link leads to, whichever of the two Codex recorded. Reopening or restarting the session resumes it in that folder, not the config's own, and Restart and pick a conversation lists it; before, the list left it out.
- The expanded left rail fits its sidebar: with two or more accounts (the Account usage button showing), its buttons ran past the sidebar's edge at the narrowest width. Each button and its icon now shrink to fit.

## [2.1.3-beta.5] - 2026-11-16

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- On a Mac where the app knows your normal sign-in (it is recorded as your primary account), a Claude session, cloud agent or Insights run on any other Claude account is now refused with: On a Mac, only your normal Claude sign-in can be used, so this account cannot start it. Choose your primary account and try again. Claude Code on a Mac keeps its sign-in in the login Keychain, which every account shares, so such a session was really running as your normal sign-in under the other account's name. In Settings, Accounts, that account now reads as not checked on this Mac, not as signed out. Choose your primary account for the session. If no primary account is recorded, sessions start as they did before.
- A Claude session on an account you made inactive (Make inactive in Settings, Accounts) no longer starts, wherever it comes from: a restored tab, a saved session, a cloud agent, an Insights run or a Sentinel analysis. You will see a sentence that names the account. In a tab, use Switch Account in its right-click menu to move it to another account, or use Make active on the account in Settings, Accounts. The launch picker no longer lists an inactive account, not even a session's own.
- To go back to 2.1.3-beta.4, download its installer from the GitHub releases page and run it over this version.

> An inactive account, or on a Mac one that is not your normal sign-in, now says so instead of starting a session on the wrong login. Snap asks for Screen Recording first on a Mac, launches stop holding the app while it looks for Claude Code, node and gsudo, and Tokenomics sheds dead rows and no longer shows a phantom no-price model.

### Changed
- Starting Claude Code, an elevated terminal (gsudo) or a Codex resume list no longer makes the app wait while it looks for claude, node or gsudo in the folders PATH names, and on macOS and Linux the login shell is asked in the background. A slow or dead network folder in PATH no longer freezes the window, and start-up is smoother. A launch asked for in the moment the look is still running says it was still looking and to try again, never that the program is not installed.
- The Session logging card on the Services panel now shows its process id, as the Tokenomics card does, instead of a dash.
- The model data branch the app reads model names and prices from now exists, so the model data not read (HTTP 404) line no longer appears in the log (earlier 2.1.3 betas stop showing it too), and a new model can arrive without an app update.

### Fixed
- On a Mac, Snap now checks the Screen Recording permission before it captures a region or lists windows; the first time, macOS asks for it itself. Without it, Snap says what is missing and offers Open System Settings, which opens Privacy and Security, Screen Recording, and captures nothing (an empty window list says where to switch it on); switch the app on there, quit and reopen it, and press Snap again. A capture that fails as it starts no longer ends in an error or leaves Snap stuck. This guards the failure; the cause on each Mac is still being traced.
- A Claude account that is inactive, or on a Mac one that is not your normal sign-in, is refused with a sentence that says why and what to do, wherever the launch comes from, instead of starting on a login you did not choose. See the warnings above. A tab now shows any launch refusal as its sentence alone, without the [profiles] log prefix in front of it.
- Tokenomics no longer names a model with no tokens in its no-price notice or legend, which is how <synthetic> showed as System, no price. A model with tokens and no price is named as before.
- Tokenomics opens the Claude projects folder by its real path, so a folder that is a link is no longer indexed twice under two paths. After a complete scan it drops the records of transcripts that were deleted, never any recorded usage, so totals do not move. It also skips subagent folders that have not changed since the scan that last read them. Where your projects folder is a link, the first scan after updating reads every transcript again once.
- A Codex session started in a symlinked folder now gets its status line and usage; before, the tab stayed empty when Codex recorded the real folder, because the app compared it with the folder name as written.
- A git config kept only in ~/.config/git/config is now seen in a session the app starts, as in a normal terminal. Where you keep both that file and ~/.gitconfig, git now reads both, as it does in a normal terminal.
- An elevated terminal on macOS or Linux keeps the app's protective Claude Code settings, such as the mouse setting, which sudo used to drop, so a claude you run by hand inside it behaves as in any other tab. No secret value is passed on the command line.

## [2.1.3-beta.4] - 2026-11-15

### Warnings
- This beta series begins moving the app's background services, and over the next betas your sessions, onto one helper per machine. If you want a quiet build, stay on the stable release.
- Quitting the app now closes Terminal only tabs, partner terminals and SSH tabs where the app did not start a CLI, without typing Escape, Ctrl-C or /exit into them. Whatever runs there is left as closing a terminal leaves it, so a tmux session you attached to keeps running.
- A Terminal only SSH config with an "After connecting, run" command now types that command by itself at the first shell prompt after you sign in. Check those commands before you connect, and clear any you do not want run without a click.
- To go back to 2.1.3-beta.3, download its installer from the GitHub releases page and run it over this version.

> Tokenomics becomes a service you can switch off, the Services panel shows an honest row for every service, Terminal only SSH tabs open straight into the terminal, and quitting no longer types into terminals the app did not start a CLI in. Release notes can now open with warnings.

### Added
- Tokenomics is now a service you can switch off, in Settings, General, Tokenomics (on by default). Off, nothing is read and its worker does not run; what was recorded is kept, and switching it on again catches up from where it stopped. The Tokenomics page gains Rescan, which reads every transcript again without removing anything, and you can leave accounts out of the figures (that hides their usage; it saves no disk work).
- The Tokenomics page shows token counts beside the costs, and its chart switches between Cost and Tokens, so usage with no price shows too. On the Services panel, the Tokenomics card shows its process id, its CPU use and how many transcripts each scan checks.

### Changed
- The Services panel shows an honest row for every service. The MCP server shows its real state and port, Tokenomics has a row with its own Restart, the Watchdog reads in-process, and each card shows only the counters that service keeps. Uptime is the age of the current process and starts over after a restart. The title-bar pill says Starting or Restarting instead of Degraded while a service comes up, and a service you switched off no longer turns it grey.
- Release notes can open with warnings: a risk, or a step you must take. They are shown first in What's New, in the Feature Guide release history, in CHANGELOG.md and on the GitHub release page. After an update, the summary also shows the warnings of every release you skipped on the way.
- The Codex CLI check at start-up, and before each sign-in, launch, usage read and model list, no longer holds the app while it looks for Codex.

### Fixed
- A Terminal only SSH tab with an "After connecting, run" command no longer stops at "Run post-connect command?" or asks "launch anyway?". It types the command at the first shell prompt after sign-in, never onto a line you are typing or a sign-in prompt, and becomes a plain terminal once the command is done. Where the app cannot read the prompt, the one-click offer stays.
- Quitting the app no longer types Escape, Ctrl-C and /exit into terminals it did not start a CLI in (Terminal only tabs, partner terminals, SSH tabs you drive by hand). Those are closed, so a tmux session you attached to keeps running. Sessions the app wraps in its own tmux session are detached as before.
- On macOS and Linux, a settings file (platform-config.json) that cannot be read is no longer replaced by one that holds only the latest change. It is left as it is, and first-run setup says to repair or remove it.
- On Windows, a PATH folder on a network share that does not answer now holds one file check at a time for everything the app looks for (git, the GitHub CLI, npm, Node.js, Claude Code), not one for each.
- A new model that arrives without an app update is shown and priced as itself under its dated name, and when its version is written with a dot. A proposed model entry whose name is an existing model's dated or dotted name is refused.

## [2.1.3-beta.3] - 2026-11-15

> A steadier release. Your saved GitHub accounts are no longer wiped when their settings file cannot be read, long pastes keep emoji whole, the usage index reads far less from disk, a launch refused after a wait now says why, and model names with dates or dots resolve to the right model.

### Changed
- The usage index (Tokenomics) now reads only the Claude Code transcripts that changed, instead of walking every transcript every few seconds. That means lower CPU and disk use, mostly on Windows. New writes usually show within 5 seconds, also after a restart, and the full walk every 5 minutes still finds a change the app was not told about.
- KaTeX, which draws the maths in diagrams, is updated to the patched 0.18 line, and the docs now name the current versions of the stack.

### Fixed
- Your saved GitHub accounts and settings are no longer wiped when github-config.json cannot be read, for example because another program has it locked, it is damaged, or a newer version of the app wrote it. The change is now refused and the app says what to do: close other programs that may be using the file, or move it out of the CONFIG folder and sign in again. The file is now saved so only you can read it. In first-run setup, the GitHub step's Next waits for its save and offers Skip for now when the save was refused.
- Long pastes keep emoji whole. Before, an emoji could be split where a long paste was cut into pieces.
- On Windows, one locked or unreadable claude.exe (permission denied, or in use) next to a claude.cmd no longer hides its whole PATH folder, so Claude Code still starts. A folder that is really unreachable is still skipped once.
- A transcript or Codex session file that is deleted and created again is now counted in full.
- A Claude Code launch on an account that waits for a sign-in refresh or for the check of the project settings now asks again when the wait ends whether its assistant is still switched on. If it is off by then, or the app cannot read whether it is on, nothing starts and the tab says why.
- A Restart or Switch Account whose launch is refused after it waited now writes the reason into the tab before its session ends. Before, the session could end without saying why.
- Model names written with a dot, such as claude-opus-4.7 or claude-opus-5.5, and the dated name of Fable 5 (claude-fable-5-20260101) now resolve to the right model, label and price. Behind a gateway prefix, such as anthropic/claude-opus-4.7, the model and label are now right as well.
- The model file the app fetches can no longer take over the name of a model that came with the app, however the name is spelled.

## [2.1.3-beta.2] - 2026-11-15

> A small steadier release. On Windows, a network share in PATH that does not answer no longer freezes the app when a session starts, the Services panel's hooks counters keep moving after you turn hooks off and on, and an older Claude model used through Amazon Bedrock or Google Vertex is named and priced as itself.

### Fixed
- On Windows, a folder in PATH on a network share that does not answer no longer freezes the app when a session starts. The app now looks for Claude Code in the background and waits up to 20 seconds. If a folder has still not answered by then, the session says so instead of starting a copy of Claude Code from a later folder.
- After you turn hooks off and then on again in Settings, the hooks counters on the Services panel move again. Before, they could stay still until the app restarted.
- When the hooks service restarts, a late message from the one it replaced can no longer stop the new one or briefly show its old state on the Services panel.
- An older Claude Opus, Sonnet or Haiku model used through Amazon Bedrock or Google Vertex is now named and priced as itself in Usage and Tokenomics. Before, it could be counted as the newest model of its family.

## [2.1.3-beta.1] - 2026-11-15

> A steadier release. Windows finds Claude Code at start-up without you pressing Check again, a failed read no longer wipes your accounts, turning hooks off now keeps them off, and Sentinel says plainly when its analysis account is signed out. The app also learns about new models without waiting for an update, and Fable 5.2 is in the model picker.

### Added
- The model list can now be updated without a new version of the app. At start-up, in the background, the app reads a model list that the project publishes on GitHub. It checks the file strictly, keeps the last good copy if it cannot reach GitHub, and falls back to the list that came with the app. The file can add new models and correct names and prices. It never removes a model and never changes which model a name you already use points to.
- Fable 5.2 is added to the model picker.

### Changed
- On Windows, the app no longer repeats permission checks on folders it has already confirmed are private to you. On a busy computer those checks could pause the window for a second or more.

### Fixed
- Your accounts are no longer lost when the app cannot read its list of accounts. Before, one failed read could be saved back as an empty list, dropping every other account. Now nothing is written when the list cannot be read.
- On Windows, sessions restored at start-up find Claude Code on their own. Since 2.1.1-beta.2 they could say Claude Code was not found until you pressed Check again. The app now looks for it once at start, refreshes its folders if needed and looks again, and a session waits for that for up to 15 seconds.
- Sentinel now says a signed-out analysis account is signed out. Before, it could call this a usage limit. The message names the account it ran on and why (chosen in Settings, the primary account, or picked automatically), appears once for a run, and gives the whole fix: sign that account in again from its card on the Usage page, or pick another account in Settings, Sentinel, then press Re-run.
- Turning hooks off in Settings now keeps them off. Before, a crash restart or a restart from the Services panel could start the hooks service again. The Services panel now shows it as disabled, and turning hooks on starts it again.
- Background services recover on their own. A few crashes over several days used to use up a service's restarts for the rest of the run. A service that then runs for 5 minutes without stopping now gets its restarts back, and the usage index no longer holds a growing backlog of messages while it is down.

## [2.1.2] - 2026-10-17

> A fix for Macs. When the app is opened from the Dock or Finder, it now finds Claude Code for the setup version check, Insights and Sentinel, which failed before.

### Fixed
- On a Mac, opening the app from the Dock or Finder now finds Claude Code for the setup version check, Insights and Sentinel. They failed before when Claude Code was installed in a folder that only your login shell adds to PATH, such as the folders Homebrew and the Claude Code installer use, and setup could say Claude Code was installed and, on the same page, that its version could not be read. These runs now use the Claude Code that setup found. Windows is unchanged.

## [2.1.1] - 2026-10-13

> Everything new since 2.1.0. Codex is now a full assistant beside Claude Code, with Codex accounts of its own that you add in the app, and its sessions, reviews, usage and tools work as Claude's do. GPT-6-Sol and GPT-6-Luna join the Codex model picker. After an update, What's New shows what is new since the version you came from. First-run setup, the Windows installer and SSH sessions get many fixes, and new sessions start on a computer without Node.js. On a Mac, 2.1.1 needs macOS 13 or later; on macOS 12, stay on 2.1.0. The project now lives at github.com/nubbymong/ai-code-conductor. The lines that start with Known issue or Notice say what to do; Known issues and workarounds in the Feature Guide has the full list, and the notes for 2.1.1-beta.1, beta.2 and beta.3 list each change in full.

### Added
- Codex is a full assistant beside Claude Code, and no longer marked Beta. Settings, Accounts is one page for both: a Providers card turns Claude Code and Codex on or off, says whether each is installed and which version, and lists the install or update commands, each with Run it for me and Copy. The app can run with Codex alone. Codex sessions and reviews run on this computer only, not over SSH.
- Codex accounts of their own. Add more than one, with ChatGPT or an API key (the key goes to Codex, and this app never stores it). Each signs in inside its own folder in the app's resources folder, so sessions never mix identities, and a saved config picks the Codex account it runs under. A Codex account is always added in the app, as a Claude account is; if you used Codex in 2.1.0, see the known issue below.
- A Codex session works as a Claude session does. It reopens in the same conversation after the app restarts, can restart into an earlier conversation, moves to another Codex account with Switch Account and keeps the conversation, shows in Logs, and has the attention dot, the Session Watchdog, Plan mode and Compact.
- Code review now works both ways: a Codex session can ask for a Claude review, as a Claude session already could for a Codex review, each on your reviewer account. A Codex review receives the change itself and runs no commands, so it works on Windows too.
- Usage and spend for Codex. The Usage page, the usage strip at the foot of the window and Tokenomics cover both assistants, each account shown on its own and never merged. A Codex account signed in with ChatGPT shows its 5-hour and weekly allowance, or its credits; an API-key account is billed per token.
- The Agent Canvas, Vision and the in-app browser, Ask Conductor, Sentinel, Insights, Cloud Agents and the Memory page work for Codex too, and a Codex account can sign in to chatgpt.com inside the app, kept apart from every other account.
- Claude Opus 5.5, Claude Sonnet 5.5 and Claude Haiku 5.5 are in the model picker, and the opus, sonnet and haiku choices now mean them.
- Setup can install Claude Code and Codex for you. Every install or update command has Run it for me, which runs it in a visible terminal once you confirm it, and Copy. Setup checks again when the command ends and finds the new install without restarting the app.

### Changed
- GPT-6-Sol and GPT-6-Luna are in the Codex model picker; Codex lists them from version 0.156.1, the newest Codex this release is tested with. The Codex models and efforts match the ones Codex offers in its own picker.
- After an update, What's New shows what is new since the version you came from, under a heading that names it, with a short summary and pages on the main changes; the full notes stay in the Feature Guide, What's New. A fresh install asks which assistants you use: Claude Code, Codex, or both.
- Windows: the installer and uninstaller look like the app, with a new Welcome page and the splash's dark theme and artwork.
- The app runs on Electron 44. On a Mac it needs macOS 13 (Ventura) or later; on macOS 12, stay on 2.1.0. Its Mac download now has a name ending in macos13.dmg, which the updater in 2.1.0 does not look for (see the known issue below), and from 2.1.1 on the updater never offers a Mac a version that needs a newer macOS than it runs.
- The project now lives at github.com/nubbymong/ai-code-conductor, and old links to it redirect there. The app finds updates there on its own; if Check for Updates says Up to date, see the known issue below.
- Known issue: if Check for Updates says Up to date when a newer release is out, restart the app once while online, then check again. The app looks for the project's new home when it starts, so after a start while offline, or in an app already running when the project moved on October 12, 2026, its checks read the old name until it restarts.
- Known issue: Check for Updates also says Up to date when it cannot reach GitHub (no network, a proxy or firewall in the way, or GitHub's hourly limit on checks reached). Restart the app and check again later, or see the newest release on the Releases page on GitHub.
- Known issue: a Mac on 2.1.0 is not offered 2.1.1 in the app, and Check for Updates there says Up to date. 2.1.1 needs macOS 13 (Ventura) or later. On macOS 12, stay on 2.1.0. On macOS 13 or later, download 2.1.1's .dmg from the Releases page on GitHub once by hand; from then on the updater offers new versions as before.
- Known issue: on an SSH host whose shell is zsh, such as a Mac (zsh is its default), and possibly on another host whose shell is zsh, at least when the app runs on Windows, the SSH session's partner terminal opens in your home folder instead of the config's remote folder. Type cd and the folder in the partner (see Known issues in the Feature Guide).
- Known issue: if you used Codex in 2.1.0, add your Codex account once. Nothing carries over from the earlier Codex setting: choose Yes, set up Codex on the one-time Do you use Codex? page and sign in, or later turn Codex on and choose Add Codex account in Settings, Accounts. The Codex CLI's own sign-in is left as it is, and earlier Codex conversations stay with the Codex CLI: codex resume in a terminal in the project folder picks them up.
- Known issue: GPT-5.5 retires from Codex with ChatGPT sign-in on October 14, 2026, OpenAI says. From then on, a Codex config set to GPT-5.5 on an account signed in with ChatGPT needs another model: edit the config and pick one your account offers, such as GPT-6-Sol where OpenAI makes it available, or Default: follows Codex.
- Known issue: with a Codex newer than 0.156.1, the newest this release is tested with, the Providers card in Settings, Accounts, the Set up Codex page and Sentinel (when it is on) show a notice. Codex still runs. A newer Codex can also offer a model the picker does not list yet, such as GPT-6.1-Sol, and Sentinel then says it is not in the model picker: choose Default: follows Codex in the config to use the model Codex picks. If anything misbehaves, install Codex 0.156.1 (with npm, npm install -g @openai/codex@0.156.1; in PowerShell on Windows, npm.cmd install -g @openai/codex@0.156.1) and restart the app.
- Known issue: after an in-app update on Windows (from 2.1.0, or from 2.1.1-beta.1 to beta.3), if Vision on the Conductor MCP page shows Stopped and Start browser says its debug port 9222 is in use, the browser the earlier version started for Vision is still running, and the app could not check which programs are running, so it did not end it. Sign out of Windows and back in, or restart the computer; Vision then starts as usual.
- Known issue: on Windows, the app does not find its data or resources folder when the full path of that folder holds a character other than a plain English letter, a digit or ordinary punctuation, such as an accented letter, and your saved configs, accounts and sessions can then look missing. Everything in the folder you chose is still there. The Feature Guide, Known issues has the workaround: move what is in the folder to a new folder on this computer's own disk (not a USB drive, a FAT or exFAT drive or a network share) whose full path holds only plain English letters, digits, spaces, dots, hyphens and underscores, then run the installer again and choose the folders in their new place.
- Notice: a Claude Code version that a saved config was set to use in an older release is no longer used. Its sessions and cloud agents start the Claude Code installed on this computer, and the setting stays in the config. To run a particular version, install it yourself, make it the only Claude Code on your PATH, and turn off Claude Code's automatic updates (see Known issues in the Feature Guide).

### Fixed
- First-run setup is sturdier: a folder that was not saved keeps the folder step open and says which one, and closing the app during Claude Code setup stops the setup terminal. On Windows and Linux, the setup screens, the onboarding pages and the one-time pages after an upgrade have the window's own minimize, maximize and close buttons.
- SSH: a session's partner terminal now opens on the host, and its command buttons run there; remote SSH sessions raise the attention indicator when Claude waits on you (Linux and macOS hosts; an SSH Persistent session started before the update gets it once you End it and start it again); SSH sessions with tmux start on a host whose login shell is zsh; and the mouse wheel scrolls an SSH Persistent session's history.
- New sessions start on a computer without Node.js: Claude Code or Codex starts directly, without the resume list a new session otherwise opens. Install Node.js 22 or later to get the list back.
- Many smaller fixes across accounts, sessions and Windows. Among them: a Claude Code session now starts when Claude Code was installed with npm into a folder whose path has a space or brackets in it; failure text and the app's log hide credentials written inside URLs; and at each start the app makes the folder its session scripts run from private to your account.
- Security: on Windows, starting a session in a folder could run a program planted in that folder. Codex and Claude Code installed with npm, the Codex resume list, Codex reviews and cloud agents started their launchers through cmd.exe, which looks for a program in the current folder before it looks on PATH, so opening a session in a cloned or downloaded repository was enough. Launchers now start by their full path with that search turned off, and the app finds the programs itself. Fixed in 2.1.1-beta.2; 2.1.1-beta.1 and earlier are affected, 2.1.0 included. Advisory GHSA-q5xq-wjvw-4m2p, severity high: it requires starting a session in a folder that holds the planted program.
- Security: on Windows, a Codex review request reached Codex through cmd.exe, which expands environment variable references even inside quotes, so a session that had been prompt-injected could copy values from the app environment, which can include secrets, into the prompt sent to the reviewing account. On every platform the review also inherited an OpenAI API key set in that environment, and a review that timed out could leave Codex running. Reviews now start Codex with a fixed command line that carries none of the request, pass the request on standard input, run in the reviewing account environment without those keys, and stop every process they started on a timeout. Fixed in 2.1.1-beta.2; 1.5.0-beta through 2.1.1-beta.1 are affected. It requires a session that has been prompt-injected.
- Security: Claude Code hook settings were collected from every folder above a session folder, so another user account on the same computer that could write a folder above your project could add a hook, a command that then ran in your sessions. Hooks now come only from your own Claude Code settings and from the project itself, never from a folder at or above your home folder. Fixed in 2.1.1-beta.3; 2.1.0-beta.2 through 2.1.1-beta.2 are affected, 2.1.0 included. It requires another user account on the same computer.
- Security: a canvas verdict that waited for Claude Code to finish its turn was then typed into the session without checking that Claude Code was showing its empty prompt, so if Claude Code was asking a permission question at that moment, the typed line could answer it. Canvas verdicts now wait for the ready, empty prompt, and the Compact, model and effort controls act only at it. Fixed in 2.1.1-beta.3; 2.1.0-beta.11 through 2.1.1-beta.2 are affected, 2.1.0 included.
- Security hardening: on Windows, a session folder whose name holds square brackets could start Claude Code, or the resume list, in a different folder from the one chosen, because the launch line read the brackets as a pattern. The folder name is now used exactly as written, and one more Claude Code npm launch case was hardened. Fixed in 2.1.1-beta.3.
- Security: when the app set up an SSH session, a remote Claude Code settings.json it could not read as plain JSON, for example one saved with a byte order mark or as UTF-16 by Windows PowerShell, or with a syntax slip, was replaced with an empty one on the next connect, silently removing your remote Claude Code settings, including permission deny rules and sandbox settings. The file is now read the way Claude Code reads it and left as it is when it cannot be read; otherwise the app removes only the status line and MCP server entries it recognises by name (a status line command naming conductor-ssh-statusline, and MCP servers named conductor or conductor-vision), and only then rewrites the file. Fixed in 2.1.1-beta.3; 1.3.0 through 2.1.1-beta.2 are affected. If you rely on deny rules or sandbox settings on an SSH host, check that file there.

## [2.1.1-beta.3] - 2026-10-13

> Fixes from testing 2.1.1-beta.2. Codex accounts are now always added in the app, and anyone who chose the Codex sign-in already on this computer in 2.1.1-beta.2 gets one page, once, to replace it. What's New shows what is new since the release you came from, and every prerelease of 2.1.1 shows the whole 2.1.1 story. An SSH session's partner terminal now opens on the host, remote SSH sessions raise the attention indicator, new sessions start on a computer without Node.js, and the Windows installer looks like the app.

### Added
- The update showcase has five pages for 2.1.1, for anyone updating from 2.1.0 or earlier: Codex is now a full assistant, Codex accounts of their own, a Codex session keeps its place, code review both ways, and usage and spend for Codex. The summary above them lists what 2.1.1 brought, and the Feature Guide, What's New still has the full notes.
- Remote SSH sessions now raise the attention indicator when Claude is waiting on you (a permission prompt, an idle prompt, or an agent asking for a decision) and clear it on the same events a local session does. The signal comes back over the session's own terminal, so no extra port forward is needed. It covers SSH, SSH Persistent and SSH container sessions on Linux and macOS hosts. It follows the HTTP Hooks Gateway switch in Settings, Hooks: turning the switch off stops remote sessions raising it at once (one already raised still clears as usual), and a session that connected while the switch was off gets it from its next connection. Windows remote hosts are not covered yet.

### Changed
- If you chose Use this sign-in in 2.1.1-beta.2, that account keeps working as before, confirmed at each launch. Its row in Settings, Accounts and every launch confirmation on it now say it is being retired: add a Codex account, make it the default, then make This computer's Codex inactive and archive it. Open sessions can move with Switch account, which keeps the conversation. Archiving it is final (it has no Restore), and only forgets it in the app: the Codex CLI stays signed in.
- If you chose Use this sign-in for the Codex sign-in already on this computer in 2.1.1-beta.2, the app now shows one page, once: Replace this sign-in with a Codex account. Add a Codex account opens the usual add-account dialog; Not now leaves everything as it is. Nothing is signed out.
- When a session or saved config that used that sign-in starts again, its confirmation also lists your other Codex accounts. Pick one and choose Use this account: the session starts on it, and a saved config that used that sign-in moves to it too. A restored tab moved this way starts without its earlier conversation, and the confirmation says so: to keep the conversation, choose Launch, then use Switch account on the running session.
- Windows: the installer and uninstaller now look like the app. A new Welcome page opens the installer. The Welcome, Finish and folder pages use the splash's dark theme and artwork, and every other page gets a dark header band with the app's mark. The installer's Welcome and folder pages play a short ring-sweep animation, and the Data and Resources folder pages have proper titles. A fresh install opens with a brief fade-in of the splash; updates go straight to the wizard.
- While the HTTP Hooks Gateway switch is on, an SSH session to a Linux or macOS host now also gets the remote project's own Claude Code hooks added to its settings file, alongside your user hooks, as local sessions do. They come from the files Claude Code itself reads on the host: the .claude/settings.json and settings.local.json in the session's folder and, for a session in a subfolder of a git checkout or in a linked git worktree, the checkout's own .claude/settings.local.json (for a worktree, the main checkout's), which the app finds with git on the host. A file is added only when it and its .claude folder belong to you, are not links, and are not writable by other users; writable by your own per-user group (the one Ubuntu and the RHEL family give each account) is fine, but not by a group other accounts share, as on macOS. Claude Code still reads the project's own settings files itself.
- GPT-6-Sol and GPT-6-Luna are in the Codex model picker. Codex lists both from version 0.156.1, the newest Codex this release is tested with. OpenAI names them as the replacements for GPT-5.5, which retires from Codex with ChatGPT sign-in on October 14, 2026 (see Known issues in the Feature Guide).
- The project now lives at github.com/nubbymong/ai-code-conductor, and old links to it redirect there. The app finds updates there on its own; if no update shows, restart the app once.

### Fixed
- Codex accounts are now always added in the app. The Set up Codex page and Settings, Accounts no longer offer to use the Codex sign-in already on this computer (~/.codex): the app can never tell whose sign-in that is, so it had to be confirmed at every launch and could never run code reviews. Add a Codex account instead, as you would a Claude account.
- Archiving the Codex sign-in already on this computer now says plainly, before you confirm, that it is final: the account cannot be restored. The Codex CLI stays signed in.
- On the Codex sign-in already on this computer, Make inactive and Archive, which only take it out of the app, now come before Sign out, which is renamed Sign Codex out on this computer... because it signs the Codex CLI out everywhere on this computer. Sign in again is no longer offered there, so nothing on that row signs other apps out to sign in again.
- In Settings, Accounts on a narrow window, a row button such as This is still my account wraps inside its column instead of running past it, ChatGPT sign-in no longer breaks after the hyphen, and the reason behind Confirm each launch reaches screen reader users, not only a mouse pointer.
- What's New after an update now shows what is new since the version you came from, and its heading names that version (for example What's new since 2.1.0). An update within 2.1 no longer replays the whole 2.1 story and its nine pages. Every prerelease of a release shows that release's whole story, so 2.1.1-beta.1, beta.2, beta.3 and 2.1.1 itself all show what 2.1.1 brought, and an update with nothing new to tell shows one line about its fixes.
- The rename and roadmap page no longer opens every prerelease update for beta testers. It shows on a fresh install and to anyone updating from a build before the rename.
- The update pages no longer promise more than is true: the last one no longer says there is nothing to set up when the one-time Codex question follows it, the rename page and its summary line no longer say every account carries over or that nothing else changes (the earlier Codex setting does not carry over), and the Agent Canvas page no longer calls itself new.
- Hello Codex says where each Codex account's usage is: a ChatGPT-signed-in account shows its 5-hour and weekly allowance, or its credits, on the Usage page, and an API-key account is billed per token. Its launch page also names the one-time prompt to trust the app's hooks (Trust all and continue), which the attention dot needs.
- The Enable Multi Spawn page no longer comes back after every update. It appears once, on the update that brings Multi Spawn in, and if you already answered it on an earlier version you will not see it again. Its opening line also no longer calls Multi Spawn new in this update.
- On Windows, a data or resources folder whose path holds a percent sign (%), an exclamation mark (!) or a backtick is now saved exactly as you chose it. Before, the app left those characters out when it saved the folder, so after a restart it could look in a different folder.
- First-run setup no longer moves on as if a folder were set when it was not saved. If a folder is empty, is not a full path, or cannot be created or saved, the folder step stays open and says which folder, so you can choose another one.
- The pages that cover the whole window now have the window's own minimize, maximize and close buttons at the top right on Windows and Linux, and the bar along their top moves the window: the brief loading screen when the app starts, the first setup screens (choosing the app's folders, installing and setting up Claude Code), the onboarding pages, the release notes page, and the one-time pages shown after an upgrade (such as the Do you use Codex? question, the Multi Spawn page and the Codex introduction, including its replay). Before, these pages covered the window's own buttons, and the first setup screens had only Exit, which stays.
- Closing the app while Claude Code setup is running (Alt+F4, the taskbar, Cmd+Q, or the red button on a Mac) now stops the setup terminal. Before, only the setup screen's own buttons stopped it, and on a Mac it kept running after the window closed until you quit the app.
- First-run setup no longer stops a Claude Code install that is still finishing when Check again finds Claude Code. It says the install is finishing and carries on by itself when the install ends. On a Mac or Linux, Stop it and continue is there for a terminal left at a prompt.
- On Windows, the install screen no longer tells you to press Back at a prompt, which stopped the install. It says setup checks again by itself when the install ends, and when to press Check again.
- When the setup screen shows a PATH hint, Check again now says it checked again instead of changing nothing on screen.
- On a Mac or Linux, when Claude Code or Codex is in ~/.local/bin but your login shell's PATH does not include it, Copy now gives a command to run once that adds the folder to the shell file your login shell reads. Before, it gave a line that only changed the terminal you pasted it into.
- On Windows, when your PATH names a folder through a variable set after the app started (such as nvm-windows' NVM_SYMLINK), the app now notes, beside its not-found message, that it cannot look in that folder until you restart it.
- On Windows, Claude Code that only your PowerShell profile puts on PATH (for example fnm with an npm install of Claude Code) is found again. Setup, the status checks and every session use it, where 2.1.1-beta.2 said Claude Code was not installed and refused every session.
- New sessions now start on a computer without Node.js. A new session opens the resume list, which runs on Node.js; without Node.js, a Claude Code session now starts Claude Code directly and a Codex session starts Codex directly, instead of failing to start. On macOS and Linux a Claude Code session asks your own shell for node, so one set up by nvm or Homebrew in your shell files, a lazy nvm loader included, still opens the list; a node that is only a shell alias does not count.
- On Windows, a new session's resume list now always starts the Node.js the app found, or skips the list and says why in the app's log, and a session that uses the npm-installed Claude Code looks for Node.js only in the folders PATH names by their full path, even after your PowerShell profile has changed PATH.
- A Claude Code version pinned in an older release is no longer used; sessions and cloud agents start your installed Claude Code.
- On Windows, a session that starts an npm-installed Claude Code (claude.cmd) directly hands it every launch option exactly as written; a launch that cannot be handed over that way is refused with the reason instead of starting.
- On Windows, Claude Code now starts in a project folder whose name holds [ or ] (for example app[v2]). When Claude Code itself is installed in a folder whose path holds [ or ], a session that starts it directly stops and says why; install Claude Code in a folder without them.
- Managed sessions that open the resume picker: each other worktree of the same repository is now checked on its own, so one whose project settings would redirect the account no longer blocks every launch in that repository. The picker still lists the conversations of a worktree that would redirect the account or could not be checked, but will not open one there (it says so if you pick one), and the app log names the folder and why.
- Managed accounts: the resume picker resumes a worktree's conversation in the folder that was checked when the session started, also when the worktree is reached through a link, and does not resume one in a worktree whose folder was missing when the session started (see Known issues in the Feature Guide).
- A copy of the app started from inside a managed session checks its own sessions' folders for itself.
- The SSH card in the session dialog now reads "Another machine, ends on disconnect" instead of "Another machine, plain session", which read as if the session ran no AI. What an SSH session runs is still set by the provider row, as before (Claude Code, or a plain shell with Terminal only); what sets SSH apart from SSH Persistent is what happens when the connection drops. The guided tour and the help text now describe the two kinds the same way.
- On Windows, SSH sessions now find ssh.exe in the folders your PATH names, the same way the app finds its other programs. If ssh.exe is in none of them, the session says so and how to fix it instead of starting.
- On some Windows SSH hosts that sign you in with a key, closing or ending a session could leave the session's files on the host, because their removal ran until it timed out. The removal now finishes and the files are removed.
- The partner terminal of an SSH session now opens on the session's host, over a connection of its own, instead of a shell on this computer. It opens in the config's remote folder once it recognises the host's first shell prompt, such as bash's, as long as you have not typed anything in the partner before then (a password typed by hand counts), and in your home folder there otherwise (see Known issues in the Feature Guide, which also covers a Mac host whose shell is zsh). The strip above it says where the shell runs: on this PC for a local session, or user@host for an SSH session. On a config that runs in a container, the partner is on the host itself, not in the container.
- On an SSH session, command buttons aimed at the partner shell now run on the host, and the command bar and the command dialog say so (they used to say "this PC"). A button pressed while that partner is still connecting to the host types nothing: it opens the partner and asks you to sign in there if the host asks, then press the button again once the shell prompt shows. If you made partner buttons on an SSH config for commands on this computer, check them.
- On an SSH session, a command button for a shell there (the session's own terminal, or its partner shell) is always typed on the host. It is no longer checked against, or started as, a program on this computer.
- An SSH session's partner shell is not offered secret arguments (a secret value never leaves this computer), and Alt+V in its partner view saves the image on this computer and types nothing, as for a plain terminal over SSH.
- An SSH session's status line no longer misses an update that arrives split across two reads.
- On an SSH session, terminal output that follows an incomplete status line marker is now shown at once instead of being held back and dropped.
- While the HTTP Hooks Gateway switch is on, a session now adds to its settings file the project's Claude Code hooks from the same files Claude Code reads for it: the .claude/settings.json and settings.local.json in the folder it starts in (a folder reached through a link counts as the folder it leads to) and, on Linux and macOS, for a session in a subfolder of a git checkout or in a linked git worktree, the checkout's own .claude/settings.local.json (for a worktree, the main checkout's). No other file in a parent folder's .claude is added, as Claude Code does not read those either; put hooks meant for every session in the session folder's .claude or in ~/.claude/settings.json. Project hooks are never taken from your home folder or a folder above it. On Linux and macOS a file is added only when it and its .claude folder belong to you, are not links, and are not writable by other users; writable by your own per-user group is fine, but not by a group other accounts share, such as macOS's staff group. The app log names a project folder or file it did not add, with the reason, and Claude Code still reads the project's own settings files itself.
- While the HTTP Hooks Gateway switch is on, Claude Code hooks in a settings file saved with a UTF-8 byte-order mark, or as UTF-16LE, now run in sessions the app starts, as Claude Code itself reads such files: your user settings and the project's settings for a session on this computer, and the remote project's settings for an SSH session to a Linux or macOS host.
- An SSH session now reads your ~/.claude/settings.json on a Linux, macOS or Windows host as Claude Code does, a file saved with a UTF-8 byte-order mark or as UTF-16LE included, so the session gets all of its settings. The app changes that file only to remove entries it once put there itself (an old statusline line and its own MCP server entries) and otherwise leaves it exactly as it is. A changed file keeps its encoding and byte-order mark; on a Linux or macOS host it also keeps its permission bits and owner, and on a Windows host it takes the permissions of its folder (~/.claude). A file it cannot read as JSON, or could not change in place (for example one that is read-only, has a second name (a hard link), or on a Linux or macOS host belongs to another user), is left as it is and noted in conductor-shim.log in the host's Claude folder (~/.claude; inside the container for a container session).
- On a Linux or macOS SSH host, the session's setup now keeps your ~/.claude.json's owner and links when it marks the session folder as trusted: the file keeps its owner (a new one is created 0600, as Claude Code creates it), and a ~/.claude.json that is a link stays a link, with the file it points at updated. A ~/.claude.json it could not change in place (for example one that is read-only, has a second name (a hard link), or belongs to another user) is left as it is and noted in conductor-shim.log in the host's Claude folder (~/.claude; inside the container for a container session), and Claude Code then asks once whether you trust the folder (see Known issues in the Feature Guide).
- An SSH session's setup now keeps ~/.claude.json on a Linux or macOS host readable only by you, and sets it back to that if its permissions were widened. On every connect, permissions on that file for its group or for other users are removed and yours are kept (0644 becomes 0600), with a line in conductor-shim.log in the host's Claude folder (~/.claude; inside the container for a container session). A ~/.claude.json with a second name (a hard link), or that belongs to another user, is left as it is.
- Right-clicking a link in a terminal no longer also opens it in your browser; it only shows the menu with Copy link address. A link now opens on a plain left click only, so a middle-click, or Ctrl + click on macOS, no longer opens it either.
- When a {secret} cannot be filled in because the command holds a backslash or a backtick, the message now says what the rule is: any backslash or backtick anywhere in the command, on any line, blocks the secret. It used to suggest moving the secret to another line, which did not help.
- Compact, model and effort on the status line now type into Claude Code only at its ready prompt, as they already do for Codex. On any other screen nothing is typed, and the status line says why for a moment.
- Agent Canvas: clicking a step or section of a plan points a note at it again. The click was being dropped since plans stopped tracking the mouse.
- Agent Canvas: a verdict you file while the agent is still working is no longer typed into the session part way through a long turn. In a Claude Code session, the line that tells the agent about it is typed only once Claude Code waits at its ready, empty prompt, as Compact and the model pill are, and verdicts filed one after another arrive in the order you filed them. A verdict waiting at that prompt when a turn begins, for example when you send text you had typed there, now waits for that turn to end. If the line cannot be typed within the two minutes it then waits for the prompt, the canvas now says on that review that it was not sent, with the same notice Codex sessions show. A Claude Code verdict still waiting when its session ends or restarts gets that notice too, and so does a Codex verdict still waiting for a turn to end. In a Codex session the app holds it until the turn ends, and sends it early only if two minutes pass with no tool starting or finishing.
- A session no longer forgets which conversation it is on when the app saves at a moment it cannot read that conversation's history (for example a projects folder it briefly cannot read), before it has picked the conversation up, or after its Claude Code process has exited or crashed while the tab stays open. The next launch reopens that conversation instead of coming back to the resume picker or a fresh conversation. A session that moved on with /clear or /resume comes back on the newer conversation, or to the resume picker if the app cannot read it, never on the older one. This works with session-log indexing and the hooks gateway on, which they are by default.
- When you run /login inside a session and choose Add to save that account, the session's new account is saved straight away. A crash or forced close right afterwards no longer brings the session back on its old account.
- Resuming several sessions on different accounts is clearer. With Settings, Accounts, Resuming sessions set to Ask each time, each session's account picker now marks the account that session itself last ran on as This session's account, and names the session by its work name. It used to show a Last used line naming the account picked most recently for any session, so while several sessions resumed in turn it pointed at the previous session's account. A new session's picker now calls that line Most recent. The Resuming sessions options now say whose account each one uses.
- The claude.ai chip in a session's header no longer says "expired" while the account is still signed in to claude.ai. It now follows the account's live claude.ai sign-in, so "Open artifacts" in the session's right-click menu and "Open my artifacts" in Settings are available again whenever the account is signed in.
- Closing the chatgpt.com sign-in window before you sign in now ends that sign-in at once, so you can start another sign-in (chatgpt.com or claude.ai) straight away. Closing it right after you sign in still keeps the sign-in.
- Starting the app again while it is still closing no longer causes an error.
- In the account views, a link now opens even when you hold the mouse button down for more than a second before letting go.
- The Accounts panel's sign-in check for an account no longer runs if Claude Code was switched off while the check was getting ready.
- Adding a Codex account on Windows no longer fails with "The account folder could not be prepared." when AI Code Conductor's resources folder is in a place where Windows gives your user Modify rather than Full Control, as is common on a second drive or directly under a drive root. The same fix lets the app keep a checked folder ready for your next new Claude account there.
- When adding a Codex account on Windows fails because its folder cannot be made private to you, the app's log now says which folder and why.
- On Windows, when the app cannot make an account's sign-in folders readable by you alone, the message now asks you to make your Windows user the owner of the resources folder and of everything in it, as the Feature Guide does.
- Sentinel now closes a model notice once its cause is gone. After updating, you no longer see Opus 5.5, Sonnet 5.5 or Haiku 5.5 reported as missing from the model picker. Notices close at startup and when you press Re-run, and a notice you muted stays muted.
- The same goes for Codex model notices: one closes once the model picker offers that model, or once the installed Codex lists that model again.
- A copied Sentinel report that holds only compatibility notices is now headed Compatibility Notices, not Breaking Changes.
- A Sentinel model notice that stays open no longer says its model list was read "just now" days later. It says where the list came from, and each check that raises the notice again refreshes that text, so notices kept from 2.1.1-beta.2 lose the old wording at the next check.
- With Codex on and no Codex check completed yet, the Sentinel panel and the copied report now say "Codex not checked yet" instead of "Codex unknown", and the all-clear names only the assistants that were checked. Until any check completes, the panel gives no verdict.
- When Sentinel's analysis on Codex could only use a Codex account that must be confirmed at each launch, the panel showed a request to confirm that no one could answer. It now says what to do instead: choose another Analysis account in Settings, General, Sentinel, or add a Codex account in Settings, Accounts and choose it as the Analysis account.
- On Windows, the checks and runs that wait for the background first run of a newly installed or updated Claude Code now handle that wait properly. An account's sign-in check keeps that account marked in use until it is done, a cloud agent's account counts as in use while the agent waits for that first run, and a cancelled Sentinel analysis stops at once. When you quit the app, a check or run that is waiting on that first run, or asks for one then, no longer goes on to start. Once the app has started quitting, the Claude Code setup terminal, background Claude Code runs, cloud agents and the account sign-in check no longer start, on macOS and Linux and for npm installs of Claude Code on Windows too.
- Codex code reviews now receive the change itself and run no commands, so they work on Windows too, where a Codex review could not look at the change and asked for it instead. Uncommitted changes to tracked files and a range arrive as the git diff, as they do for a Claude review, and files you name arrive with their content. A change larger than 512 KB is refused, never cut.
- Failure text from a review, an Insights run or a Sentinel run hides credentials written inside URLs and session values.
- The app's log hides credentials written inside URLs and session values in a Claude Code cloud agent's error output and in an Insights run's terminal output, as other failure text does, also when one arrives split across two reads.
- The GitHub sidebar and the Agent Canvas answer only the app's own window.
- The app no longer leaves five copies of its helper scripts (about 114 KB) in your temp folder every time it starts. Files older builds left there are not removed by the app; your system's own temp-folder cleanup clears them.
- At start, each of the app's helper scripts in the resources folder is brought up to date on its own, so one that cannot be put in place no longer holds the others back. A changed script is put in place as a new file; on Windows, when another program, such as a sync, backup or antivirus tool, has the old copy open, the app writes the new contents into that copy instead, so it is still brought up to date. On macOS and Linux a copy whose permissions were loosened is replaced with one only you can read.
- The app's status line, the resume list and Codex's hooks now start only from the app's own copy of their scripts. If something else sits in the scripts folder in a script's place, or in place of the lib folder the Codex resume list loads its helper from, the session starts directly, without the app's status line, or without hooks, and the app log names the file or folder.
- At each start the app now makes the folder its session scripts run from private to your account. The scripts are the status line, the resume lists and the Codex hooks. If it cannot, sessions start without those extras and the app log says why (see Known issues in the Feature Guide).
- Update checks that fall back to the GitHub command-line tool (gh) now find new releases.

## [2.1.1-beta.2] - 2026-10-10

> Codex becomes a full second assistant beside Claude Code. One Accounts page covers both: turn each on or off, see whether it is installed and up to date, and keep more than one Codex account, each with its own sign-in. A saved config picks the Codex account it runs under, a Codex session can restart into an earlier conversation, and each assistant can ask the other to review its work. A new install asks which assistants you use, an update asks once whether you use Codex, and the app can run with Codex alone. The Usage page, the usage strip and Tokenomics cover both assistants, with each account's allowance and spend shown apart. A Codex session now works as a Claude session does: it keeps its conversation through a restart, moves to another Codex account with Switch Account, shows in Logs, and has the attention dot, the Session Watchdog, Plan mode and Compact. Sentinel watches Codex too. The Agent Canvas, Vision and the in-app browser, Ask Conductor, Cloud Agents and the Memory page work for Codex too, and Codex is no longer marked Beta.

### Added
- Settings, Accounts is now one page for both assistants. A Providers card at the top turns Claude Code and Codex on or off, says whether each one is installed and which version, and, when Codex is missing or too old, lists the install or update commands from OpenAI's own instructions, each with Run it for me and Copy, with Check again. When the app can tell how the Codex it found was installed, it lists the update for that way (one that OpenAI's own installer put there is updated by running that installer again); when it cannot, it lists every update. Your Claude accounts and your Codex accounts are listed below it. At least one provider always stays on, and a provider cannot be switched off while anything of it is still running.
- Claude Code and Codex can both be installed from setup. Every install or update command has Run it for me, which runs it in a visible terminal once you confirm it, and Copy. The tool's own installer comes first (Anthropic's from claude.ai, OpenAI's from chatgpt.com), and its confirmation says it downloads a script from there and runs it; npm comes second, and says so when Node.js is not found. Setup checks again when the command ends, also when it fails or you press Ctrl+C on Windows, and finds the new install without restarting the app. Anthropic's installer does not put its folder on your PATH: setup then says Claude Code is installed there, and on Windows Add it to PATH for me adds that one folder to your PATH; on a Mac or Linux it shows the line to add to your shell file. Settings, Accounts and the CLI help at the foot of the window offer the same. The setup screens where you choose the app's folders and install and set up Claude Code have Exit; the pages after them do not.
- More than one Codex account. Add one with ChatGPT or an API key; the key goes to Codex, and this app never stores it. Each Codex account signs in inside its own folder, which the app creates in its resources folder, so sessions never mix identities, and the app never reads the sign-in Codex keeps there. Each account row has a menu: Make default, Make reviewer, Sign in again, Check sign-in, Sign out, Make inactive and Archive.
- The Codex sign-in already on your computer can be used too, but only when you choose it: Use this sign-in on the Set up Codex page, or Use this computer's Codex sign-in in Settings, Accounts. The app then asks Codex whether it is signed in, and lists it only if it is. Because the app did not create it, you confirm it at each launch, and it never runs code reviews; if it is signed out, run codex login in a terminal, then Check sign-in.
- New saved config picks the Codex account a config runs under, with the default listed first; an account signed in a different way than before cannot be picked until you confirm it. A Codex session header has a Restart menu: Restart carries on with the same conversation (a new one if the session had none yet), and Restart and pick a conversation lists recent ones in the terminal to pick from, the conversations of the project's other git worktrees included, each tagged with its worktree and started in it, and led by the name you gave a session. A Codex session that was open when the app closed reopens in the same conversation, under the same account.
- Code review works both ways. A Claude session can ask for a Codex review, and a Codex session can ask for a Claude review. Each review is a separate, one-off, read-only reviewer in the project, on your reviewer account: the reviewer default, or the default account when none is set. Settings, General, Built-in Tools has a switch for each direction that names the account reviews will use and, when a review cannot run, says why. A review tool is now offered only while a review could actually run. On macOS, Claude reviews use your normal Claude sign-in.
- A fresh install asks which assistants you will use: Claude Code, Codex, or both. A computer without Claude Code can choose Use Codex only on the setup screen instead of stopping. Choosing Codex leads to a Set up Codex page that checks for the Codex CLI, lists OpenAI's installer first and then npm (and Homebrew on a Mac), each with Run it for me, which runs it in a visible terminal tab once you confirm it, and Copy, and signs you in.
- After updating, the app asks once whether you use Codex: Yes, set up Codex, or No, I don't use Codex. Codex now has accounts of its own in this app, so nothing carries over from your earlier Codex setting, and until you answer, Codex is not set up and nothing of it starts. Yes opens the Set up Codex page, where you add a Codex account or choose Use this sign-in for the Codex sign-in already on this computer; that sign-in is used only after you choose it. No keeps Codex off, and you can set it up later in Settings, Accounts.
- The Usage page covers both assistants. With Codex on, it has a Claude Code section and a Codex section. Each Codex account shows its 5-hour and weekly allowance and its plan, marked Updated when the figure comes from an open session or a fresh check, or As of, with its age, when it comes from that account's latest session. An account with no session yet says its allowance shows after the first one, and an API-key account says it is billed per token, with no plan allowance. The rail shows the page once you have two or more accounts across both assistants, and its foot links to Tokenomics for token use and cost.
- A closed Codex account signed in with ChatGPT is checked afresh when you open the Usage page, press Refresh or use a card's Retry: the app asks Codex to run its own usage check once, in that account's folder, which takes about a second. It never checks an API-key account, the sign-in Codex keeps for this computer, or an account a session or review is using, and it checks one account at a time. Closing the page stops it, and if the check fails the card shows the last reading from that account's latest session, with its time.
- The usage strip at the foot of the window shows one pill per person, grouped by provider: someone with a Claude Code account and a Codex account sees both, and percentages are never merged across providers. Settings, Status Line lists the bars to show for each provider. A limit window that has reset since the last reading says no reading since instead of showing an old figure, on the Usage page, in the strip and in a session's status line, and a Codex session's cost keeps its API eq label, with a tooltip that says API-equivalent estimate, or Estimate at API list prices for an API-key account.
- Tokenomics splits by provider and account. A Provider filter appears once you have both Claude Code and Codex usage, and an Account filter lists each account under its provider, with This computer's sign-in for the Codex folder on this computer and Not recorded for usage with no account. Each KPI shows Claude Code and Codex apart when both have usage and no filter narrows the view, and the cost chart draws a line for each when both have spend in the range; the sessions table has an Account column and each provider's mark. Codex usage is sorted by the folder it was written in; Claude usage by the account profile a local session runs under, from this version on, while SSH sessions and sessions with no account profile read Not recorded, except that a local session later resumed in the app under an account profile moves its earlier usage to that profile's account. The first start after updating sorts your earlier Codex history once, with a notice while it runs; the totals are complete throughout.
- A Codex session's card and tab now behave like a Claude session's. The attention dot lights up when Codex asks you to approve something, and a minute after a turn ends if you have not replied; the busy sweep shows while Codex works, the working pill names Codex, and the sleeping moon shows as it does for Claude. The Session Watchdog now covers Codex sessions too, under the same one switch in Settings, which stays off by default: it reads Codex's own usage-limit and server-error messages, waits out the reset, and types the retry only into Codex's empty input box. The safeguard check is Claude's only, so a Codex session's menu shows it as not available. For the attention dot, Codex asks once per Codex account to review the hooks this app gives it (Hooks need review): choose Trust all and continue. Declining leaves the session working as normal, without the dot on that account.
- The Logs page covers Codex. A local Codex session's conversation is indexed as a Claude session's is, from that session's own Codex account folder: it shows in the Logs page with its history and search, and the Logs button on a Codex tab opens it, live, with Codex's turns marked as Codex's. A Codex config has the same Index conversation logs switch. A name you give a Codex session is kept next to its conversation, so Restart and pick a conversation still shows it after the tab is closed, as the Claude list does. A Codex session's GitHub Session Context reads its own conversation. Turning Index conversation logs off, in Settings or in a config, stops indexing at once, sessions already running too, Claude and Codex alike; turning it on applies to sessions started after. What a session wrote while indexing was off is never indexed, and a conversation you resume carries on in the index where it left off, for Claude and Codex alike. Restart and pick a conversation titles a Codex conversation by its first prompt. The GitHub Session Context lists each recently edited file once, relative to the project folder, under a heading that names the session's assistant. With Codex in use, the conversation indexing notice is shown once more, as it now covers Codex's conversations too.
- A Codex config takes extra CLI arguments, in the same field a Claude Code config has, under Session startup. Each word reaches Codex as one argument. What the app sets, or what changes the account, is refused: the model, -c and the other settings flags, the permission and working-folder flags, a profile, another provider or endpoint, and a plain word such as login (or /logout) that Codex would read as one of its commands. The field says why under it and Save waits until the value is fixed (for either assistant). A Claude Code config that carries a saved value its own rule refuses now also holds Save until that value is fixed. A saved value that is refused is dropped when the session starts, and the session starts without it. Give a folder named with a plain word as the value of --add-dir: --add-dir=docs or --add-dir ./docs.
- With two or more Codex accounts, a Codex session moves to another one as a Claude session does: from the account pill at the far left of its status line, or Switch Account in its right-click menu. The session restarts on that account and carries on in the same conversation, which the app copies into that account's folder; when the conversation cannot come along whole, a note above the terminal says why and what happens instead. A Codex session's card in the sidebar shows its account too.
- A Codex session's status line shows Lines changed, counted from the edits Codex makes, and Duration, the conversation's running time carried on across restarts, as a Claude session's does. The Status Line settings apply to Codex sessions too.
- Codex models and efforts match Codex's own: the model list is the one the supported Codex versions offer in their own picker, each model offers only the effort levels it runs, and a saved effort its model cannot run is dropped. Codex prices come from the same live price list as Claude's. On a running Codex session, Compact on the status line types Codex's own /compact, and the model pill opens Codex's own model and effort picker; each types only while Codex waits at an empty prompt, and says why when it cannot.
- A Codex config can start in Plan mode, a permission choice beside Read-only, Standard, Auto and Unrestricted: the session starts read-only and the app turns on Codex's own Plan mode once Codex is ready. If it cannot, a note says so; type /plan, or /permissions to change what Codex may do. The permission pill reads plan only while Codex shows its Plan mode.
- Sentinel covers Codex. While Codex is on, it says when the installed Codex is older than the app supports or newer than it was tested with, compares the Codex model list with the one the installed Codex offers, and checks a new Codex version's release notes. Its analysis runs on the assistant you use (with both on, the one Ask Conductor runs on, Claude Code by default), on the account chosen for it in Settings, General, under Sentinel.
- Ask Conductor runs on Codex too. With Codex alone it opens on Codex, and with both assistants on, Settings, General has Ask Conductor runs on, Claude Code by default; the Ask Conductor row in the sidebar then shows which, and Sentinel's analysis follows the same choice. An open Ask tab keeps its assistant, and the choice applies the next time Ask Conductor starts. On Codex it reads the app's documentation from an AGENTS.md, answers questions about Codex itself, and can install its helper skill into the skills folder of the Codex account it runs as. Its documentation folder is rebuilt before every start, so nothing written there carries over. Codex's prompt cannot take emoji: when a question has to be typed into it, they are removed first and the sidebar row says how many, and a question that could not be typed is kept there, with Send again.
- The Agent Canvas works in Codex sessions as in Claude ones: a Codex session renders a mockup, a plan or the built site, you mark it up, and it picks up your review. A Codex account you added gets the same canvas and browser skills a Claude session gets, in its own folder; for the Codex sign-in already on this computer the app copies them into your own Codex skills folder (~/.codex/skills), marked as its own, and removes them when you turn Codex or the built-in tools off. A skill of your own with the same name, or a link of yours at that name, is never touched, and the canvas page says so, naming it; a copy of the app's that a program holds open is finished at the next pass. In a Codex session the review line is typed only once Codex's prompt is ready, and the canvas says when one could not be sent. On the Auto preset Codex refuses the canvas render and the canvas's other tools apart from the snapshot and review, because Auto cannot ask before them; use Standard or Unrestricted (see Known issues).
- Vision and the push to the in-app browser work in Codex sessions too: a Codex session can drive the vision browser, read pages as text, and send a link to its Browser pane. On the Auto preset Codex refuses these tools, because Auto cannot ask before them; use Standard or Unrestricted (see Known issues).
- Cloud Agents run on Codex too. With both assistants on, New agent asks which; a Codex agent runs on the Codex account you pick, read-only unless you tick Auto for that run, which lets it edit files in its project folder without asking (on Windows, once Codex's sandbox is set up; see Known issues).
- Insights covers Codex. Pick a Codex account in the Insights account picker, where Codex accounts are listed after Claude Code's, and New run makes that account's report. Codex has no Insights command of its own, so the app makes it: it counts the account's own Codex sessions itself, then asks Codex to write the cards, read-only and with no tools, on that account's own allowance; the ? beside the report's title says so. The report has the same cards, figures column and history as a Claude Code one, and its run is kept, so its cost shows in Tokenomics under that account. Run all makes one report over every account of both assistants; an account marked confirm at launch asks for its confirmation on a run of its own and is left out of Run all, which names it. With Claude Code off, Insights runs for Codex accounts, and a user with only Codex sessions now sees Run Insights Now instead of a message about Claude sessions.
- The Memory page lists each Codex account's own memories under the account's name, read-only (Codex keeps memories off until you turn them on with /memories), and Settings, General, Debug Logging opens each Codex account's log folder too, and shows a log_dir folder its settings name selected in the folder that holds it.
- A Codex account can sign in to chatgpt.com inside the app, as a Claude account can to claude.ai. Choose Sign in to chatgpt.com in the account's menu in Settings, Accounts, or in a Codex session's right-click menu: a sign-in window opens on that account's own browser storage, kept apart from every other account and never copied from your own browser, and closes once the sign-in and your email are confirmed. A Codex session's browser pane offers chatgpt.com on its start page, as the account the session runs under; you can sign in there too. Sign out of chatgpt.com clears it, and archiving the account clears it first; the Codex command-line tool's own Sign out leaves it alone.
- The Feature Guide has a Cloud Agents card, under Integrations, for either assistant: with Codex alone it describes Codex agents, and it says what a Codex agent's Auto tick allows (edits inside its project only, the Codex account's settings left as they are).
- Claude Opus 5.5, Claude Sonnet 5.5 and Claude Haiku 5.5 are in the model picker, and the opus, sonnet and haiku choices now mean them, as Claude Code's aliases do. A session on any of them is labelled and priced as itself, and Haiku 4.5 stays selectable as a pinned version.
- Allow Multi Spawn and Quick Start work for Codex configs as for Claude ones: a Codex config that is not Multi Spawn runs one copy at a time, and a Codex pin on Quick Start has the same copy count.
- A Codex account on paid credits shows its credits under its bars on the Usage page, in Codex credits (a count, not money): N credits, or Unlimited.
- Settings, Accounts shows Claude and Codex accounts in the same kind of row. Click an account's round chip to edit its name, colour and group, and to link it to another of your accounts, Claude or Codex, or unlink it; the name, colour and group show on every linked account, and the colour on the account's chips everywhere. A row says how many sessions are running on it, and when an account cannot be made inactive, archived or removed because sessions use it, the row names each one with Go to. Archived Codex accounts are listed under Archived, each with Restore.
- Sign in again works on a Codex account that is still signed in. The new sign-in happens in a new folder, and the account moves to it only once it is signed in, with its earlier conversations carried over, so a sign-in that fails or is cancelled leaves the account as it was. The old sign-in is kept until the app can remove it without signing out the new one: the row says so, and archiving the account removes it. The Codex sign-in already on this computer can be signed in again too, in place, after a warning that this signs out every app that uses it first.
- The title bar shows Claude's status pills only while Claude Code is on, and a Codex pill, read from OpenAI's public status page, while Codex is on.
- On Windows, a local Codex session keeps its scrollback: it runs under the console host the app ships with, so the mouse wheel scrolls back through its output as in a Claude session, and if that console host cannot start, the session starts under Windows' own instead, as do the later ones in that run; if it starts but fails at once, the session ends with nothing on screen, and starting it again uses Windows' own. Alt+V pastes an image into a Codex session: with the terminal focused, Codex attaches the image itself, and with focus elsewhere the app types a line with its path into an empty Codex prompt.
- Hello Codex: a five-page introduction to Codex in this app, shown once when you have said you use Codex and a Codex account you added is signed in. Replay it from Show the Codex introduction on the Codex card in the Feature Guide, or on the Codex row in Settings, Accounts.

### Changed
- A model with no price yet reads no price in Tokenomics instead of costing $0, and a notice names it and its tokens, so the totals never quietly include a zero. A Codex model with no separate cached-input price is priced the same way in Tokenomics as in the session status line.
- The Tokenomics database stays readable by earlier versions: if you go back to one, its dashboard keeps working, and when you update again, the usage it recorded meanwhile is added back into the split views.
- A Codex session's right-click menu no longer offers Claude's account items (Open artifacts, Authenticate claude.ai and Sign in to Claude Code), which acted on your primary Claude account, and its browser pane's start page no longer offers that account's claude.ai.
- Codex is no longer marked Beta: the label is gone from setup, Settings, Accounts and the Feature Guide.
- The Feature Guide and its tour show the cards for the assistants you use. With Codex alone, the cards for features that need Claude Code (Dynamic Workflows, Multiple Accounts) and Code review are not shown, and the rest are worded for Codex; with Claude Code alone, Code review is not shown, since it needs both.
- A tip about something only one assistant has carries that assistant's mark, Claude Code's or Codex's, beside its title on the tip card and in the sidebar's tip row. Tips are not filtered by assistant, and a tip about both, or about the app itself, has no mark.
- A provider that is off starts nowhere, whichever way a session is started: a saved config says why instead of launching, and a restored or restarted tab reads Not started, names the provider and points at Settings, Accounts. The tab and its conversation are kept, so turning the provider back on and restarting the tab carries on. A tab whose launch started nothing does not count as running, so it never stops its config from launching or being deleted. The prompt to resume your last sessions names whose conversations stay resumable, and tags a session whose provider is off or not set up: it reopens as Not started, like any restored tab of that provider. With Claude Code off, Ask Conductor runs on Codex, Cloud Agents runs Codex agents only, Insights runs for Codex accounts only, and terminal-only configs still run.
- Signing a Codex account in again asks you to confirm it is the same account as before, and offers the same kind of sign-in it had. When a check finds a Codex account now signed in a different way than before, such as an API key where it had a ChatGPT sign-in, the account reads Needs attention and waits for you to confirm it with This is still my account before any session or review runs on it.
- The old Settings Codex tab and its single Codex sign-in are gone: everything they did now lives in Settings, Accounts, and Test connection is Check sign-in on each account. The ChatGPT plan label is no longer shown, because it came from a Codex sign-in file this app no longer reads. Codex sessions and Codex reviews run on this computer only in this release, and the session dialog says why its SSH options are off for Codex.
- Keyboard focus is easier to see: switches, and every field and list in Settings, show a clear ring when you reach them with Tab. Status labels on the Conductor MCP page and the badges in setup are easier to read, in both themes.
- The app now runs on Electron 44, with Chromium 152. On a Mac it needs macOS 13 (Ventura) or later, so a Mac on macOS 12 stays on an earlier version (see Known issues in the Feature Guide). From this version on, the updater does not offer a Mac a version that needs a newer macOS than the one it runs.
- Mac: this version's download has a new file name, ending in macos13.dmg, so the updater in an earlier version does not offer it. On macOS 12, stay on 2.1.1-beta.1. On macOS 13 or later, download this version's .dmg from the Releases page on GitHub once by hand; the updater offers the versions after it as before.
- A Codex review, and an Insights report, Sentinel analysis or cloud agent that runs on Codex, keeps its Codex account in use until anything it left running has been ended.
- The app starts normally even when the Insights catalogue cannot be updated or has been edited into another shape.

### Fixed
- On Windows the app finds Codex as a terminal does: the first codex.exe or codex.cmd in the folders PATH lists, in their order, so a Codex installed with npm earlier in PATH is no longer passed over for a codex.exe later in it.
- On Windows the npm commands (Claude Code's install, Codex's install and update), whether the app runs them or shows them to copy, start with npm.cmd, so they work where PowerShell's script policy blocks npm.
- On Windows the app no longer freezes for a moment the first time it runs a newly installed or updated Claude Code or Codex, for example when it checks again after Add it to PATH for me, or opens the setup terminal straight after an install. That first run now happens in the background.
- Tokenomics prices Claude Sonnet 5 at Anthropic's published rate when the live price list does not have it: $2 per million input tokens and $10 per million output tokens, cache reads $0.20 and cache writes $2.50. It used $3 and $15.
- The model picker's Opus hint no longer names a context size, since Claude Code's opus alias does not mean the same size on every provider; Opus 1M still says 1M context.
- Sentinel says within a minute when its analysis cannot reach the assistant it runs on because the connection is refused (no network, or a proxy or firewall that turns it away), for Claude Code and Codex alike, instead of showing analyzing for about six minutes and then blaming a busy account or a large update. Claude Code's analysis rides out a busy service for up to eight retries and stops early when its tries get no answer; a Claude Code that prints no retry lines gives up on its own, within about two and a half minutes. A network that silently drops the traffic can still take a few minutes (see Known issues in the Feature Guide). A changelog download that answers with an error page is now reported as not read, never analysed as if it were the notes. After an analysis that failed, the Sentinel chip in the title bar says it did not complete instead of no issues found.
- Sentinel no longer runs an analysis at start when you go back to an older Claude Code version (Codex works the same way): it analyses only a version newer than the newest one it has checked, so two installs used in turn no longer start an analysis at every launch, and the panel names the version installed. Re-run in the Sentinel panel analyses the installed version and, once that analysis is done, makes it the newest one checked.
- When Close sessions could not delete the saved sessions because another program, such as a virus scanner or a sync tool, held the file, those sessions no longer come back. The app tries again at each later save, as it quits and at the next start, and offers none of them in the meantime.
- The activity chart on the Memory page keeps its dots round and its line one thickness at any window width, instead of stretching them across the card.
- SSH sessions with tmux now start Claude on a host whose login shell is zsh, the macOS default: zsh read the remote session name as a command and stopped the start line. For the same reason, End did not close that remote session or remove its files; now it does.
- Ending a session in a container that needs sudo, when the session started without the sudo password saved in the config (it was typed at the prompt), no longer reports success while Claude keeps running inside the container. End still ends the remote session and removes its files on the host, then says Claude may still be running in that container and shows a command, to run on the host, that stops Claude and removes its files in the container. To let End do it itself, save the sudo password in the config (Edit, then in Runtime enter the Sudo password with Save password left ticked); that applies to sessions started after you save it.
- End now also stops Claude in a container that has no bash (a minimal image), and closing several sessions at once (the ones selected with Ctrl-click, or Cmd-click on a Mac, or Close all sessions in a group or section) ends a container session the way closing its tab does. Before, both left Claude running inside the container.
- On Windows, an SSH session whose connection was refused straight away could close the whole app. The session now just ends, and the rest of the app keeps running.
- The Watchdog pill in a session's header now shows up, and changes, as soon as the watchdog starts or one of its checks is switched. It used to wait for some other change to the list of sessions, so a session could show no pill, or an out-of-date one.
- When the API stays overloaded, the Session Watchdog's overload retries now wait longer each time, from 30 seconds up to 5 minutes, and give up after two hours of waiting in all, for Claude Code and Codex sessions alike. Each retry that failed again used to count as a new problem, so the watchdog retried about every 30 seconds for as long as the outage lasted.
- On Windows, a Claude Code session launched from a saved config, restored, or restarted to pick a conversation now starts when Claude Code was installed with npm into a folder whose path has a space or brackets in it, such as one under a Windows user name with a space. It used to stop with an "is not recognized" error instead.
- The Session Watchdog no longer retries a Claude session after a short successful answer: it reads overload and safeguard errors in the current turn only, as it does for Codex.
- For a Claude session started in a folder with a very long path, or in a folder reached through a link, the app now finds its conversation for Logs and for reopening it, because it names that folder's transcripts folder as Claude Code does.
- Alt+V with focus outside the terminal types only the image's path into a plain terminal, quoted for the shell, and does not press Enter. On macOS and Linux it types it only into an sh, bash, zsh, dash or ksh shell; with any other shell there, or over SSH, it types nothing and says where the image was saved. In a session's partner view it types the path into the partner shell, never into the assistant behind it. On Windows, Alt+V also pastes an image file you copied in File Explorer; it used to find no image.
- After the app closed unexpectedly, the next start closes the vision browser the earlier run left open, so vision can start again.
- After a Restart, the Services panel no longer shows a gap for the session, and a Restart pressed in a tab's partner view no longer counts a Not started tab as running before it has started.
- A session card and tab that need your attention are readable again in both themes, the Close button of a session's Logs pane is no longer hidden under the floating GitHub button, and the Status Line settings' Live Preview wraps instead of cutting off its last value.
- The Index conversation logs card in setup, and its tip, say what the index powers: the Logs page and the Memory page's recent sessions. Tokenomics has an index of its own, which that switch does not change.
- A new Claude conversation now appears in Logs and in search from its first message. Claude Code names a new conversation's file before it writes it, and the app gave up on the file when it was not there yet, so a new conversation, and the next one after /clear, was missing from Logs and search.
- The AI usage popover now opens above its chip in the session status strip. It used to open below the chip, where the strip cut it off, so it never showed.
- The Services panel no longer lists an ended session again, with a negative byte gap, while its tab stays open, and closing that tab logs the session's end once.
- The Usage page's Updated line now ages while the page stays open. It used to read Updated just now until the page was left or refreshed.
- A canvas review with one note now says 1 note, not 1 notes, in the line it writes into the session.
- The Cost over time chart in Tokenomics reads clearly on long ranges such as All: the dates under it are spaced to fit the width of the chart instead of running together, carry the year when the range crosses one, and its text and dots are no longer stretched or squashed with the window.
- On Windows, a new Codex session no longer starts with text such as ]10;rgb:eeee/f2f2/f7f7 already in its prompt. Codex asks the terminal for its colours as it starts and waits a tenth of a second for the answer. The terminal could answer later than that while it was still drawing, which happened more often after the move to Electron 44, and Codex then took the late answer for typed text, so the next Enter would have sent it. The app now answers Codex at once, with the colours the terminal shows.
- When the app's settings cannot be read, the built-in tools stay off until they can.
- The built-in tools' credentials are issued for each run of the app and refused once their session ends; an SSH Persistent session that stays running on its host keeps its own across a restart of the app.
- A Codex review now runs without the Codex settings file or the rules files of the account it runs on.
- Failure text from a review, a Codex Insights run, a Codex cloud agent or a Sentinel analysis that runs on Codex hides credentials written inside URLs and session values.
- On Windows a Codex session's PATH keeps only absolute folders, as it already did on macOS and Linux.
- On Windows a Claude session's PATH keeps only absolute folders too, and so does the PATH of the terminals in which the app sets up Claude Code, runs its /insights command or runs an install or update command you confirmed, and of a cloud agent, a Sentinel or Insights run, a Claude review or the check of whether one can run, the sign-in check, the Claude Code version check during onboarding, the list of versions to pin and a pinned version's install.
- On Windows the app finds node, git, Claude Code and its helper tools only in the folders PATH names or in the Windows system folder, never in the current folder.
- A Claude Code or Codex session in a network folder that its claude.cmd, claude.bat or codex.cmd launcher cannot start from is refused, with the reason (see Known issues in the Feature Guide).
- Ask Conductor's conversation list stays inside its help folder, even when the resources folder is inside a git repository or the environment names another one.
- Names and paths shown from outside the app drop more invisible characters.
- Sentinel's proposed model entries follow the same name rule as the model picker.
- A Claude Code config's extra CLI arguments are now held to a rule of the same shape as a Codex config's: an option the app sets, or one that changes the conversation, where or how the session runs, its permission mode or the settings it reads (shown in Claude Code's help or not), is refused, and so is a word Claude Code would read as a command or as a server to run the session on, or that starts or ends with a comma. A saved value the rule refuses is left off when the session starts (see Known issues in the Feature Guide).
- A Claude Code session's extra CLI arguments now come after the app's own options on its start line. On Windows each word reaches a local Claude Code session as one argument, exactly as typed.
- With Claude Code on Windows installed as claude.cmd (npm's launcher) or claude.bat, the resume list hands options to Claude Code exactly as written, or starts nothing and says why (see Known issues in the Feature Guide).
- On macOS and Linux a Claude session starts under your login shell when it is sh, bash, zsh, dash or ksh, and otherwise under zsh on macOS, or elsewhere under bash (zsh, then sh, where bash is missing); with fish or PowerShell 7.3 or later as your login shell it finds Claude Code where that shell finds it when asked to run a command, so a PATH change made only in interactive shells, such as nvm.fish's default node, is not seen (see Known issues in the Feature Guide).
- On macOS and Linux, a terminal tab whose shell is outside the sh family, such as fish or PowerShell, opens in its folder, and the app types no folder line into it.
- A session's status bar shows only its own status updates.
- The app's status line is not set up from a resources or home folder path that a shell would read as more than a path; the log says why, and a status line of your own still shows (see Known issues in the Feature Guide).
- A Claude session whose account is no longer set up here starts nothing and says so; it never runs on another account in its place.
- Closing or ending an SSH session removes the files the app last wrote for it from the host it wrote them to, when the app can reach that host with a key or a saved password, over a separate connection, Windows hosts included, also after a Restart or once the connection has ended. Nothing is typed into the session's terminal, a session left running in tmux keeps its files until End, and closing a session that never started Claude Code opens no second connection.
- The GitHub session context, Insights, the canvas review notice, saved passwords and claude.ai sign-in answer only the app's own window.
- On Windows, an account's sign-in is written only into folders the app has made readable by you alone and checked: the account's own folder, its Claude Code folder and its identity copy (see Known issues in the Feature Guide).
- A web sign-in you cancel or leave unfinished never stays signed in after a restart, for every account.
- The account view opens a link in your browser, or follows a popup, only right after your own click, tap, Enter or Space in the view.
- Signing in to chatgpt.com inside the app reaches the sign-in pages of one more sign-in method.
- Insights keeps its reports only in its own folder, and keeps Claude Code's report exactly as it was written (see Known issues in the Feature Guide).
- Insights shows no report, rather than waiting, when a report cannot be read.
- The cross-account roll-up's written analysis is shown as plain text.

## [2.1.1-beta.1] - 2026-09-16

> The mouse wheel scrolls a remote session the way it scrolls a local one, instead of typing arrow keys at Claude. Otherwise a maintenance release: the runtime and its dependencies refreshed, and the largest source files split into focused modules with no change in behaviour.

### Changed
- Electron moves to 43.7.1, with the terminal backend (node-pty), zod, marked and the transcript database typings refreshed. Two development-only dependencies with published advisories (vitest, js-yaml) and the MCP server library (hono) are on their patched versions.
- Internal: the four largest source files were split into focused modules as pure moves, each verified against its origin and pinned by new regression tests. No change in behaviour.

### Fixed
- The mouse wheel scrolls the history of an SSH Persistent session, the same as a local one. It used to send arrow-key presses to Claude instead -- so a remote session could not be scrolled back at all, and every notch typed an arrow key at whatever was running, which in a full-screen program could move the cursor or change what was selected. Claude runs inside tmux on an SSH Persistent session and the terminal has no scrollback of its own there, so the wheel now drives tmux’s own scrollback instead. Selecting text with the mouse is unchanged. Scrolling up opens the scrollback view and the first key you type closes it and returns you to the live bottom, so you can scroll back to read something and just start replying.
- When no login shell is set in the environment, the check for the Claude CLI and the session launch now agree on the shell instead of assuming zsh for one and bash for the other: zsh on macOS, the platform default, and elsewhere the first of bash, zsh and /bin/sh that is installed. A Linux machine without zsh is no longer told the CLI is missing when it is installed, and one without bash can still launch a session.

## [2.1.0] - 2026-09-14

> The first stable release under the app’s new name, AI Code Conductor -- and if you are coming from 2.0.0, everything below arrives at once. Remote work stops being second-class: an SSH session survives a dropped connection, reports its account and full usage exactly like a local one, and can run inside a Docker or Podman container. The Agent Canvas arrives as a full visual review surface, with plans, mockups and a Testing mode that saves evidence. claude.ai runs inside the app, signed in per account. The terminal’s glyph corruption is root-caused and fixed, with GPU rendering on by default. A Session Watchdog can wait out a rate limit and type the retry itself. And there is a Linux build.

### Added
- The app is now AI Code Conductor, with a new name, icon, start-up animation and session setup dialog. Your existing installation upgrades in place and keeps every config, account and saved session -- nothing needs re-creating. The first launch after upgrading explains what changed and previews what 2.2 is aiming at: support for more coding agents beside Claude Code and Codex.
- A remote session is now a full session. SSH sessions run inside tmux on the remote, so closing the lid, losing wifi or switching networks no longer kills the work -- reconnecting picks it back up where it was. Local and remote sessions report their status over the same channel, so an SSH session shows its account and its full usage, per-model bars included, exactly like one on your own machine. That includes Windows remotes, which never reported at all before. A remote you left running waits in a Remote Resumable section at the foot of the Running tab, one click from the same Claude and the same conversation.
- The session config dialog answers "where does this run?" properly. Connection is a choice of three -- Local, SSH, SSH Persistent -- and a new Runtime section runs the session inside a Docker or Podman container without you maintaining a shell one-liner. Entering a container is confirmed from inside the container before anything is launched there, and checked again before Claude itself starts, so a container that stopped in between gets nothing typed onto the host.
- The Agent Canvas is a place your agent shows you work and you mark it up. It handles plans, mockups and the built site, anchored notes go on the thing you are pointing at, and a review is a decision that settles: approving a version owes the agent nothing, and an approved artefact signs itself off. A Testing mode lets you click through the build your agent is serving and save evidence notes that lock the screen, the page state and how you got there together into a pass-or-fail pack. Unfinished canvas work outlives the session that made it -- any session on the project can pick it up -- and a Canvas Explained page draws the whole model.
- claude.ai comes into the app. Each account holds its own web session in a dedicated per-account browser, kept fully separate, and the whole sign-in can be routed into the in-app pane instead of a separate window -- which is also what gets past Cloudflare’s "verify you are human" loop. The browser pane has a pinned "claude.ai -- your artifacts" entry that opens signed in as the session’s own account.
- A Session Watchdog waits out a rate limit and types the retry itself. Its three auto-retry checks -- rate-limit resume, API overload and safeguard -- are separate switches in Settings, and each session can turn them on or off for itself from its right-click menu, taking effect immediately. A Watchdog pill in the session header says what is live for that session. It is careful never to type over you, and the sleeping-session indicator only ever reports and never types.
- Session cards show life at a glance. A session actively producing output gets a green "working" pill and a sweep across its context bar; one that has gone quiet gets a moon with how long it has been asleep. Clicking a sleeping session does not wake its moon -- only real output does.
- The left panel has two modes, Saved configs and Running sessions, with a Quick Start. The command bar under each session is one row: the fixed tools, then your Global buttons, then this config’s Session buttons, and the bar knows what kind of session it is in -- a Codex session says Codex, an SSH session says which computer each button runs on. A config can be marked Allow Multi Spawn, so the ones you genuinely want several copies of get a copy-count control and a Select mode that launches a batch, and everything else is protected from a stray second launch.
- Every page -- Tokenomics, Usage, Settings and the new Feature Guide -- opens as a tab beside your sessions instead of taking over the window. Ask Conductor is a slim help session that answers questions about the app itself, and it can install a helper skill so every Claude session on this machine can answer them too, without opening the Ask tab.
- Experimental Linux support: AI Code Conductor runs on Linux as an AppImage, alongside Windows and macOS. It needs glibc 2.39 or newer (Ubuntu 24.04+, Rocky 10+), and the vision browser needs a deb or rpm Chrome rather than a snap.

### Changed
- Resuming your work is more reliable. A conversation that was running in a git worktree comes back correctly even after that worktree is cleaned up, instead of opening a fresh empty session, and the name you gave a session travels with the conversation so the resume list uses your own name for it. The Usage page loads account by account in place, so a slow account no longer holds the whole page blank, and Codex spend is counted correctly.
- The runtime moved to Electron 43, with the terminal backend and the local database updated to match. Ctrl+V pastes into terminals, which also makes voice dictation and text expanders work, and Check for Updates can install the update it finds. Your own Claude hooks run in the app’s sessions, and each config can set its own permission mode and CLI arguments.

### Fixed
- The terminal corruption is understood and gone. GPU rendering shared one cache of character images across every open session, so one session rebuilding that cache wiped the text out of all the others -- which is why it looked random, why it got worse the more sessions you had, and why resizing the window brought it back. That cache is a limit of the drawing library and is still shared, so the repair is elsewhere: only the terminal you are looking at draws on the GPU at all, and a terminal about to lose its characters now drops its own drawing model first and then repaints -- which is exactly what resizing the window did by hand. GPU rendering is on by default as a result, and stale glyphs left after scrolling are cleared.
- A security line through the whole release: several local-attacker vulnerabilities were found and fixed across the local tools server, the session-launch path, the updater and the bundled dependencies, each with an advisory published alongside the release that carried it, and every open dependency alert on the project was cleared. Security-sensitive changes now go through an independent adversarial review before they can merge.
- A long tail of paper cuts from the release-candidate pass: startup pages take strict turns so a tour and a restore prompt no longer wait for each other and show neither; a right-click menu near the bottom of the window opens upward instead of running off the edge; on a Mac, Close sessions closes the sessions and quitting asks first; hovering a link no longer flickers the terminal; and a setup page taller than your screen scrolls instead of hiding its buttons.

## [2.1.0-rc.17] - 2026-09-09

> The Session Watchdog is no longer all-or-nothing. Its three auto-retry checks -- rate-limit resume, API overload and safeguard -- are now separate switches in Settings, and each session can turn them on or off for itself from its right-click menu, taking effect immediately. A new Watchdog pill in the session header says what is live for that session.

### Added
- Each session can switch the watchdog’s auto-retry off for itself, without touching any other session. Right-click the session and use the Watchdog auto-retry block to turn the rate-limit resume, API overload and safeguard checks on or off. It applies straight away to the running session -- a check you switch off stops watching and never types, and if it was already waiting to retry, that retry is dropped. This is for the current run only: relaunching the session brings back whatever Settings says. Turning a check off never affects the sleeping-session indicator, which only ever reports and never types.
- The session header shows a Watchdog pill, immediately right of the account, so you can see at a glance what the watchdog will do in that session: green when all three checks are on, "partial" when some are off, and "off" when none will type. There is no pill when no watchdog is running for that session.
- Settings now lists the watchdog’s three checks separately instead of one switch. Rate-limit resume waits out a usage-limit reset and then continues; API overload backs off and retries on server errors; Safeguard retries once a flagged message clears. Two of these already existed but could not be reached from the app. These decide what a newly launched session starts with.

### Fixed
- A startup page is no longer interrupted by the sessions it is describing. Restoring your sessions starts them straight away, and each one that asks which account to use put its own prompt on top of whatever was still on screen -- so the Enable Multi Spawn page could be covered before you had finished with it. Those prompts now wait until the last startup page is dismissed, and none of them is answered for you in the meantime.
- A first launch that has both saved sessions and a guided tour to show no longer gets stuck showing neither. The tour and the restore prompt each waited for the other, so nothing appeared and the saved sessions could not be restored at all. Startup pages now take strict turns, and the one being shown is always the one that was chosen.
- A session right-click menu opened near the bottom of the window stays on screen. It used to open at the pointer and run off the edge, which hid the lower entries with no way to scroll to them -- most visibly the account list under Switch Account, where the last few accounts simply could not be reached. The menu now opens upward when there is more room above, and scrolls when it is taller than the window either way.

## [2.1.0-rc.16] - 2026-09-06

> Fixes from an independent stability review of rc.15. Entering a container is confirmed from inside it before anything is launched there, and checked again before Claude itself starts; two more account-refresh races are closed and capturing a second account can no longer put a spent token back on the first; on a Mac, Close sessions closes the sessions; a remote left running is never pruned because a tmux upgrade broke the client; and a rejected plan no longer hides from the canvas resume list behind an approved design.

### Fixed
- A container entry is confirmed from inside the container before anything is launched there. The app enters a container with a command that prints a one-time confirmation from inside it before the shell starts, and only that confirmation makes the session count as inside: a prompt that merely looks different, a quiet pane, a cancelled sudo prompt or a host prompt the app cannot recognise (a zsh prompt ending in a percent sign) never does. Launching re-checks the attached shell first, and again before Claude itself is started, so a container you detached from or that stopped in between gets nothing typed onto the host. A container configured to Start, or an after-connecting command that is not a plain docker or podman exec, cannot be confirmed this way: the app says so and asks before launching. Configs written as a free-text exec line get the same confirmation and keep the shell they name, and the Runtime section has a "Shell inside the container" choice for images without bash.
- Two sessions on one account can no longer capture a half-written sign-in. The backup that follows a token rotation was checked once per session instead of once per account, so with two sessions open a sign-in could be backed up between its two writes and restored later as a mixed account.
- A session started while its account's token is being refreshed now waits for the refresh to finish before it starts, as background runs already did, so it never reads a token that is about to be replaced. Closing the tab during the wait cancels the start; anything typed during the wait is dropped rather than queued into the shell.
- Capturing a second account that was signed into mid-session no longer reinstalls a token the first account may already have spent. The original account gets its identity back and shows Sign in; signing in once brings it back, instead of it failing silently later on a dead token.
- Cancelling an agent before it has started really cancels it. An agent cancelled while it was still waiting for an account refresh or a Claude install used to start anyway, labelled cancelled, with no control left to stop it.
- On a Mac, Close sessions closes the sessions. Choosing Close sessions on the close dialog discarded the cards but left the sessions running invisibly behind the Dock icon; they are ended first now, and anything left over is swept when the last window closes.
- Closing the window before answering the resume prompt keeps everything. With both saved sessions and left-running remotes, closing before choosing Resume or Don't open cleared the saved file, remotes included; the file is left as it is now, and the next launch asks again.
- A remote left running is never pruned because its tmux cannot answer. A tmux client that exists but cannot talk to its server (after a tmux upgrade, or a permission problem on the socket) used to read as "no sessions" and the entry was removed as dead; the check now tells that apart from a genuine empty answer and keeps the entry, marked as not verified.
- Output from a restarted session's old process no longer reaches the new one. Late output from the replaced process was still shown in the new terminal and fed to its watchdog; it is dropped now, as its exit already was.
- A rejected plan no longer hides from the canvas resume list behind an approved design. Resume judged a canvas by its newest artefact only; it now looks at every artefact and at every note still owed, so a canvas with a rejected plan that was never reworked, an unsubmitted note, or an answered note you have not looked at stays resumable, and Mark complete says which artefact was rejected and not yet reworked.

## [2.1.0-rc.15] - 2026-09-06

> Fixes from the rc.14 feedback and from an independent stability review of rc.14. The in-app browser pane no longer sits in front of a page tab; the SSO Sign-in browser choice is back on managed machines with a per-user Chrome; on a Mac, quitting asks before it stops anything and reopening from the Dock works; a restarted session is no longer shown as exited; and the remote sessions you leave running are remembered even when they were the only thing open. The Usage page loads account by account and reuses the figures your open sessions already report (the primary account aside), a background run can no longer be signed out by a token refresh, and editing a config that has a session running warns you first.

### Added
- The Usage page loads one account at a time, in place. Opening it shows a row per account straight away and fills each one in as its figure arrives, so a slow account no longer holds the whole page blank, and an account whose fetch fails says so on its own row instead of stalling the rest.

### Changed
- An account with an open session shows the usage its session already reported, instead of asking Anthropic again; the primary account is the exception and is always fetched. Accounts with no session open are fetched one at a time, so opening the page no longer fires a request per account (which was drawing rate-limit errors), and it never refreshes a signed-in account's token behind a running session. The one exception: an account on extra usage (paid credits) still makes a single request for the credits figure the status line cannot carry, with the token it already has.
- Editing a config that has a session running warns you first. Opening the editor for an SSH config with a live or left-running session shows what is affected and reminds you that changes apply on the next launch, not to the running session, and that changing where it connects can break resuming the one you left running. Cancel, or Edit anyway; it never blocks.

### Fixed
- A signed-off canvas is done, not resumable. Once you approve (or dismiss) a canvas, it drops out of the resume list and the purple "resumable" dot on the Canvas button, instead of lingering there until you formally mark it complete. A canvas you sent back (rejected) stays resumable, because a rejection asks for another round, and one still awaiting your decision stays too.
- The terminal, browser, Agent Canvas and logs pane are now one at a time. Opening the canvas while the browser was open did nothing — the browser held the foreground and the canvas never appeared. Opening any of the browser, the canvas or the logs pane now switches to it and closes the others; clicking the pane you are already in returns you to the terminal.
- A token refresh can no longer sign out an account that a background run was using. The Usage page refreshes an account's token only while nothing is using it, but headless runs (Insights, cross-account synthesis, Sentinel), cloud agents and plain shells under an account were invisible to that check, so a refresh could rotate the token under them and the next start of that run redeemed an already-spent token and logged the account out. Every such run now counts as using the account for as long as it runs, and one that starts while a refresh is in flight waits for the new token before it reads anything.
- Editing a saved SSH config can no longer point a left-running session at the wrong host. A session you leave running is remembered with the host, user, port, path and container it was left on; if you then change where that config connects, the app no longer probes or ends a session of that name on the new host. The old session shows as retargeted in Remote Resumable, with Remove as its only action, and tells you how to end it on the host it is really on.
- A saved sudo password is never typed into a container. The password kept for a container entry that needs sudo answers the host's own sudo prompt, before the container shell appears; a sudo-shaped prompt printed inside the container afterwards, by a start-up script or by something you ran, gets nothing.
- Quitting no longer hangs when the app's window has crashed. If the window's renderer died while the save-or-cancel question was up, the quit waited forever for an answer that could not come; it proceeds now. Pressing Quit a second time while the question is showing also goes through, as a second close already did.
- A left-running remote cannot be revived by text a host prints on connect. The check that asks a host which sessions still exist reads only what the host printed between the check's own markers, so a login banner or a message of the day can no longer make a finished session look alive in Remote Resumable.
- Quitting on a Mac asks before it stops anything. Cmd+Q or Quit used to shut down every session and background service first and show the save-or-cancel dialog afterwards, so Cancel handed you back an app that had already stopped your work. The question now comes first: Cancel keeps everything running, and Save shuts down only after your sessions are written.
- Reopening from the Dock works on a Mac. Closing the last window and then clicking the app's Dock icon could bring back a blank, hidden window, or take the app down, because the window's controls were being registered a second time. They are registered once now.
- Restarting a session no longer shows it as exited. The old process's exit could arrive after the new one had started and mark the healthy replacement as ended, so Ask Conductor treated the session as dead and started yet another one. An exit from a process that has already been replaced is ignored.
- Remote sessions you left running are remembered even when they were the only thing open. Leaving the last SSH session running and then closing the app forgot its Remote Resumable entry, so the next launch of that config started new work instead of reattaching. The list of left-running remotes is now kept on its own, including when you decline the resume prompt or close without saving.
- Left-running remotes on a Mac with a Homebrew tmux are no longer pruned as dead. The liveness check could not see a tmux installed outside the login PATH, took its empty answer as proof, and removed live entries; it now looks in the same places the End command does.
- Signing in again for an expired account waits for the actual sign-in. The prompt used to report success after four seconds whether or not you had signed in, because the account's email was still on disk from before. It completes only once the credentials have really changed.
- Capturing a second account signed into mid-session no longer risks the first one. The app restores the original account from a backup that was refreshed only when the session ended, so a token that had rotated during the session could be replaced by a stale one that no longer worked. The backup now follows each rotation that happens while a session on that account is open.
- A session's transcript-indexing opt-out survives save and restore. A restored session dropped the setting and was indexed regardless.
- A container that cannot be entered no longer puts Claude on the host. When the container was stopped or missing, or the engine was down, the failed entry dropped back to the host shell and the app took that for the inside of the container, so Launch Claude set up and started Claude on the host instead. The failure is recognised now, from the engine's or sudo's message or from the host's own prompt coming back: the session says so, Launch Claude refuses the host, Run again re-enters the container once it is running, and Skip remains the explicit way onto the host shell.
- The saved SSH password is no longer typed into a sudo prompt. After a key-based login the saved password was still waiting for a prompt, and a sudo prompt shaped as a bare "Password:" (the macOS form) matched it first, so the wrong secret went to sudo and the first attempt failed even with a sudo password saved. Once the login has completed, such a prompt is treated as sudo's, whether or not the session runs a post-connect command.
- Closing a container session tab ends the Claude inside the container. Container sessions never showed the End-or-Leave dialog, and the plain close only killed the local connection, which does not reliably stop the process inside the container; abandoned Claudes accumulated there. Close now ends that session's process in the container first, without touching another session sharing it.
- The browser pane stays behind whatever you open on top of it. The pane, and the claude.ai artifacts view that can live in it, are drawn by the app itself rather than by the page, so nothing on the page can sit over them: they have to be told to step aside. They stepped aside when you switched sessions, but not when you opened a page tab, so opening Settings (or Tokenomics, Logs, the Feature Guide) with artifacts open left the artifacts view in front of the page you asked for. Every page tab now hides the pane while it is in front, and so does every window-covering dialog, the guided tour and the welcome walkthrough; the pane comes straight back when you return to the session, and a page that arrives while something is on top waits until the pane may show rather than flashing over it.
- The SSO Sign-in browser picker is back on machines with a per-user Chrome. On a managed workstation where you cannot install software for everyone, Chrome (and sometimes Edge) lives in your own AppData folder rather than under Program Files, and the app only ever looked under Program Files. A machine with both browsers therefore looked like it had one, and the Sign-in browser picker on an SSO account, which only appears when there is a genuine choice to make, stayed hidden: Edge could not be chosen. Both per-user locations are now checked as well, after the system-wide ones. The same lookup drives the vision browser, so a per-user Chrome now serves that too.

## [2.1.0-rc.14] - 2026-09-02

> Ask Conductor learns to teach: ask it to install a helper skill and every Claude session on this machine can answer questions about this app — which settings file wins, how accounts share settings — without opening the Ask tab. It gets its own page in the setup tour, wearing the new conductor mark that now also sits on its sidebar button. And three paper cuts are gone: hovering a link no longer flickers the terminal, a setup page taller than your screen scrolls instead of hiding its buttons, and Fable 5.1 is in the model picker.

### Added
- Ask Conductor can install a helper skill for all your sessions. Say "install the helper skill" in the Ask tab and it copies one ready-made skill file into your Claude configuration — you approve the single write — after which any Claude session on this machine can answer Conductor questions itself: why a setting did not apply, which settings file wins, how accounts share settings. The skill reads the app's own regenerated documentation, so it never goes stale; say "remove the helper skill" to uninstall it, and ask about the portable copy if you want a remote machine to have it too. It acts only when you ask.
- Ask Conductor has a page of its own in the setup tour, shown on first install and after updates, with the new conductor mark beside the heading — the same mark that now sits on the Ask Conductor button at the foot of the sidebar. The What's New summary line grew its "See it" chip to jump there.

### Changed
- Links in the terminal have been clickable since rc.10 — this note is the announcement that release missed. Click an https link to open it in your browser; right-click any http or https link for Copy link address. Works in local and remote sessions alike.
- Fable 5.1 is in the model picker. The registry and the shipped model list now carry claude-fable-5-1 from Anthropic's Claude Code model configuration, so it appears in both pickers, and the "Fable" row always means the newest Fable.

### Fixed
- Hovering a link no longer flickers. The terminal's link detector re-checks the link under your cursor every time the screen repaints — and a Claude session repaints constantly — so the hover state strobed at that pace; worse, the strobe drove the app's own cursor-hiding style, so in a busy session the flicker you saw was the screen itself blinking. The hand cursor is now managed outside that churn: it appears instantly, holds steady through repaints, and the right-click menu's Copy link address no longer randomly goes missing mid-animation.
- A setup page taller than your screen now scrolls. On a smaller display, the "What you're getting" page (and any other tall setup step, the Welcome and Status Line pages included) could push its only buttons off the bottom edge with no scrollbar anywhere, leaving the tour stuck. Every step now scrolls within the page while the buttons stay put.
- Sentinel stopped crying wolf about new models. A notice that Anthropic published a model your picker does not offer yet was displayed as "1 severe breaking change" with a red breaking badge — alarming words for something that breaks nothing you are running. Findings are now labelled by their actual severity: real breaking changes keep the red treatment, and housekeeping notices read as compatibility notices, in the panel and in the copied report text alike.

## [2.1.0-rc.13] - 2026-09-01

> A housekeeping release: the loose ends of rc.12, closed. The remote-session header stops re-playing its loading shimmer, never overstates persistence, and the browser button says which page is waiting for you.

### Changed
- The browser button's tooltip says which page is waiting. With the pane open on your own page and an agent-pushed page queued behind it, the tooltip stacked two bare addresses with nothing saying which was which. The queued one is now labelled "Waiting:".
- The Feature Guide and Ask Conductor catch up with the browser push. Both now explain how Claude hands you a page (the pill on the Browser button; nothing loads until you click), and the known-issues list gains an entry for the stray characters a plain SSH connection can occasionally leave in Claude's input on connect — what they are, why tmux sessions never see them, and that deleting them is the whole fix.

### Fixed
- The account shimmer plays once, not on every visit. When a remote session's account genuinely never arrives, the header's loading shimmer bows out after twenty seconds — but switching away and back re-mounted it with a fresh clock, so a chronically silent session greeted every return with another twenty seconds of shimmering. The header now remembers per session that the wait already ran its course and stays quiet on a revisit; the moment an account does arrive, the real pill shows, exactly as before.
- The header never overstates persistence. When a host refuses the persistence wrapper (no tmux on the remote, say), the session downgrades to a plain connection — but the header could keep reading SSH-Persistent because the downgrade arrived without anything else it repaints for. The connection pill now repaints on that downgrade, so what the header promises about surviving a dropped link is always the truth.

## [2.1.0-rc.12] - 2026-08-31

> A remote session stops being a second-class one. Local and remote sessions now report their status the same way, over the same channel, so an SSH session shows its account and its full usage — including the per-model bars — exactly like a session on your own machine. That also fixes the one host the status line never worked on: a Windows remote. The config dialog answers "where does this run?" properly for the first time: Connection is a choice of three (Local, SSH, SSH Persistent), and a new Runtime section runs the session inside a Docker or Podman container without you maintaining a shell one-liner. And a plan on the canvas is reviewed as a plan: Approve or Submit Revisions, with approval held back while a question is still open. A remote session you left running on a host is no longer out of sight either: it waits in a Remote Resumable section at the foot of the Running tab, one click from the same Claude and the same conversation, while launching a config always starts something new. And a config can be marked Allow Multi Spawn, so the ones you genuinely want several copies of get a copy-count control and a Select mode that launches a batch, and everything else is protected from a stray second launch.

### Added
- A remote session shows its account and its usage, like a local one. An SSH session now reports over its own connection back to the app rather than by painting escape codes through the terminal, and it gathers the same figures a local session does: the signed-in account on the remote, the 5-hour and weekly limits, and the per-model bars (Fable included). So the account line on the session card, the account pill in the session header and the multi-account strip along the bottom all fill in for remote sessions. The strip no longer has to borrow a local session's numbers, and signing in with /login on the remote moves the session to the right account on the next tick. Nothing to install or re-run: it applies to sessions you launch from now on.
- Connection is three plain choices: Local, SSH, or SSH Persistent. Persistence used to be a "Detachable" checkbox tucked below the SSH fields, which read like an option rather than what it is — a different kind of connection, one that keeps running when the link drops. It is now the third card beside Local and SSH, described where you choose it. Your saved configs are untouched and need no editing: one that had Detachable set simply opens as SSH Persistent.
- Run the session inside a container, without writing the command yourself. A new Runtime section on an SSH config asks where the session lands once it has connected: on the host, or in a Docker container. Pick the engine (docker or podman), name the container, choose whether to step into a running one or start a stopped one, optionally give a directory inside it, and say if the engine needs sudo — the app composes and runs the command. Claude runs inside the container with the full status line, account and usage, the same as anywhere else. If you already do this with a hand-written "after connecting" line, the dialog spots it and offers a one-click Convert; it never rewrites your command behind your back, and arbitrary prep still has its home under Advanced.
- A remote session carries your account's tools, not just its name. When an SSH session is signed in as one of the accounts you also use on this machine, its header gains the same claude.ai and Claude Code pills a local session has, each with a refresh, and its right-click menu gains Open artifacts and the sign-in items. Those checks and actions run here on your own machine for that account, which is why a session running on another host can still offer them. Switching the account stays local-only: a remote session uses the login on its own host, and with no matching local account it simply shows the account name as before.
- The Session Watchdog now watches remote sessions too. The opt-in watcher that waits out a rate limit and types the retry for you used to run for local Claude sessions only; it now covers a Claude session running over SSH as well, so an overnight remote session picks itself back up the same way. It is careful about a remote pane: it arms only once Claude is actually running (never during the login or a password prompt), and it types a retry only when Claude's own prompt is the live screen -- never into a shell, a pager, or an auth prompt if Claude has exited. Still off by default, still Claude sessions only.
- A remote session you left running is waiting for you, in one place. Closing an SSH Persistent session and choosing Leave running used to put it out of sight, and the only way back was to launch the config again and answer a dialog about it. Left-running sessions now collect in a Remote Resumable section docked at the foot of the Running tab: one dim card each, carrying the account, the host you left it on, how long ago, and a pill reading Resumable or Unreachable. Click a card and you are back in the same Claude, in the same conversation, with the work it was doing. Right-click gives you Remove, which ends the session on the host as well as forgetting the card, so a machine is never left quietly holding a Claude you have finished with. The cards outlive the app: close the Conductor, open it tomorrow, and what you left running is still listed.
- Allow Multi Spawn: several copies of one config, on purpose. A saved config runs one session at a time unless you say otherwise, so a stray second click can no longer quietly start another Claude on the same project. Tick Allow Multi Spawn in a config and its row grows a copy-count control instead of the plain play button: set the number, press it, and that many sessions start at once, with the number remembered for next time. Click a config that is already running and is not a Multi Spawn one and a small note says exactly that, and offers Enable Multi Spawn and launch, rather than looking broken.
- Launch several configs in one go. A Select button on Saved and on Quick Start turns the rows into tick boxes; choose what you want and a bar along the bottom counts your selection and launches the lot. A config that is already running and is not a Multi Spawn one wears a padlock instead of a tick box and, when you click it, says why and offers to enable it. Cancel puts everything back.

### Changed
- The remote host is named once instead of three times. The floating host pill docked at the bottom-left of the terminal is gone, and so is the small "remote" tag on the command-bar clusters — both added last release, and both saying again what the header's SSH pill already says. The "this PC" mark stays on the partner shell, where it is genuinely surprising that the pane runs somewhere else.
- A container session says so. A small teal container mark sits on the session card and in the session header, with the container name on hover. It stands in for the SSH mark rather than sitting beside it: a container session runs without the persistence wrapper anyway, so one mark answers "where does this run?" without a second one arguing with it.
- A plan on the canvas is reviewed as a plan. The two buttons are Approve and Submit Revisions — there is no Reject on a plan, because a plan is meant to go round again. Approve is held back while the plan still has an open question, or while you have a note you have not sent, and the panel says which: "Approve is unavailable: 2 open questions — answer them in a note and submit revisions". So an approval never arrives carrying work the agent has not seen. History reads REVISIONS rather than REJECTED for a round you sent back.
- Less apparatus around a review. A plan drops the X-Ray switch, Region and Sketch entirely — it is reviewed by reading it and pointing at a step, and a padlocked control whose whole content was an apology for being disabled is worse than no control. The hover readout beside the page is one quiet row instead of a three-line box, and a plan carries no such row at all: there is nothing on a plan for it to read out, so it only ever showed a permanent idle dash while pushing the note box out of line with every other mode.
- The account sits at the far left of every session's status line. It used to move about -- on the left for a single-account session, over on the right for a switchable one -- so the one identity you most want to check was never in the same place twice. It is now the first item on the left for every session, local or remote, switchable or not, and the Settings and onboarding previews were reordered to match.
- One pill names an SSH connection. A remote session's header used to show plain "SSH: user@host" text with a separate persistence dot beside it; that is now a single pill reading SSH, or SSH-Persistent when the session survives a dropped link, with the user@host address on the pill itself. A container session's pill carries the teal container mark in place of the word, with the same address beside it.
- Launching a config always starts a new session. Clicking a saved config used to sometimes open a dialog first, asking whether you meant to resume something left running on a host, so the most ordinary action in the app behaved differently depending on state you could not see from the row you clicked. Launch now means launch, every time. Resuming is its own visible gesture, from the Remote Resumable section, where the thing you are resuming is in front of you.
- A left-running remote is checked gently, and corrects itself. While the section is on screen the app pings each host about every ninety seconds, which needs no login and no shell; it only signs in to ask the host what is genuinely still running when there is a reason to, such as opening the section, coming back to the window, clicking a card, or starting the app. A small dot pulses beside a card while that check is in flight, and a host that was unreachable and comes back is re-checked once on its own, so a card recovers without you prodding it. If the remote turns out to have gone, you are told plainly and offered Remove or Start new rather than left waiting on a reconnection that cannot happen.
- A one-time page after this update asks where Multi Spawn belongs. Because the setting is off by default, anyone already running several copies of one config would have been stopped by it, so the app first looks at what you actually have (sessions running now, and remote sessions you left running on a host) and turns Multi Spawn on for any config it finds more than one of, marking each one with how many copies it found. The page then lists your configs with a switch each so you can change any of it. Skipping is safe, because the automatic part has already happened either way, and a config you switch off stays off: nothing turns it back on later.
- Three kinds of remote session, told apart at a glance. A plain SSH session wears a blue SSH mark, a persistent one a green SSH mark with a chain link, and a session running inside a container wears a teal container mark on its own. They read the same way everywhere they appear: saved configs, Quick Start, the running sessions list and the session header. Only the header spells the address out beside the mark; the lists stay quiet.
- Tidier sidebar rows. The account dot sits at the far left of a saved config, so the identity a session will run under is the first thing on the line rather than the second. Configs belonging to no section or group sit under their own Ungrouped heading that folds away, instead of trailing off the end of the list unannounced. And the buttons that appear when you hover a row no longer let the marks underneath show faintly through them.

### Fixed
- The status line works on a Windows remote host. Connecting to a Windows machine over SSH used to show no status line at all, and the last release reported that as an upstream limitation to wait out. It was ours. A Windows remote stacks up to three terminal layers between Claude and your pane, and at least one of them rewrites or swallows the codes the status line was travelling in — bytes that never arrive cannot be read. The status now travels as data over the session's own connection instead, which no terminal layer touches, so Windows, Linux and macOS remotes all behave identically. It needs the built-in tools switched on (they are, by default); without them a remote session falls back to the old path.
- Ending a container session ends the right Claude. The end that runs when you close a remote session now reaches inside the container and stops that session's Claude, matched on the session's own marker — so a second session sharing the same container carries on untouched, and a container no longer accumulates abandoned processes.
- No more "persistence unavailable" warning on a session that never asked to persist. A standard SSH session and a container session both run without the persistence wrapper by design, so the notice a persistent session shows when the remote has no tmux was appearing where it made no sense. It now shows only when a session actually tried to stay alive across a dropped link.
- A fresh remote session shows its account and usage the moment it connects. They used to fill in only after Claude's first status tick, so a new SSH session could sit briefly blank or need a restart to show them; the app now primes one status delivery as the session is set up, so the account and every usage bar (Fable included) are there from the start.
- Setup stops, and says so, when Claude Code is not installed. Every session the Conductor launches is a Claude Code process, so with no claude command on the machine there was nothing for setup to configure, and it went ahead anyway and left you with a workbench that could not open a single session. Setup now checks before it opens the terminal step and, when it comes up empty, stops on a page that says so: the install command to copy, which check it ran, and a Retry. Install it, press Retry, and setup carries on from there. If you installed it in a terminal that was already open, restart the Conductor so it picks up the new PATH.
- A canvas decision reaches the agent even when it is mid-answer. Approving a version, or sending it back, writes a line into the session so the agent knows to collect it, and while the agent was busy composing a reply that line could be swallowed by its own interface. An approval carrying no notes was the worst case: it left nothing behind to recover from. Decisions made during a reply are now held and delivered the moment the agent finishes the turn. This narrows the window rather than closing it, so if the agent seems not to have noticed a verdict, just say it in chat; the Feature Guide carries this under Known issues.
- The review panel's live button is the one that looks live. On a plan with an open question, Approve is out of reach and the only move is Submit Revisions, but all three buttons were drawn much the same, so it was easy to press the inert Submit and see nothing happen. A blocked button is now plainly drawn as blocked, the one move actually available is highlighted, and the reason a submit is unavailable is printed under it in words rather than left in a tooltip that a disabled button can never show.
- A plan always opens ready to read. Sketch and Region belong to the session rather than to the page, so drawing over a mockup and then being handed a plan could leave you still holding the pen, on a surface with no way to put it down: the page would not scroll and a step would not take a note. A plan now always opens in plain browsing, whatever the previous surface left switched on.

## [2.1.0-rc.11] - 2026-08-30

> A UX sweep from living on rc.10: the command bar stops hoarding space and the SSH host reads as a quiet pill above the status line instead of a floating IP overhanging the buttons. Two real bugs die with it: End remote now genuinely ends password-auth remote sessions (orphaned Claudes no longer pile up on the host), and approving a canvas round with final notes no longer loses those notes to the agent. The blank browser page gets its brand masthead.

### Changed
- Command-bar buttons stop reserving space for their widest label. The Canvas button held permanent dead space sized for the word "Terminal"; toggle buttons now animate to the width of the label they actually show, and their neighbours slide over smoothly — including when the canvas review dot arrives beside the label.
- The blank browser page wears the brand. The near-invisible "Browser" title is replaced with the http:// artwork beside a gradient wordmark, baseline-aligned with the art.

### Fixed
- End remote works on password hosts. The quiet kill that runs when you end an SSH session could only authenticate with a key, so on a saved-password host every End silently left Claude and tmux running on the remote — each one holding a few hundred MB until the host ran dry. The kill now signs in the same way the session did: it answers exactly one password prompt, over its own hidden connection, and the password never appears in a command line or a log. Verified live against a real password host.
- The SSH host badge no longer overhangs the command bar. A remote session used to print its raw IP as a tiny floating pill across whatever buttons sat nearby. The cluster marks now just say which side each pane runs on — THIS PC / REMOTE — and the host itself shows as a quiet rounded pill docked bottom-left of the terminal, riding just above the status line. SSH sessions only, terminal view only, and it never intercepts a click.
- SSH sessions show up in the account strip. A remote session knows which account it is signed in as, but the multi-account strip ignored it — the session appeared under no account at all. It now joins its account’s row (a local session’s identity still wins when both exist), sharing the row’s usage buckets fed by local sessions.
- Approving a canvas round with final notes no longer strands those notes. An approval with nothing else owed signs the canvas off and returns the pane to its front page — correct — but it also cut the agent off from reading the very notes sent with that approval. The agent can now still fetch a review from a signed-off canvas (read-only; nothing else about completion changes).

## [2.1.0-rc.10] - 2026-08-29

> The Agent Canvas is rebuilt around one idea: a review is a decision, and a decision settles. Approving a version owes the agent nothing — notes you send with an approval are kept as observations, not work — and an approved artefact signs itself off. A new Testing mode lets you click through the build your agent is serving and save evidence notes that lock the screen, the page state and how you got there together, into a pass-or-fail test pack. Unfinished canvas work now outlives the session that made it: any session on the project can pick it up. And a new Canvas Explained page draws the whole model.

### Added
- A canvas review is one decision, and it settles. You approve or reject the version in front of you, and the panel says exactly what Submit will do — "Submit — Approve v3, 2 notes". Approving owes the agent nothing further: notes you send with it are recorded as observations rather than work, and when nothing else on the canvas is open the artefact signs itself off and returns you to the front page. Only one round is ever live at a time, and a settled round stays settled — nothing the agent does can re-open it. Reopening a note, or a whole round, is yours alone.
- Mark complete is never a dead button. It is hidden only while the version on screen is still yours to decide (there the decision IS the gesture, and an approval completes it anyway); otherwise it is live, and when something is still outstanding it says exactly what it will close — "deletes 2 unsent notes; closes 1 note still with the agent, as not done" — before you confirm. A completed canvas keeps a Reopen.
- Testing mode: review a running build by using it. The agent serves the app itself and you click through it live. The moment you start writing a note the screen pauses and locks the evidence together — a screenshot with your drawings over it, the page state (the route, an open dialog, which fields are filled, changed or invalid, and where the focus is, never a character of what you typed), and a timed trail of what you actually did to get there. Notes collect into a test pack you can name or leave to name itself, and one build takes one pass-or-fail verdict.
- A finished test pack is a record you can look back through. Once the verdict is in, the pane stops serving the live site and shows the saved evidence instead: each note with the screen exactly as it was, the time it was taken, and its state and trail beside it. Your agent reads the same pack structure first and asks for the pictures only when it needs to see pixels, so a long run does not cost a wall of screenshots.
- Unfinished canvas work is no longer lost with its session. While a session is live, the canvas it is working on is private to it. When that session goes away the work does not: any session on the same project can Resume it from the canvas front page, taking it over with its versions and notes — the first to press it wins, and anyone who was a moment late is told so rather than left guessing. Dismiss discards it, saying how many notes and how much evidence go with it. Work that was signed off stays visible to every session as read-only project history.
- A new canvas front page. It opens with the artwork and the Agent Canvas wordmark, then an "In flight work" band — what is waiting on you, a jump to an approved plan, and any canvases that can be resumed — then "Recent in this project" in three columns: Mockups, Plans and Test packs, each row carrying its verdict and how long ago it was.
- The canvas Library is a real library. Search across titles and notes, filter by kind (Mockups, Plans, Test packs) and by state (Needs you, Open, Signed off, Archived), and read a plain audit line on every row: what it is, which version, which config and account, which session, and when it last moved. A test pack expands in place to page through its saved evidence, and a bulk bar archives or deletes several at once. Another session’s signed-off work is listed and viewable; nothing else is.
- Canvas Explained: one page that draws how the whole thing works — what an artefact and its versions are, what a note stores, and the three shapes the loop takes for a mockup, a plan and a test run. Open it from the card on the canvas front page, or read it inside the Feature Guide.

### Changed
- The review panel is easier to read. History is folded away at the top instead of filling the panel, the live round wears a plain OPEN pill rather than a count that argued with the queue, and the decision bar sits at the bottom as one row: the two verdicts, the reason a reject needs a note, and a single submit that names the decision. After you submit, the panel says what it is now waiting on — "Review #7 filed · waiting on the agent to render v8" — with a link back to the terminal, instead of leaving you looking at an empty note box.
- A half-written note survives. Your draft — the decision, the words, the element you targeted, pasted images and your drawing — is kept with the canvas and comes back when you return to it. A draft written against a different artefact is dropped rather than reattached to the wrong thing, and a box you measured on one version never silently moves to the next.
- Paste as many screenshots as a note needs. Ctrl+V adds another image and drops a marker where your cursor is — Image 1, Image 2 — so your words can point at a specific picture; removing one renumbers the rest, and the agent is told which name belongs to which image.
- Drawings ride your note automatically. There is no attach step any more: whatever you have drawn over the page goes with the next note you save, and the composer shows the count before you save it. Sketch is a proper toggle — press it again to give the page back the pointer — with a Tools control to hide the drawing tools without leaving sketch mode. Also: a tall page scrolls properly inside the frame again, switching panes cross-fades instead of flashing, and the two rival Dismiss buttons are one.
- A quiet dot on the Canvas button means there is unfinished canvas work on this project that anyone here can pick up. It is deliberately understated and never competes with the amber "Review needed" state — that one is what YOU owe an answer on; the dot is work nobody currently holds.

## [2.1.0-rc.9] - 2026-08-27

> The SSH statusline is solid across Linux and macOS remotes — key or password login, with or without tmux, fresh connect and reattach, all live-tested end to end. Two bugs that could quietly kill it on tmux-wrapped sessions are fixed.

### Changed
- A live SSH connectivity test pack now drives the real connection flow against real hosts — key and password login, tmux wrapped and bare, reattach after disconnect, on Linux and macOS remotes — so these paths stay verified for future releases. Windows-remote delivery is exercised too; its statusline is pending an upstream Claude Code fix on Windows hosts and is not yet claimed working.

### Fixed
- The statusline no longer sticks at "pending" on hosts that start their own tmux (a shell profile with "exec tmux" or similar). Nesting detection used to discard the tmux binary path along with the wrap decision, and without that path the statusline updates could not reach your terminal through tmux. The two are now independent, and the statusline shim also finds a usable tmux by itself — the configured one, the staged one, then PATH — so it recovers even when an earlier setup step left the path unset.
- A successful tmux auto-install is no longer occasionally reported as failed. On Windows, the terminal can glue title and cursor codes onto the same line as the install confirmation (the same class of bug as rc.8’s password prompt), which made the app mis-read a clean result, fall back to launching without tmux, and lose session persistence. All remote-setup confirmations now strip those codes before parsing.

## [2.1.0-rc.8] - 2026-08-27

> The session sleep and working indicators settle down. Clicking a sleeping session no longer wakes its moon (only real output does, consistently), sessions running monitors are no longer tagged asleep between triggers, and the moon and working pill now fade in and out instead of popping.

### Changed
- The sleep moon and the working pill now ease in and out with a soft fade instead of popping, and neighbouring badges slide rather than jump. Reduced-motion setups keep the instant behaviour.

### Fixed
- Clicking or switching to a sleeping session no longer clears its moon. Opening a session repaints its terminal, and that repaint used to count as the session waking — sometimes, depending on window geometry, which is why the behaviour felt inconsistent. Repaint output around a click, focus change or resize is now recognised for what it is: the moon clears only when the session genuinely produces output again, and a click can no longer quietly push an impending moon back either. The working pill gets the same treatment, so it no longer flashes green on a session switch.
- SSH sessions with a saved password sign in again. On Windows, the terminal glues a window-title code onto the same line as the password prompt, which broke the prompt detection — the saved password was never typed and the connect flow asked about launching Claude while the prompt sat waiting. Detection now strips those codes (verified against a real host), and the connect flow holds while a password prompt is visibly waiting instead of advancing over it.
- Text selection works in SSH Claude sessions. The remote launch now disables Claude’s mouse tracking the same way local sessions do (following the classic copy/paste setting), so dragging selects and highlights text again.
- Sessions running monitors are no longer marked asleep between triggers. A Claude session with active monitors is quiet by design while it waits; the Watchdog now reads the "N monitors" mode footer and skips the moon for those sessions.

## [2.1.0-rc.7] - 2026-08-27

> The active-session indicator is easier to catch: a Claude session that is producing output now shows a green "working" pill beside its type badge — a gently pulsing play glyph — as well as the context-bar sweep, so a live session reads at a glance.

### Changed
- A working Claude session now shows a small green play pill next to its type badge, in the same slot as the sleep moon and gently pulsing, alongside the context-bar sweep from the previous build. It marks a Claude session that is actively producing output, honours reduced motion, and never appears while a session needs your attention or is asleep.

## [2.1.0-rc.6] - 2026-08-27

> Session cards now show life at a glance: a Claude session that is actively producing output gets a subtle green sweep across its context bar, and one that has gone quiet gets a moon with how long it has been asleep — two live opposites that update as work flows and stops. Plus: beta testers now see the full What's New story on every prerelease build.

### Added
- Session cards show a moon while a Claude session is asleep — the Session Watchdog (which must be enabled) has seen no output for its silence window (2 minutes by default, configurable). The card dims slightly, the moon shows how long, and it clears only when the Watchdog sees the session produce output again; opening the session does not wake it. A session waiting on your input shows the attention state instead, never the moon, and after you dismiss attention the moon waits a minute before appearing.
- Session cards show a subtle green sweep across the context bar while a Claude session is actively producing output — the live counterpart to the sleep moon. It reads the session's own output directly, so it works for every Claude session with no setup, and the context-usage colour stays visible underneath. It never shows while a session needs your attention or is asleep, is Claude-only, and honours reduced-motion (a steady tint instead of a sweep).

### Changed
- On the beta update channel, every prerelease build (beta and RC) opens What's New with the complete content for upgraders, including the rename/roadmap page that is normally shown once. Stable builds and the stable channel are unchanged: the page still appears once for anyone arriving from before the rename, and for fresh installs.
- The Agent Canvas gets a show-and-tell lane. When you ask the agent to simply show you something, it can render the page as a look rather than a review: nothing enters your review queue, and the canvas can be closed in one step — a Dismiss button in the pane for you, or telling the agent to dismiss it in chat. Real hand-overs are untouched: they still enter the queue, and every review guard behaves exactly as before. Annotating a show-and-tell page puts it under the normal review rules.

### Fixed
- Clicking a custom command button no longer leaves the keyboard on the button. Focus now moves into the terminal that received the command, so pressing Enter submits it — previously Enter re-pressed the still-focused button and injected the command a second time.

## [2.1.0-rc.5] - 2026-08-26

> Session resume gets more reliable. A conversation that was running in a git worktree now comes back correctly even after that worktree is cleaned up, instead of opening a fresh empty session — the conversation was always safe on disk, and it is now recovered and resumed in place. And the name you give a session now travels with the conversation itself, so the resume list labels each one with your own name for it rather than a guess.

### Changed
- Renaming a session carries the name onto the conversation on disk. The name now survives outside the app and identifies the conversation when you resume — the resume list shows the name you gave a session rather than inferring one, and clearing a name clears it there too.

### Fixed
- A session that ran in a git worktree resumes correctly after the worktree is removed. Previously, when the folder a conversation ran in had been cleaned up, resuming opened a fresh, empty session — the real conversation was still on disk but unreachable, sometimes showing a generated name like "session-…". The conversation is now found and resumed in place.

## [2.1.0-rc.4] - 2026-08-26

> A first What's New page for upgraders explains the rename to AI Code Conductor and previews the 2.2 roadmap — support for more coding agents beside Claude Code and Codex. The Agent Canvas review flow is rebuilt: a version is approved or rejected as one decision, only one version is ever open for review at a time, and the counts, header and history are all clearer for it. Plus a global setting for where claude.ai artifacts and sign-in open — a separate window, or in the app.

### Added
- What's New opens with the rename story. Upgraders see "Claude Command Center is now AI Code Conductor", with a roadmap band previewing 2.2 — Copilot CLI, Google Antigravity, Qwen Code and OpenCode joining Claude Code and Codex, plus local models through Ollama. Nothing about your install changes; the roadmap is tentative. Fresh installs meet the same page as an introduction.
- Choose where claude.ai opens. A global setting routes the Artifacts button and the claude.ai sign-in to either a separate window (the default) or the in-app browser pane; the Artifacts button also offers the choice on right-click. Your existing sign-in preference is kept.

### Changed
- Reviewing on the Agent Canvas is a decision now. You approve or reject a version — a reject asks for a note — and Submit stays inactive until you have decided, so a review can never be left half-finished. Rendering a new version supersedes the old one, so only one version of a thing is ever open for review at a time, and the old "5 reviews open" pile-ups are gone.
- The canvas header is two clean rows: what you are looking at (a Library way-back, the mode, the subject, and one version control), then the tools (X-Ray Off/Stealth/On, Sketch, Region, Sign off). History now lists each version with its outcome — approved, rejected, superseded — so the trail is readable at a glance.

### Fixed
- Canvas annotations stay on the version you drew them on. A region or sketch made on one version no longer paints over a later one.

## [2.1.0-rc.3] - 2026-08-25

> claude.ai comes into the app. The browser pane gains a pinned "claude.ai — your artifacts" entry that opens signed in as the session's own account, and Settings → Accounts can route the whole claude.ai sign-in into that in-app pane instead of a separate window — signed in once, it stays signed in for every surface that account owns. Ask Conductor becomes a slim help session that drops the project chrome it never needed, the browser pane gets a Clear back to its start page, and the Agent Canvas gains a real sign-off state. Plus a crop of fixes from the rc pass: multiple sessions of one config are told apart in the Running list, a resume-account setting, and a batch of contrast and canvas-confirm hardening.

### Added
- claude.ai in the browser pane, as your account. The pane's start page carries a pinned "claude.ai — your artifacts" entry that opens a claude.ai view bound to the session's own account — sign in once and it stays signed in, no re-entering credentials, no copying anything between browsers. Settings → Accounts adds "Open claude.ai sign-in in": keep the default sign-in window, or route it into that in-app pane. The default flow is unchanged.
- Ask Conductor is a slim help session now. It keeps Snap, Canvas and the statusline, and drops the surfaces a help session never needed — the command buttons, Browser, Partner, GitHub and the claude.ai auth pills. Its chatter stays out of the Logs index and its spend is filed under its own "Ask Conductor" row instead of your projects.
- The Agent Canvas has a completion state. A reviewed subject can be signed off — the canvas marks it complete and returns to the front page, with a Completed badge in the Library — instead of leaving a finished review sitting in the queue.
- A resume-account setting: choose whether resuming a session asks which account to use each time, or auto-resumes the one it was last on.

### Changed
- Contrast and polish: muted text and the light-theme status pills now meet AA, and command-bar tool buttons no longer change size when you click them.

### Fixed
- The browser pane has a way back. A Clear control returns the pane to its start page without closing it — the only way off a page used to be Close, which hid the whole pane.
- Multiple sessions of one saved config are told apart. Same-config live sessions in the Running list now carry a muted #2 / #3 instance number; a config with a single session shows none.
- The Agent Canvas review flow is steadier: a "Review needed" count no longer climbs per re-render of the same canvas (stale rounds are superseded), and submitting a review no longer races your own "back to terminal" click into a double toggle. The x-ray Off/Stealth/On control reads more clearly beside Inspect, and all three canvas delete confirms are proof against a double-click.
- A terminal that ssh painted over directly (an ssh host-key prompt spliced into the pane) can be repaired with Ctrl+Alt+R or right-click → Repaint terminal — and a long-standing bug where newly-added keyboard shortcuts were dead for existing users is fixed.

## [2.1.0-rc.2] - 2026-08-25

> Fixes from the rc.1 install pass. A saved config that is running shows a session-count pill and can be relaunched — with a clear warning before editing anything a restart would change; the canvas front page can delete an old canvas right from its "Pick up where you left off" rows; and the browser pane finally wears the app’s modern design language instead of the old black one.

### Added
- A saved config that is running is no longer locked. Its card shows a count pill for the sessions it has up, Launch starts another one (a config is a template, not a single session), and Quick Start keeps offering your pinned configs while they run. Editing a running config is allowed — the dialog warns, in amber, that open sessions keep the old values until relaunched and names exactly what a restart would change. Deleting is still refused while sessions are up.

### Changed
- The browser pane matches the rest of the app. Its start page, address row and favourites bar had kept the old near-black look; they now wear the modern design language, in both themes — and a guard test keeps the old palette from creeping back.
- The app’s old working name is gone from every user-facing string, including the release notes you are reading.

### Fixed
- The canvas front page can delete. The "Pick up where you left off" rows each carry a Delete beside Reopen — the same two-step confirm as the library, naming how many versions go, permanent once confirmed. And deleting a canvas in the library no longer leaves its stale row behind on the front page.

## [2.1.0-rc.1] - 2026-08-24

> The first release candidate for 2.1. The left panel has two modes — Saved configs and Running sessions — with a Quick Start; the Agent Canvas pane is redesigned around its mode (PLAN / MOCKUP / TESTING as the title), with tool chips, a framed page, a sectioned notes panel and a two-level History that can archive or permanently delete an artifact; the canvas review flow gains one-sweep dismiss, Ctrl+V paste-into-a-note and chat picks; and the release notes you are reading arrive as a multi-page showcase with drawn feature pages. Plus a crop of fixes: the tips row no longer vanishes after "Got it", creating an Agent Hub pipeline no longer crashes the app, and the glyph-corruption shortcut finally fires where you actually press it.

### Added
- The left panel has two modes: Saved ⇄ Running tabs with a Quick Start row, so launching and tending sessions stop sharing one crowded list. Session cards are unchanged.
- Canvas pane redesign. The MODE is the title — PLAN, MOCKUP or TESTING in its own colour — with Inspect / Sketch / Region tool chips (the X-ray Off/Stealth/On setting rides Inspect, locked to Stealth on plans). The reviewed page sits in a framed card with a provenance line; the notes panel is grouped under NEEDS YOU / WITH THE AGENT / CLOSED with seen-aware collapse and a hide rail.
- Canvas history is two-level: History picks the artifact (a plan, a mockup, an older test build under Archived) and a per-artifact stepper walks its versions. A History row can archive an artifact (reversible) or delete it permanently — a deleted artifact can never be resurrected by a later render.
- Canvas review workflow: right-click the Canvas button to clear the whole review queue in one sweep (a confirm card first; nothing is deleted and every cleared note keeps a one-click Reopen). Ctrl+V in the note composer attaches a pasted screenshot to your note. Naming your A/B/C pick in chat now records it — shown as "picked in chat", apart from your own clicks.
- The release notes are a multi-page showcase now: the one-line summary is page one, and the headline features each get a full page with a drawn illustration — flip with the dots, jump with "See it", or skip the lot.

### Changed
- Command bar breathing room: a Balanced row height and empty band labels are hidden.
- The session header’s GitHub pill is a dot and the word GitHub — the logo is gone.
- Release governance: issues fixed on beta now advance to an in-release state automatically when a release candidate is cut, and close automatically when it promotes to stable.

### Fixed
- The tips row survives "Got it". Acknowledging a tip — or using the very feature a tip points at — now advances to the next tip instead of hiding the whole row for the rest of the session.
- Agent Hub: clicking "New pipeline" crashed the whole app. The pipeline builder opens normally again, and a regression test now exercises the real store it mounts against.
- Ctrl+Alt+G (the glyph-corruption diagnostic) now fires while a terminal has focus — which is exactly where you are when characters go missing. It used to be swallowed by the terminal in that one spot and worked everywhere else, which made it look broken at random.
- Sentinel names the account and the real reason — a rate limit is reported as a rate limit — when an analysis fails, instead of a generic error.

## [2.1.0-beta.17] - 2026-08-23

> The command bar is one row. The tool row and the two command rows beneath every session are now a single row: the fixed tools (Snap, Canvas, Logs, Browser, Partner, Notes), then your Global buttons, then this config's Session buttons. The bar knows what kind of session it is in — a Codex session says Codex, an SSH session says which computer each button runs on — and so does the dialog that makes a button. Nothing you had is changed without asking: existing buttons that clash with the new model carry a small amber mark until you look at them. The Agent Canvas grows a real review flow — a "Review needed" state with one queue number, agent drafts you never see until they are ready, per-note A/B/C alternatives your approve picks between, close-out on your word, three x-ray modes and Ctrl+wheel zoom. A new Session Watchdog waits out a rate limit and types the retry itself — off by default, and careful never to type over you — and GPU terminal rendering is on by default with the corruption actually fixed.

### Added
- One row instead of three. The "⌄ Commands N" strip and the CLAUDE / SHELL / Partner rows are gone; your buttons sit in two fixed bands, Global and Session, after the tools. A band is the scope of what is in it — it cannot be renamed, moved or deleted — and the small mark before each cluster of buttons says where they run (the agent, the partner shell, the browser). Sections are drawn inline inside their band, with a coloured label; a section can still be collapsed to a single chip from its right-click menu. Two terminal lines come back to every session.
- Add is the first thing on the row, and it is a labelled button. Click it to make a new command button; the small arrow beside it offers Add section, Add note, Review N commands (while any need a look) and Manage commands.
- Buttons that do not fit fold into a per-band "N more" pill instead of wrapping under the terminal. Global gives way first, Session last, and a pinned button (right-click → Pin to bar) never folds. The pill opens a list you can type to filter; a button that cannot run in this kind of session sits in it greyed, with the reason, rather than vanishing. If you would rather see more, Settings → Custom Commands has "Two rows, then fold".
- Drag to reorder. Drag a button along its band, drop it on a section label to file it there, or drop it on the other band to change its scope — that last one asks first, and says how many configs a Global button would leave when it becomes Session-only. Keyboard: ←/→ between buttons, Alt+←/→ to move one, Alt+Shift+←/→ to move it across bands (same question), Alt+Enter to run with arguments, Shift+F10 for the menu.
- Every button, tool, section, band and the bar itself has a right-click menu that says what it is and where it runs — the same words as its tooltip. A button's menu offers Run, Run with arguments, Edit, Duplicate, Icon and colour, Pin, Show in (Global / Session), Move to section, Move, Delete. A tool's menu offers its own actions first (Open partner shell; Screenshot settings; Add note / Open notes) and Hide this tool — in this session, or everywhere.
- Buttons look like the tools: an icon and a label. Pick one of forty small glyphs in the dialog or the right-click menu, or keep the default — the first letter of the label on a tint of the button's colour. The colour lives in the icon, never on the button itself, so a full row stays calm. Your existing colours are kept.
- The bar knows its session. A Codex session says "Codex" wherever it used to say "Claude"; on an SSH session the Partner tool and the shell buttons wear a small "this PC" badge, because the partner shell runs on your computer and not on the host — the old bar never said so, and a deploy command meant for the host would have run on your PC. Snap is not drawn on a terminal-only session (it types an English prompt into a shell), and Logs is dimmed, with the reason, where there is no transcript to index.
- The command dialog asks "Where it runs" on every kind of button and answers with the computer and the pane: "On this PC — partner shell", "On build-box — Claude terminal", "From this PC — the browser pane". Where only one answer exists the other chip is shown disabled with the reason. The secret-argument toggle is offered only where the value can actually arrive (a shell on this PC); before, a secret aimed at a remote shell typed a PowerShell reference into bash with nothing behind it. New fields: Icon, Colour, Where it shows (Global — every config / Session — this config only, the bar's own words), and Section with "New section…" created in that band. The preview draws the real button, with its icon, its mark and the exact line it will type. An "Ask Conductor" chip beside the first question opens the help session with it.
- Encrypted notes move from the session header into the bar as one lock with a quiet count — the notes visible to this session (Global plus this config's). Click it for the list: label, colour, scope, when it was added, Edit and Delete, Add note, with notes from other configs folded under one line. The note dialog is in the new look and gains "Where it shows" (Global / Session); content is decrypted only while the dialog is open, exactly as before. The coloured note chips and the lock-plus in the header are gone.
- Settings → Custom Commands, kept small on purpose: how the row behaves (one row, or two rows then fold; show the bar), where hidden tools come back, Snap's colour and auto-delete (moved here from Snap's right-click, which now brings you here), and a plain searchable list of every button with Edit and Delete.
- The Canvas button now says when it is your turn. When the agent marks a render ready, or a round of your notes is waiting on your verdicts, the button turns amber and reads "Review needed", with one number counting every round owed across the session's canvases — click it for the list, newest first. The session tab carries a dot for the same thing. The old pulse is retired: a state that had to be caught mid-animation is now a label you can read any time.
- Agents draft in private. While an agent is still checking its own work it renders invisible drafts that supersede each other in place — nothing pulses, nothing counts, your pane keeps showing the last ready version. Only a version the agent deliberately marks ready surfaces and enters the review queue, so a hand-back is always finished work.
- A canvas note can offer alternatives. When a fix genuinely has more than one defensible answer, the agent renders every option in the new version and the note grows lettered chips — "A · thin rule", "B · no rule". Clicking a chip approves the note AND names the winner; the agent is told, reads your pick, and builds only that one. A plain Approve still works and leaves the choice to the agent. The letters are assigned by the app, never by the agent, and only your own click can record a choice.
- Close a review round on your word. When work has shipped and the notes no longer matter, close the round from the panel — "Accept as built" closes everything without calling any of it approved, and each note can be reopened. The agent can close notes too, but only on your explicit instruction, and it can never mark anything approved: approval stays yours alone. Closed notes keep saying who closed them and from what state.
- X-ray hover on the canvas has three modes, switched in one click in the pane header. On outlines and labels the element under the pointer (the default). Stealth still identifies it — the identity and box are read out in the panel — but draws nothing, so a hover-sensitive design stays undisturbed. Off makes the page behave like a normal browser tab. Plan pages always use Stealth: the flow is the picture, and boxes over it were noise.
- Ctrl+wheel zooms the canvas pane like a browser — over the chrome, the render or the notes panel. The level shows in the header while you are zoomed, and holds for as long as the pane is open.
- A full-screen welcome page walks existing users through the command-bar upgrade the first time they launch this release.

### Changed
- Your existing buttons are reviewed once, never changed. On the first launch after this update each command is checked against the new model, and one that clashes carries a small amber mark: an argument that looks like a token or password (the dialog offers "Make this argument a secret" — one click moves the value to the keychain and puts {secret} in the line); a Global "send a prompt" button when you have terminal-only configs it cannot run in ("Make it Session-only"); a button that sat in a section named "Global" (that section is merged into the Global band); a shell button on an SSH config (its partner shell is on this PC). "Review N commands" in the Add menu walks them; Settings → Custom Commands has a "Needs review" filter. Keep as is dismisses it.
- A never-used bridge that could hand a saved credential's plain-text value to the window has been removed. A credential's value only ever reaches the shell's environment when the shell starts; nothing in the window needed to read it, so nothing in the window can.
- The Saved Configs panel gained two new views beside the existing list (which stays the default, chosen in Settings): Cards, and Find — a search box with auto-complete and category chips, running sessions excluded from its launch list, and a launch-all for a category.
- Loose running sessions in the sidebar now sit under their own "Ungrouped" header instead of floating unlabelled below the groups.
- Every dialog is on the same design language now — the remaining stragglers from the old palette were inventoried and rebuilt, and the tip of the day is a card anchored to its dock row rather than a modal that took the whole screen to say one thing.
- The splash screen states its version, channel and build in clear text, and the "not affiliated" line is retired from the app and the docs.
- Ask Conductor has its own Feature Guide entry now, so the help session is explained in the same place as everything else.
- Session state got tougher again: the file keeps a previous-good mirror beside it, it is written on every exit path rather than only a clean one, and a corrupt saved field can no longer stop a session spawning — the spawn falls back to safe values instead of failing.
- The Session Watchdog arrives in this release: opt-in, off by default, it reads a rate-limit banner, waits out the reset, and types the retry itself — for local Claude sessions only. It watches a RENDERED pane — the same thing you see — not an append-only log, so an in-place redraw cannot pin it on stale text. Before typing it checks the pane: nothing is sent while a permission prompt or picker is open or your own unsubmitted draft is in the input box, and the dim placeholder hints Claude shows in an empty input do not count as a draft, so the retry actually fires when the box is empty. Settings has the switch, the retry message, the attempt cap and the silence alert; the finer tuning lives in your settings file, where an out-of-range value falls back to the default — and the patterns that decide when it may type stay compiled into the app.
- GPU terminal rendering is ON by default now that the shared-cache corruption is actually fixed. If you ever see characters go missing while backgrounds stay, Ctrl+Alt+G saves a diagnostic (event log plus screenshot) worth attaching to a report, and Settings > General > Terminal > GPU rendering falls back to the plain renderer.
- The release process refuses to cut a beta while its milestone still has open issues — the gate that keeps a "done" release from shipping with known work outstanding.
- The browser pane forgets its sign-ins when the session closes. The pane keeps cookies and site data while a session runs; closing the session now wipes that profile, so a site you signed into inside a session does not stay signed in on disk afterwards.
- Five more stores refuse to save over a file they could not read — cloud agents, teams and runs, usage snapshots, vision configuration and window geometry now take the same do-not-overwrite path your configs already had. A failed read pauses saving — and where you did the action, it says so — instead of a later save quietly replacing the file.
- A {secret} in a command line is now checked against where it can actually be delivered safely, and a placement that cannot work refuses to SAVE with the reason — wider than the earlier Windows-only refusal, and it can stop a save you could previously complete. One catch: a secret on a line that also contains a backslash or a backtick is now left as written rather than filled in — a Windows path on the same line is the common case. Rewrite the path with forward slashes.
- The canvas refuses to serve the app's own resources directory as a site root — a designation that would have put your configuration files behind a web origin.
- The tips library was re-read against everything above: tips that described the old bar, the old tip dialog or the canvas pulse are rewritten, and new tips cover the one-row bar, canvas x-ray and zoom, the Session Watchdog and GPU rendering.

### Fixed
- The dashed "global" mark on a button is gone — the band it sits in already says so, and its tooltip, menu and the "more" list repeat it in words. A user section literally named "Global" whose buttons were all Global is dissolved into the Global band on first launch; one with mixed buttons is renamed "Global (yours)" and left alone.
- The full-screen What's New page appears reliably after an update installed while the app was closed — the offline-installer path skipped it in beta.16.
- The "your configuration could not be read" notice is visible even with the sidebar collapsed — it used to live only in the space the collapse removed.
- Windows: tools built for the GUI subsystem (the Slic3r family, Inkscape, some Qt and Git components) could attach to the app's console and bleed their log text over your terminal. When a command button runs one, the app now spots it and offers to run it captured — the output goes to a log pane instead of over your terminal (you can also choose to keep the old behaviour, per button).
- The account strip no longer wraps to two rows when one row would hold every account.
- The model picker offers specific versions again — Opus 4.6 and friends, not only the family aliases.
- Tokenomics: the fallback prices for Opus 4.6 and Haiku 4.5 were wrong and are corrected to the published rates. Where the fallback had applied, historical costs re-price — numbers you saw before this release can change, and the corrected ones are right.
- Security: saved credentials are now bound to the session configuration that spawns them, closing a path where one configuration could receive another's credential. Details in advisory GHSA-49cm-xgg6-7vmw, published alongside this release.

## [2.1.0-beta.16] - 2026-08-21

> The terminal corruption is understood and the setting that causes it is off by default. GPU rendering shares one cache of character images across every open session, so one session rebuilding that cache wipes the text out of all the others, which is why it looked random, why it got worse the more sessions you had, and why resizing the window brought it back. Leave GPU rendering off and you will not see it.

### Added
- The browser is a pane of its own. Every session now has a Browser button beside Snap, Canvas and Logs — it no longer appears only once some command happens to carry a URL, which made the feature invisible until you had already found it. The pane has an address bar (type localhost:5173 or example.com and press Enter), working back and forward, a hard refresh, a home page per saved config, saved favourites behind a star, and a button to open the page in your real browser. Pages load in a sandbox with every permission switched off. A command can still point the browser somewhere — the "watch for a page" toggle and the new "Open a page" kind of button — but that is now a convenience rather than the only door in.
- A third kind of command button: "Open a page". It types nothing into any terminal; clicking it sends the session's browser to the address you gave it. Saved with the same scope, section and colour choices as the other two kinds, and drawn with a small globe so it cannot be mistaken for something that runs.
- A new Session Watchdog can automatically retry a Claude session that hit a usage limit, an overload (the server was busy), or a safeguard stop. It is off by default; turn it on in Settings, where you also set the message it sends and how many times it may try. While it waits it shows an hourglass with a countdown next to the session, and it turns red if it gives up. It only watches local Claude sessions, and a retry is submitted the same way you would type it — it cannot do anything you could not do yourself.
- The Session Watchdog appears in the Conductor services panel alongside the hooks, logging and terminal-integrity monitors. It shows how many sessions it is watching, how many are waiting on a retry, and how many have gone silent — a session whose provider stopped sending output. To stay cheap, it watches the app's own responsiveness and eases off its own checks when the main process is under load, so watching several busy sessions does not itself make the app stutter.
- The Agent Canvas lets you move between your canvases, and remove the ones you are done with. The subject in the pane header is now a picker: it lists every canvas this session has drawn, what each is of, how many versions it holds and what is still outstanding on it, and switching to one is a click. Deleting is there too, next to the thing you are deleting rather than only in the library, and the confirm says what goes — including any notes you wrote and never sent, which are the one thing you cannot get back. Your own canvases sort above everything else in the project, so the list stays readable once you have a few dozen.
- When the agent starts a different subject, the app says so. A canvas holds one thing, so drawing something new files the one you were reviewing and opens a fresh canvas — which is right, because notes anchored to a login screen have no business showing over a checkout flow, but it used to happen in complete silence and take your open notes out of view with it. A line now names what was filed, how many notes went with it, and offers to bring it straight back.
- Ask Conductor has a place of its own. It shipped in 2.0 as a way to launch a Claude session that had read the app documentation, and it worked — but the only way in was a box on one page, and using it left a saved config called "Ask Conductor" sitting in your sidebar next to your real projects, because launching a session was the only mechanism the app had. It now opens as a real session with its own tab and a header saying what it knows, and its pill lives at the BOTTOM of the sidebar, below a divider, apart from your project sessions. No config is created. It is a full interactive session, not a one-shot question, so you can keep talking to it, leave it open, come back to it, and use Past discussions in its header to reopen an earlier conversation.
- The Agent Canvas has a plan mode. Before starting anything large your agent can put the PLAN on the canvas rather than in the chat, and you review it the way you review a mockup — point at a step, write a note on that step, send the lot as one review. Nobody reads a markdown plan; they skim it, say "sounds good", and find out in the diff what step three actually meant. A plan on the canvas has somewhere to point. Every plan has the same six parts so two plans can be compared: the goal, the flow as a diagram rather than a list, a scope fence saying what is deliberately NOT being done, the blast radius of what it reaches and what it leaves alone, any open questions hoisted to the top with a count, and how both of you will know it worked — decided before the work rather than afterwards by whoever is tired. Open questions do not block: the agent starts on the steps that are not waiting and marks the rest. The plan stays up while the work happens, as the thing to check against.
- The multi-account strip along the bottom has a minimal mode. Instead of two or three labelled bars per account it shows the account name and two traffic-light dots — one for usage, one for Fable — with the exact figures on hover. The usage dot follows whichever of your time windows is in the worst shape, because the question the strip answers at a glance is whether anything is about to run out, and an average of a fresh 5h window and an exhausted weekly one answers it wrongly. Green is under 70%, amber to 89%, red at 90% and above: the same points the bars already change colour at, so a dot can never disagree with the bar the same number draws in the other mode. The dots differ in shape as well as colour — a ring, a half-filled disc, a filled disc with a halo — because the pill itself is already tinted with the account colour, and a state told in colour alone would be a second colour language in the same nine pixels. It is off unless you turn it on, in Settings beside the bar toggles, and it obeys the same list: switch Fable off there and its dot goes too. The account name is used only where you have set one; otherwise you get the full email, exactly as before.
- Tips and Ask Conductor can each be switched off by right-clicking them at the bottom of the sidebar. Both are on when you install. Hiding one turns the feature off rather than just tidying the row away — with tips off none is chosen or shown anywhere, and with Ask Conductor off there is no way to start one, though an Ask session you already have open stays open and keeps working. Because the row you dismissed it from is then gone, you are asked to confirm first, and told that Settings → General is the way back.
- Making a command button now starts with one question: what should it do -- run a command in a shell, or send a prompt to Claude? The old dialog had a single "Prompt" box that was a shell line for the partner terminal and an English sentence for Claude, with a placeholder that only fitted one of them. Answering first changes what the fields ask for, the wording around them, and which row the button will live in. On a terminal-only session the Claude option is not offered, because there is no Claude to send to, and you are asked which shell instead.
- A command button can now carry a secret argument -- a token, a key, a password -- without it ever touching your shell history. A button types its text into a running shell, and the shell records every submitted line to disk, so a secret typed as an argument was there in plaintext for good. Mark one argument as secret and the value goes to the OS keychain, exactly as a terminal config's secret argument already does; it is handed to the shell as an environment variable when the shell starts, and the button types a reference to it instead of the value. Write {secret} where the value belongs, e.g. -Token {secret}. One honest limit: a shell that was already open when you saved the secret does not have it yet -- restart that shell.
- The command dialog shows you the button and the exact text it will type, as you fill it in. The preview is produced by the same rule the bar itself uses to put the command and its arguments together, so what you see is what gets typed, down to the Enter at the end -- and if the button also watches for a page, it says which one.

### Changed
- The Canvas button now counts reviews across every canvas the session owns, not just the one on screen. A session can author many canvases and show one; the pane's own count was honest about that one and blind to the rest, and from the terminal the rest is exactly what you cannot see. The pill on the button is now the session-wide total, it appears from one when any of it is on a canvas you are not looking at, and its tooltip splits the number — so many here, so many elsewhere — and says when a canvas could not be read rather than calling it clear. Inside the pane a muted "+N elsewhere" sits beside this canvas's count and points at the subject picker, where each canvas is listed with its own.
- The saved-configs list looks like something laid on top of the sidebar rather than wedged into it. It was a lighter grey rectangle spanning the full width with square corners, which read as a slab dropped over the black — the one thing a floating menu should not look like. It is now inset from both edges so the sidebar shows down each side, fully rounded, lifted on a real shadow with a faint blue rim, and a small notch points back at the header it came from. Nothing about how it works has changed.
- The services panel is easier to manage: each service now has its own Restart button, so the watchdog (or any service) can be restarted on its own rather than through a single hooks-only control. And how long a watched session may go without output before it is flagged as silent is now a setting, in seconds, with 0 to turn silence detection off.
- Updating on the beta channel no longer walks you through the whole twelve-page setup flow again. Every beta build re-ran the lot so testers would see the current pages, which is a lot of clicking to deliver what is usually a single page of notes. A beta update now takes the same route as any other: what is new, then only the pages a release genuinely added, marked as new so it is clear why you are being shown them. The full flow is still there on demand from the Feature Guide, and still runs by itself when a release adds pages that everyone needs to see.
- The usage meters tell you when they are still waiting. The status line is produced by a separate background process, so on a freshly opened session it can trail the terminal by several seconds — and until now the meters simply were not there, which looks identical to them being broken. They now appear straight away as empty bars with a slow shimmer, and fill in when the first reading arrives. Nothing is invented in the meantime: there is no colour and no percentage until there is a real number. If you have the status line switched off, nothing changes.
- GPU rendering for terminals is OFF by default and marked experimental in Settings, and it is opt-in rather than opt-out, so if you have never touched the setting you get the plain renderer, which keeps no shared cache and cannot show this fault. Text is drawn by the normal font engine instead, so it may look very slightly different. A first attempt at repairing the GPU path was made and did not hold: telling the other sessions to redraw is not enough on its own, because a terminal skips any character cell whose contents have not changed and so redraws against the emptied cache anyway. That work continues. Turning it on is one checkbox, and Settings explains what you are trading for the speed.
- It is now obvious how to get back to your terminal. Opening the Agent Canvas replaces the terminal, but its button still said "Canvas" once it was open, so the only hint it was a toggle at all was a faint tint on one button among five identical ones — the words that explained it lived in a tooltip you had to already suspect in order to hover. Canvas now says "Terminal" with a back arrow while it is open, and is tinted in its own colour so leaving the terminal is visible at a glance. The webview button behaves the same way.
- The partner terminal now says that is what it is. It is the one pane that looks exactly like the thing it replaced — another terminal — so you could switch to it, see a shell prompt, and carry on believing you were still talking to Claude. It now opens under a slim strip naming it as a plain shell, with a "Back to Claude" button in the strip itself, so the way out is where you are already looking rather than only up in the command bar. Its toggle is highlighted while you are in it, which it never was before.
- On the last onboarding step, "Skip to the app" now sits under "Take the tour" on the right, instead of being stranded at the far left of the footer where it read as an unrelated control rather than the alternative to taking the tour.
- The canvas library now shows the canvases for the project you are in, rather than every canvas on the machine. Which project a canvas belongs to is resolved by the app itself rather than taken from the page asking, and anything with no project recorded still appears, so nothing becomes unreachable.
- That same strip is much quieter. Every account repeated "5h:", "Weekly:" and "Fable:" with a percentage after each, so with several accounts the words and numbers crowded out the coloured bars you actually read at a glance. The labels are now short codes, the percentages have moved into the tooltip on each bar, and the bars themselves are unchanged. Opening the "+N" list still shows full labels and exact figures, so the strip is for glancing and the list is for reading.
- Reviews come back as the rounds you sent. The notes panel used to flatten every open note from every review into one list, so a review you sent as a unit returned as loose items, a round the agent had finished looked no different from one nobody had touched, and this morning's note sat between two from ten minutes ago. Notes are now grouped under their review, newest first, each saying whether it is waiting on you, waiting on the agent, or closed — and when the agent has finished a whole round you can approve it in one action instead of note by note.
- Your agent now knows when you are mid-review. It could not tell before, so it would render again over notes you were halfway through writing, and the thing you were marking up was stale before you finished. The canvas tools now report how many unsubmitted notes you have and which reviews are still open, at the moment the agent acts, so it hands back instead of carrying on. Nothing is typed into your session to do it.
- The Agent Canvas says which canvas you are looking at. A canvas holds one subject, and a session builds up as many as you ask for, so the pane needed to name the one it is showing — it said "Agent Canvas" and left you to work the rest out from the version number. It now leads with the subject the agent gave it: "Checkout flow", "Title bar logo placement". The name was stored, and handed to the window, and then dropped one line before anything could draw it.
- You can see what is still owed on a canvas without opening it. A review stays open from the moment you send it until every note in it has your verdict, and until now the only way to find out was to open the pane and read the list. The canvas pane header now says how many are open, and the Canvas button in the command bar carries the number once there are two or more, so you can see it from the terminal. It sits beside the label rather than in the corner, because the corner already means "the agent just drew something new" — a badge that means two things is worse than no badge.
- The saved config the old version left in your sidebar is cleared away on the first launch after updating. Asking for help used to create one called "Ask Conductor" pointing at the app's own documentation folder, filed next to your real projects, because launching a session was the only thing the app could do. It is removed once, and only if it still matches exactly what the app itself wrote: if you renamed it, it is yours now and it stays.
- Your question now arrives already asked. Typing one into the Feature Guide used to copy it to the clipboard and leave you to paste it once the session had started, which is a strange thing to ask of a help feature. The session now opens with the question submitted. The text travels in the environment the session is launched with rather than on the command line, so nothing in it is ever parsed as a command, whatever you type.
- There are three ways into it and they all land in the same place: the docked pill at the foot of the sidebar, the Feature Guide, and Discuss on any tip — which hands the tip straight over, so a card written months ago becomes an answer about the version you are actually running. If it is already open, every one of them takes you to it rather than starting a second one. A fourth was tried, a button in the footer beside the version, and removed before release: two controls for the same thing in the same corner of the window read as two different things, and only the pill can tell you whether a session is already open.
- It is an expert on Claude Code as well as on the Conductor. It used to be told to refuse anything the app documentation did not cover, which meant an ordinary question about hooks, slash commands, MCP or permissions got a "the docs do not cover it". It now answers Claude Code questions properly, checks the official documentation when it is unsure, and is explicit about which of the two you are asking about — usually the thing you actually needed to know. It still cannot see your code, and now says so instead of guessing.
- Ask the Conductor now knows about problems as well as features. Its documentation had no notion of a known issue, so the one question people are actually asking — why a terminal keeps going blank — got a "the docs do not cover it". It now carries a known-issues section describing the symptom, what causes it and the exact setting to change, and every future release is required to add one for anything shipping with a live workaround.
- A canvas now says whether you are looking at a mockup, a plan or the live site, in its own colour, so you can tell from across the pane which kind of thing you are annotating — the notes you write on a picture of a screen and on a commitment about work are different in kind. The word "mode" was already taken in that pane by the drawing modes, so the thing you actually think of as the mode was previously only a small grey word beside the version number.
- The tip of the day has moved to the bottom of the sidebar, under Ask Conductor, and now shows you the tip instead of offering one. It used to be a small pill in the header of whichever session was in front, which meant it moved about as you switched sessions, competed for room with the account and notes controls, and had space for an icon and a few words. In the sidebar it is always in the same place and wide enough to carry the tip itself, plus a count of how many you have not been shown yet. It sits under Ask Conductor because both are the app talking to you rather than your work, and it is in its own colour so the two read as a pair rather than as the same button twice.
- The tips have been rewritten for what the app actually does now. The library had not had a proper pass since June, so it could tell you about notes and command sections while having nothing at all to say about the Agent Canvas, plan mode, Ask Conductor, the sidebar dock the tips themselves now live in, pages opening as tabs, remote sessions that survive a dropped connection, Codex, running more than one account, or the Feature Guide. Eleven tips cover those. They also retire themselves properly: opening the canvas, saving a Codex config and moving a session to another account are now recorded, so a tip stops introducing a feature once you have found it — and the plan-mode tip waits until you have opened a canvas at all, because it is meaningless before then.
- GPU terminal rendering now only ever runs in the terminal you are looking at. Sessions stay loaded in the background so switching to one is instant, and every one of them used to hold its own GPU drawing context -- which runs into two hard limits at once. A browser engine allows about sixteen of those contexts and takes the oldest away when you ask for a seventeenth, and that taking-away arrives as the same failure a crashed graphics driver would; separately, all of them share ONE cache of drawn characters, so any session rebuilding that cache could blank the text in the others. Both problems are the same problem -- more than one context -- and there is now never more than one. A terminal you cannot see draws with it released, and takes it again when you switch back, which costs a repaint that tab was going to do anyway. GPU rendering is still off by default while this is measured on real hardware.
- The command bar now tells you where a button runs. A command could be targeted at Claude, at your partner shell, or at "Any" -- and "Any" was the default. An "Any" button sat in the Claude row but ran in whichever pane happened to be open at the moment you clicked it, so a button under the Claude mark could execute a shell line, and which it did depended on something invisible. "Any" is gone: a button lives in the row it runs in. Existing ones move to the Claude row, which is where they were already filed and where they landed most of the time, and any that belong in the shell are one drag away.
- Both command rows are now always there when a session has a partner shell, and each says which pane it is. The shell row used to appear the moment you created your first command for it and disappear when you deleted the last, so the bar changed height under the pointer -- and if you had never made one, nothing on screen suggested the row could exist.
- A command that belongs to every config now says so, with a small dashed "global" mark. Global commands and this-config commands sat side by side looking identical, so editing or deleting one could reach every config you own with nothing warning you first.
- The command dialog explains two things it never did. Arguments are appended to your command separated by spaces and nothing is quoted for you, so an argument containing a space arrives as two -- the chips implied more structure than there is. And you can Ctrl+click any command button to change its arguments for a single run without editing the command, which was a real feature taught only by a tip you may never have been shown.

### Fixed
- Security: the one call that loads your configuration into the window was also handing it the token that authenticates the app's local Conductor tool server, and the legacy SSH credential store, and any registered configuration file could be saved back from the window. A compromised window could have read that token (which unlocks the tool server, including running script in the embedded browser) or planted its own. The window now receives only the files it uses and can only save those; the code in the app that needs the token still reads it directly. Fixed in this release; 2.0.0-rc.1 through 2.1.0-beta.15 are affected. Advisory GHSA-m8p2-cf72-7p35: it requires a compromise of the app's own window first.
- On Windows, a secret argument — for a terminal config or a command button — that PowerShell cannot hand to a command intact is now refused when you type it, with the reason under the field, instead of being saved and then silently corrupting the command line. The app starts Windows PowerShell 5.1, which rebuilds a command's arguments into one line and never escapes a double quote inside a value; a value containing one, or ending in a backslash, or (for tools installed by npm) containing & | ^ < > %, would arrive split, truncated, or in the worst case re-parsed by cmd.exe. The app cannot rewrite a secret, so it says no up front. Secrets without those characters are unaffected; macOS and Linux are unaffected because the reference there is quoted.
- Three more ways a configuration the app could not READ was being WRITTEN over are closed. The earlier fix stopped the app saving defaults when loading your config failed outright; it did not see the quieter failures. If the folder holding your configuration could not be reached when the app started — a network drive not mounted yet, a USB stick not plugged in — the app treated that as a brand-new install and, once the folder came back, wrote default settings over yours. If a single file could not be read or did not parse, it was treated as if it had never existed, and the first save replaced it. And one store, the Agent Library, saved straight to disk and never checked the "do not write" latch at all. All three now take the same path: saving is paused, the notice names the file it could not read, and you choose whether to start fresh. Separately, a damaged usage-tracking file could make the app open to an error page on every launch; it now opens normally and forgets what it could not read. And the saved-sessions file is now under the same rule: a launch that could not read it — a scanner holding the file for a moment, a permissions hiccup — no longer saves an empty session list over it when you close, and a file that does not parse is moved aside rather than destroyed.
- Light mode now reaches SSH and Codex sessions. The app tells a newly launched Claude which way the terminal is lit (light or dark) so Claude picks the matching theme at startup — but only the local Claude path ever received that signal, so a session over SSH, or a Codex session, launched while the app was in light mode came up with Claude's dark theme and black message blocks on a light terminal. The same signal now rides the SSH launch line (quoted for the remote shell, and through the tmux wrap) and the Codex environment. Dark mode is unchanged.
- Pressing any command button while reading a page in the browser no longer yanks the browser back to the watched URL. The re-check of a watched page still runs and still tints the Browser button; it only points the pane at the page when the pane is showing nothing yet.
- The smaller grey text throughout the sidebar is readable. Session status, group headings, config counts and the Ask Conductor subtitle were all drawn in a grey that measured between 3.2 and 4.3 against a minimum of 4.5 — failing on every surface it appeared on, not just the marginal ones. It has been lightened in dark mode and darkened in light mode to clear the minimum everywhere, and the app now measures this for itself so it cannot drift back.
- A long stretch of work no longer quietly disconnects an agent from the app's own tools. The connection the app keeps open for the Agent Canvas and Vision carried no traffic at all between tool calls, so an agent that spent an hour building, testing or running a job came back to "transport session not found" — the connection had been dropped for being idle and rebuilt underneath it, and the next call was addressed to one that no longer existed. Nothing had crashed, which is why it was hard to see. The connection now sends a heartbeat every 30 seconds, so it stays open through however long the agent is busy elsewhere.
- GPU rendering no longer blanks the text in your other terminals, and the repair this time addresses the actual cause. Drawing terminals on the GPU keeps ONE cache of character images for the whole app, so when any session rebuilds that cache the others are left drawing from an empty one. The previous attempt told those other sessions to redraw, which sounds right and is exactly what made them go blank: a terminal skips any part of the screen it believes has not changed, so it redrew the same characters against the now-empty cache. Each affected session now discards its own idea of what is on screen FIRST and then redraws, which is what a window resize was doing all along. A session that was not on screen at the time catches up the moment you switch to it, so one missed moment no longer leaves a terminal blank until you resize it. GPU rendering is still off by default and still marked experimental — a second, separate limit (the browser engine allows only 16 GPU canvases per window) has to be dealt with before it can be on for everyone.
- What is new in a release is shown on the full-screen page, never again as a wall of release notes in a small box. The full-screen format existed and was meant to be what you saw; a modal was still wired up underneath it for one case — a version change where the app decided not to run the tour — and that case turned out to be almost every case, for a reason nothing on screen could reveal. Notes for a release are written before the version number is stamped, so any build between two releases believed it was one release further ahead than it really was, took the "no tour" path every launch, and opened the box. There is now one surface. If you have already been through setup you get the notes page and nothing else; if a release actually added something you need to set up, that page follows, badged as new.
- The app no longer records you as having seen a version you have never run. It stamped the newest version mentioned in the release notes rather than the version in front of you, which on any build in between put a number in your settings that had not shipped yet — and when it did ship, the app compared the two, decided you had already read them, and showed you nothing at all. It now records the version you actually ran. If your copy already holds one of these stamps it corrects itself on the next launch.
- One thing at a time on launch. Release notes, the "restore your sessions?" prompt and the Sentinel findings panel could all paint at once, over each other, on the first launch after an update — three decisions stacked in one frame with no way to tell which was on top. The app has had a queue for first-launch screens for a while, but those last two were never in it: the resume prompt only knew to stand aside for the setup tour, and the findings panel stood aside for nothing. Both are in the queue now, and the panel keeps whatever it found and shows it once the rest have cleared.
- Files the app copies into your resources folder are now locked to your own account on Windows. The one-time backup of your Claude login, and the folder the Ask Conductor session reads its instructions from, were created with whatever permissions the folder you picked happened to hand down — and a folder you choose yourself, especially on a second drive, usually grants read access to every account on the machine. Both now get the owner-only lock the app already applied to its other credential folders, and the instructions folder refuses to be redirected through a link planted in its place. If you share this machine with another account, update; and if you want to be thorough, sign out and back in afterwards so the stored token is replaced.
- A question typed into Ask Conductor while its session is still starting is asked, not run. A terminal exists for a moment before the thing it is going to run has started, and anything sent in that gap went to the bare shell instead — so a question arriving in that window was executed as a command rather than asked of Claude. Input is now held until the session is actually running, then delivered. It applies to every session, not just Ask Conductor: anything you send while one is starting now waits for it rather than landing in the shell underneath.
- The multi-account strip along the bottom no longer gets cut in half. With several accounts signed in and a narrower window, the row was wider than the space between the version label and the disclaimer, and the overflow was clipped — so the first account was sliced down the middle and looked like a rendering fault. Accounts now wrap onto another line and the bar grows to fit them instead.
- The cause of terminals losing their text while other sessions run is now understood, and it was not what months of fixes assumed. Drawing terminals on the GPU keeps one shared cache of character images for the WHOLE app, not one per terminal, so whenever any session rebuilds that cache, every OTHER open session keeps its background colours and loses its characters until you resize, scroll or switch to it. That is why it struck at random, why more sessions made it worse, and why a window resize always cured it. Every previous fix treated the cache as going stale inside a single terminal and tried to refresh more often, which quietly made things worse: the refresh was the thing doing the damage. GPU rendering is off by default, so you are not exposed to this unless you turn it on.
- Onboarding no longer presents an account you have switched off as though it were live. If you have set an account inactive in Settings, it now carries an Inactive badge on the accounts step, with the row dimmed and a line explaining what that means — shown only if you actually have one. Before, it was listed identically to every other account, with nothing on the screen suggesting the idea of an inactive account existed at all.
- The saved-configs panel uses the space it has. It capped itself at a fixed fraction of the window height, so with a couple of dozen configs the list was cut off partway down a row while empty sidebar sat underneath it. It now measures what is actually free below it, keeping room for your sessions, and the list fills whatever height the panel gets.
- The Agent Canvas library can open your canvases again. Every row refused with "that canvas could not be opened here — it may belong to a session that is still running", on a list showing your own work from the session you were sitting in. A session keeps one canvas active but can author many, because showing a new subject files the previous one; the check that stops a session taking someone else's canvas ran before the check for "this one is already mine", so once a session had drawn anything it could never reopen any of its own. Switching between your own canvases moves no ownership and is now simply allowed. The guard against taking another live session's canvas is unchanged, and is tested by reverting it.
- The account usage strip along the bottom was drawing each account in a near-white outline with no fill. It asked for a colour that does not exist, and a stray custom property makes the whole rule invalid, so the border quietly fell back to the text colour and the background was dropped altogether. Each account now carries a soft rim and tint in its OWN identity colour — and only that: the separate coloured dot is gone, because the rim, the fill and the dot were three ways of saying the same thing and the dot was the one costing width in the tightest bar in the app. The tint is a little softer too, so the accounts frame the meters instead of competing with them. The expanded "+N" list keeps its dots, where they are the only identity marking there is.
- When the canvas refuses a render for being in the wrong folder it now says which folders would have worked, including the isolated worktree, instead of only restating the rule. Two separate agent sessions lost time to that message in one day: one wrote its mockup to a scratch folder the canvas will never serve, and the message it got back gave it nothing to correct.
- Sessions on a secondary account now load your user-scope CLAUDE.md. A session launched under an account reads its global instructions from that account's own home, and the app never placed your ~/.claude/CLAUDE.md there — so unless the folder you opened happened to carry its own project CLAUDE.md, the session ran with none of your standing instructions, silently. Each account's home now gets a copy of your shared ~/.claude/CLAUDE.md, plus an optional per-account CLAUDE.overlay.md concatenated after it, refreshed on every launch so edits to the shared file always take. It is written safely: some setups had these as hardlinks back to the real file, where a normal save would have written through and corrupted it for every account, so the app breaks the link before writing.
- A tip now counts as seen when you have actually seen it. One was chosen about two seconds after launch and marked as shown at that moment, whether or not anything ever drew it — and a tip marked shown does not come back for a week. So if you launched onto the Tokenomics tab, or with the sidebar collapsed, that tip was spent without a pixel of it reaching the screen, and the next one would go the same way the next day. It is now marked when the row is actually on screen. Nothing else changed, but it means the tips you have "already been shown" are the ones you were really shown, and the count of new ones beside the tip row is telling the truth.
- Tips stop explaining features you already use. Several of them are meant to switch to a shorter "you have found this" note once you have used the thing they point at — effort levels, SSH sessions, customising the status line, editing a command's arguments with Ctrl+click, the Copilot credit meter, running an agent team. Nothing in the app ever recorded those six as used, so the switch never happened and the tips carried on introducing you to features you had been using for months. Each is now recorded at the moment you use it. There is also a check that fails the build if a tip is ever again gated on something the app does not record.
- Usage tracking no longer keeps rows for features that no longer exist. The file the tips system uses to remember what you have tried accumulated entries from removed features, which made it misleading to anyone reading it. Dead rows are now dropped on startup — worked out from what the app can actually record rather than from a hand-written list, so it stays correct as features come and go.
- The usage figures you last saw for an account now survive closing the app. They were already kept for the case where a refresh cannot complete — a lapsed token, a rate-limit burst, a network blip — so the account card shows real figures marked as out of date rather than going blank. But they were only held in memory and thrown away on exit, which meant the moment they were most wanted, reopening the app and choosing an account before any session has run, was the one moment they were never there. They are now written down, along with when they were taken, so the account picker can show you where each account stood as of the last time it was read. Nothing is shown until at least one reading has been taken and saved, so on a brand-new install you will start seeing this from the second time you open the app.
- Codex usage figures were undercounting by roughly half, and this release corrects them — so your Codex totals will go UP, not because you spent more but because the app was counting less than you did. A Codex session that spawns a subagent writes the subagent's turns to their own file, but the app filed those turns under the PARENT session, where their numbering collided with the parent's own turns and the duplicates were silently dropped — measured at 647 of 1312 turns lost on a real sample, 49.3%. Subagent turns are now kept under their own session, so nothing collides. Because the correction changes how past turns are identified, the app re-reads your Codex history once on the next launch and the figures rise to what was actually spent; that takes a moment on first run. Claude figures are unaffected and unchanged.
- The question asking whether you really want to hide tips or Ask Conductor now appears over the window, not squeezed into the sidebar. It was drawn inside the sidebar rail it was launched from, so it came out as a narrow column barely wider than the button you right-clicked, with its own title wrapped over two lines. Every other dialog in the app centres itself over the window and this one now does too.
- A launch that cannot read your configuration no longer overwrites it. If one config file was damaged -- a half-finished write, an edit by hand -- the app started on defaults, which is right, and then SAVED those defaults: your custom commands replaced with an empty list and your settings with a fresh set, on a launch where nothing was wrong with either of them. Nothing warned you, because from the inside a file it cannot read looks identical to a file you never had. Three things changed. It no longer trips over an unreadable entry in the first place, and leaves anything it cannot understand exactly as it found it instead of rewriting it. If the read fails anyway, saving is paused for that launch, so quitting loses nothing and everything is still on disk as it was. And it now says so on screen, with the option to start fresh anyway if you would rather have a working app than the config you cannot load.
- The app has stopped rewriting your commands file on every launch. A one-time migration from an old command format reported that it had changed something whenever it ran, whether or not it had, so the file was rewritten with identical contents every time you started up. Harmless in itself -- but it was also the mechanism by which a failed launch wrote an empty list over it.
- A question asked of Ask Conductor after its session has ended now reopens it and asks, instead of vanishing. A session stays in your tab strip after the process inside it exits -- it shows [Process exited] and otherwise looks exactly like a live one -- so asking again from the Feature Guide or from Discuss on a tip handed the question to something that was no longer listening. The box you typed it into was cleared, you were taken to the tab, and nothing happened there: the question was not delayed, it was gone. Ask Conductor now notices that its session has ended and starts it again in the same tab, with your question delivered the moment it comes up. The sidebar also stops showing an ended session as running.
- When your agent starts a new subject on the canvas, what it is told about the canvas it just filed is now something it can act on. It used to be handed the reference numbers of the reviews still open on that filed canvas -- but those numbers restart on every canvas, and the tool the agent uses to read a review only ever looks at the one currently open. So the agent either got told the canvas has no reviews at all, contradicting what it had just been told, or -- when the numbers happened to line up -- was shown a DIFFERENT canvas's notes as though they were the right ones, and could then mark those notes as handled. It is now told how many reviews are still open and that they are on the filed canvas, which you reopen from the library. The same reply also stops calling it a new canvas when your agent has simply gone back to a subject it started earlier.
- "Launch webview on completion" has been renamed to say what it does: it watches for a page and opens the browser when it responds. The poll starts when the command is SENT, not when it finishes, which is the whole point -- it is waiting for a server that is still starting up.

## [2.1.0-beta.15] - 2026-08-19

> The terminal stops going unreadable during long output and switching between sessions repaints them clean; Tokenomics stops sitting on "Indexing usage data" forever and counts Codex spend correctly; every page — Tokenomics, Settings, the new Feature Guide — now opens as a tab beside your sessions instead of taking over the window; the Agent Canvas gets a library, keeps subjects apart, and can be deleted safely; What's New and the first-run tour know which version you came from, and What's New is readable whenever you want it; and the README finally describes, and shows, the app that ships.

### Added
- Tokenomics, Logs, Memory, Insights, Settings, Account, the Agent Hub, Conductor MCP and the Feature Guide now open as tabs in the same strip as your sessions, and behave the way tabs should: several can be open at once, each closes with its own button, and one you leave alone stays where you left it — go to a session and come back and you are still at the same place on the page, with whatever you had scrolled to or typed in still there. Before, a page took over the whole main area, only one could be open at a time, and reaching a session meant losing it. Clicking an icon in the nav rail opens its page, or jumps to it if it is already open.
- Help is now a Feature Guide page rather than a floating panel that covered whatever was underneath it. It opens as its own tab, with a card for every feature — a screenshot, what it does, what is worth knowing, how to open it and a tip — gathered into Getting started, Productivity, Integrations, Admin & data and Tips & shortcuts, alongside the full reference text. One search box covers the features and the reference together. Ask the Conductor is still on the overview: it launches a real Claude session that has already read the app documentation, so you can ask about the app inside the app.
- The Agent Canvas has a library: every canvas on this machine, newest first, with what it is of, the project it came from and how many versions it holds — and each can be deleted, which nothing could do before. Deleting was reviewed hard: it takes an id and never a path, is confined to the canvas store, and refuses to follow a link planted inside a canvas folder on the runtime the app actually ships. A locked file no longer leaves a half-deleted canvas that reports either success or failure untruthfully.
- A canvas now holds one subject. Claude names what it is showing on every render — "Title bar logo placement", "Checkout flow" — so re-rendering the same subject adds a version, and rendering a different one files the current canvas and starts fresh. That stops the panel showing "open notes from earlier reviews" that belong to something else entirely, anchored to elements that are not on the page. Coming back to a filed subject reopens it with its versions and its notes; a restart reopens the one you were last working on; and it works in every script, not only English.
- What's New and the first-run tour now decide what to show from the version you came from, not just whether the version changed. A fresh install gets the tour and no release notes; an upgrade across a release line — 2.0 to 2.1 — gets everything new since 2.0 and walks the tour again; a move within a line gets the notes only. The notes cover every release you missed rather than the newest one, the tour's upgrade page finally describes 2.1 instead of 2.0, and the release-notes surface that had been silently missing for anyone updating within a stable line is back.
- When you approve a canvas review in chat rather than in the pane — "C is fine", "option B" — the notes no longer sit open forever. Claude can now mark the notes it acted on as addressed; they stay in the pane's checklist with an "addressed" chip until you approve or re-annotate them, because the verdict is still yours. Claude never approves on your behalf.

### Changed
- The usage page no longer tells you it has finished while it is still reading. Because large files are now read in pieces, a sweep can end with most of your spend still to come, and that was being presented as the final figure. It now waits until everything it can read has been read — and if something could not be read at all, it says so on the page and shows you the rest rather than hiding behind a spinner forever.
- What changed in each release is now readable whenever you want it, not only in the window that appears once after an update. The Feature Guide has a What's New section holding the whole release history, newest first. Both surfaces render the same notes, so they cannot drift apart.
- The tab shortcuts now cover the whole strip. Ctrl+Tab and Ctrl+Shift+Tab cycle through sessions and open pages together instead of stopping at the last session, Ctrl+1 to Ctrl+9 jump to the nth tab whatever kind it is, and Ctrl+W closes the page tab you are on — before, it only ever closed a session.
- After you finish a canvas review and submit, the pane hands back to the terminal on its own, and a mode badge says whether you are looking at a mockup or the real built site.
- Every session card now shows its type in one place: a Claude, Codex or terminal icon in the top-right cluster, immediately left of the effort pill. Before, a Claude Code session had no icon at all while Codex and terminal sessions had one after the name and SSH had a text badge in the same spot. SSH and SSH+tmux stay as separate badges next to it. Codex is purple now (green was tmux's colour) and the terminal icon is a prompt with a block cursor rather than code brackets.
- Saved configs that are not in a section or group are now divided from the ones that are, so they stop reading as the tail of the last group — and they are the only rows you can drag to reorder, since a drag between grouped rows changed nothing you could see.
- The brand mark now sits beside the app name in the title bar rather than stranded at the far edge with the sidebar button between them.
- The README was rewritten against what the app actually does. Download names, notarisation, the permissions description, the outbound-traffic list, the engine versions and several described-but-never-built features were all wrong; the 2.1 line — remote sessions that survive a dropped link, the Agent Canvas, in-app sign-in, Insights — was absent. It now opens on a banner and carries seven moving screenshots of the running app — sessions, the Agent Canvas, Tokenomics, Logs, Memory and Insights — all captured against an invented workspace, so nothing real is on show.

### Fixed
- The terminal no longer STAYS unreadable during a long stream of output, with the mouse wheel the only thing that clears it. Characters going missing or breaking up is the glyph atlas needing a rebuild, and a wheel was doing that by hand; it now happens on its own, so the text repairs itself within a few seconds instead of sitting there until you scroll. The font atlas is now rebuilt in the pauses between output, and — because a build log or a long Claude Code response never pauses — also after at most five seconds of staleness. Switching to a session repaints it as you arrive, which is the moment you are about to read it and the one moment a rebuild cannot be seen; a session left streaming in the background is the likeliest to have gone stale unseen. GPU rendering can also be switched off entirely in Settings for anyone whose driver misbehaves.
- Tokenomics no longer sits on "Indexing usage data" and never finish. Codex keeps its sessions in files that reach 2.5 GB, and they were being read whole — which either took tens of seconds each or hit a hard limit in Node and threw, and the error was swallowed without recording how far it had got, so every sweep started the same file again and never reached the end of the list. One machine sat like that for nine hours over a database that had been complete since July. Those files are now read a piece at a time, skipping the megabytes of tool output without decoding them, and each piece is recorded so the next pass carries on. A sweep of an 80 GB folder went from not finishing to about half a minute.
- Codex spend is counted correctly. Three separate faults were adding up: quitting while indexing counted some turns a second time, permanently and cumulatively, because the record of what had been read was written separately from the rows themselves; about a fifth of turns were priced at nothing, because a session announces its model once at the top of the file and anything read after that point had no model to price against; and a session whose opening line grew past a size limit was dropped in its entirety, silently, with nothing to say it had happened. That limit was already three-quarters used on a real machine and grows with every MCP server you add.
- The title bar tints to the service status again when Claude Code or claude.ai reports a problem. It had quietly stopped in June — the tint had become invalid CSS and the bar was falling to transparent, which is the "colour shifts when a chip leaves green" that was reported.
- Saved-config labels in the sidebar are no longer truncated against invisible hover buttons.

## [2.1.0-beta.14] - 2026-08-18

> Fixes severe terminal flashing and unreadable, broken text introduced in 2.1.0-beta.13. If you are on beta.13, update.

### Fixed
- The terminal no longer flashes constantly and drops most of its text while Claude is working. A repaint added in 2.1.0-beta.13 to clear leftover "ghost" characters was rebuilding the entire font atlas on every burst of output — and because Claude Code draws in the normal scrollback, that ran for the whole life of every session, so characters were being redrawn faster than they could be prepared. The repaint now rebuilds the font atlas only when scrolling, which is where the ghosting actually comes from, and does the cheap redraw everywhere else. 2.1.0-beta.13 is the only affected release.

## [2.1.0-beta.13] - 2026-08-18

> Remote sessions survive a dropped connection: SSH sessions now run inside tmux on the remote, so closing the lid, losing wifi or switching networks no longer kills the work — reconnecting picks it back up where it was. Signing in to claude.ai now happens inside the app, which is what finally gets past Cloudflare's "verify you are human" loop.

### Added
- SSH sessions can now survive a dropped connection. The remote session runs inside tmux, so a closed lid, lost wifi, a network switch or a VPN drop no longer ends it — Claude keeps working on the remote, and reconnecting attaches to the same session with your conversation and scrollback intact. If the remote has no tmux, the app can fetch a verified copy for it, or push one down the existing connection when the remote has no internet access of its own; where none of that is possible it falls back to an ordinary session and resumes your conversation on reconnect instead. A "Detachable" switch on the session controls the whole thing, and the session header says plainly whether this session is persistent or not.
- Closing a persistent remote session now asks what you meant: leave it running on the remote and just close the tab here, or end it properly. Quitting the app leaves persistent sessions running rather than killing them, and the session header shows which remote account the session is signed in as.

### Changed
- Sessions now show connection pills for Claude Code and claude.ai at a glance, the account strip along the bottom separates accounts from services, and the launcher shows which account you last used. Signing in to an account is offered only where it can actually apply.
- Settings now look like one surface: every tab shares the same card, input and accent styling, and the GitHub tab no longer sits on a slightly different black. Both light and dark themes were brought in line.
- The updater will keep finding releases through the repository rename that is coming, by checking the new location first and falling back to the current one. Nothing changes for you now; this is here so the rename cannot strand anyone on an old version.

### Fixed
- Signing in to claude.ai for an account now happens in a window inside the app rather than your system browser. That is the fix for the "verify you are human" loop that could never be completed: the previous sign-in ran with a debugging port open, which claude.ai flags. Accounts using a company or Google sign-in still open the system browser, as those providers require.
- Fixed a fault that could make an account's shared folders — projects, memory, agents, skills — point at themselves, which made memory and project history unreadable for that account until repaired. The app now refuses to create such a link and repairs any it finds. Nothing was lost in that state: it was a broken shortcut, not a broken store.
- The terminal no longer leaves stale "ghost" characters painted over the screen when output arrives while you are scrolled to the bottom. The previous fix only covered output that arrived while you were scrolled up.
- The Agent Canvas now serves the working copy the app actually gave the session, so a page built in a session's own worktree can be previewed instead of having to be pasted in.

## [2.1.0-beta.12] - 2026-08-17

> A stability-and-hardening release: stale glyphs left on the terminal after scrolling are cleared, the attention pulse now covers blocked sub-agent and elicitation prompts, the model and effort pill stops flickering to a sub-agent's value, and the SSH connection's argument handling is hardened.

### Changed
- The attention pulse that marks a session as needing you now also fires when a sub-agent is blocked waiting for input and when Claude opens an elicitation dialog, not only on the top-level permission prompt. A background session whose sub-agent was quietly waiting could previously look idle when it actually needed you.

### Fixed
- The terminal no longer leaves stale "ghost" characters painted over the screen. When output streamed while you were scrolled up, the GPU renderer could freeze a fragment of recent text over the live rows until the window was resized; the app now reproduces that full repaint itself on the conditions that trigger it, throttled so a firehose of output costs at most a few repaints a second, and only when the GPU renderer is actually in use.
- The model and reasoning-effort pill in the status strip no longer briefly flickers to a sub-agent's or background workflow's value. It stays pinned to the main session for the whole time a Task, Agent, or Workflow tool is running, including the moment that tool finishes, and returns to the main value only on the next real main-session activity.
- Security hardening: the SSH connection's username, host, and session id are now validated and constrained before they build the ssh command line and the remote setup script, as defence in depth against a crafted value being read as an ssh option or breaking out of the setup script. It is not exploitable in shipped builds; this closes the gap so a future change cannot turn it into one.

## [2.1.0-beta.11] - 2026-08-16

> A security-and-stability release. The Agent Canvas review surface arrives, per-account claude.ai web sign-in rides through Cloudflare's check, and three local-attacker security issues are closed, two of them with advisories published alongside.

### Added
- The Agent Canvas can now show a page Claude is working on and report what it actually looks like once laid out: element names, sizes, form state, and measured problems such as clipped text, targets too small to tap, and unreadable contrast, so Claude can review and improve a page it built. It reads only files inside the project folders you open sessions in.

### Changed
- Per-session account actions in the sidebar (Open artifacts, Authenticate claude.ai) are now offered only for sessions that can actually use them, and "Open artifacts" correctly enables for your primary account. Terminal-only sessions, which have no /login to run, no longer show them.
- The account strip along the bottom now wraps to two rows with a "+N" overflow when you have several accounts, so none are pushed off the edge, and the sidebar session cards give the context meter its own row so a long model name can no longer squeeze it out.

### Fixed
- Security: the terminal paste protection added last release did not cover every way text can be pasted. Pasting through the Edit menu, or with Ctrl+V while a dialog was open, still fed the clipboard to the terminal without the safety filter, so a page that quietly put a command on your clipboard could run it when you pasted. Every paste route into a terminal now goes through the same filter, which strips the control characters that let pasted text execute. Fixed in this release; 2.1.0-beta.10 and earlier are affected. It requires being tricked into copying attacker-chosen text.
- Security: on Windows the folder holding each account's Claude sign-in tokens was never actually locked down. The hardening step did nothing off macOS and Linux, so any other user signed in to the same PC could read or modify those tokens. The folder and the token files are now restricted to your Windows account, and repaired to that if found otherwise. Fixed in this release; 2.1.0-beta.10 and earlier are affected. Advisory GHSA-3ghm-39v2-53ph, severity high: it requires another user account on the same machine.
- Security: the app's local Conductor service checked that a request carried a valid session token but did not confirm the request was aimed at that same session's connection, so one local session could post messages into another session's stream if it learned that connection's id. Each message is now bound to the connection opened by the authenticated session. Fixed in this release; 2.1.0-beta.10 and earlier are affected. Advisory GHSA-f3wv-ppx5-m3v4, severity medium: it requires another program or session running locally that can reach the app's local service.
- Signing in to claude.ai for an account no longer fails when Cloudflare shows its "verify you are human" check. The sign-in used to run page script on every poll, which kept the check re-arming, and a routine mid-check page reload could close the sign-in window and abandon the flow. The sign-in now waits out the check without touching the page, and rides through a reload instead of aborting.
- Accounts that were fully signed in could show as "not signed in" and tell you to run /login. The app was looking for the sign-in token in the wrong folder; it now reads the same location the CLI writes, so a signed-in account is recognised. The check also no longer briefly freezes the app while it runs.
- The usage page now respects parked (inactive) accounts. A parked account is greyed and no longer offers a sign-in button, on the usage page and in the Insights re-authenticate banner, so it is never signed back in behind your back, matching what parking an account is meant to do.

## [2.1.0-beta.10] - 2026-08-14

> Fixes an upgrade that could fail with "AI Code Conductor cannot be closed" even with nothing running, and settles the rename: downloads now carry one name, and the first-run tour finally matches the brand.

### Changed
- Downloads now carry a single name. Releases used to attach every installer twice — once under the old product name and once under the current one — which made it unclear which file to take. Only AI-Code-Conductor-… is published now. If you are on 2.1.0-beta.5 or older, download this release by hand from the releases page: that build looks for the old file name and will not see the update.
- The first-run tour and guided setup now use the AI Code Conductor blue instead of the previous product's orange, so the logo no longer sits inside mismatched styling, and the "What's new" page shows the version you are actually installing rather than always saying 2.0.
- A Microsoft Store package is now built alongside the Windows installer — the first step towards listing the app in the Store.

### Fixed
- Upgrading could stop partway with "AI Code Conductor cannot be closed. Please close it manually and click Retry" — with the app shut down, after a reboot, and with no such program running anywhere. The message was misleading: it appears when the installer cannot run the previous version's uninstaller, not because anything is open. Installations in that state are now detected and repaired silently, with nothing for you to do.
- Earlier renames could leave the app installed inside a folder named after the previous one, nesting a level deeper each time. The installer now recognises every folder name the app has shipped under, moves the installation to a clean folder, and removes the old tree. Your settings, data and resources folder are untouched.
- Security hardening: one file written during SSH session setup — the status-line helper — could follow a symbolic link planted in advance in the remote account's ~/.claude folder, redirecting where it was written. It is now created fresh and refuses to follow a planted link, matching the protection already applied to the token files written beside it. Reported privately.

## [2.1.0-beta.9] - 2026-08-13

> Each account can hold its own claude.ai web session, signed in through a dedicated per-account browser and kept fully separate. This is also a security release: two local-attacker vulnerabilities are fixed, with their advisories published alongside it.

### Added
- Each account can now hold its own claude.ai web session, signed in through a dedicated per-account browser. Signing in to one account no longer disturbs another account's web session, so your accounts stay fully separated end to end.

### Changed
- The Settings "Check for Updates" panel and the bottom-bar update button now show which version and release channel you are currently running, so your installed build is visible at a glance whether or not an update is available.

### Fixed
- Security: the app's local Conductor service — which lets a running session take host screenshots and drive the vision browser — used a single token shared across every session on your computer, and trusted an unverified field in each request to say which session was calling. Another local program that obtained that token, or a second session, could impersonate any session and drive those tools. Each session now gets its own token that is cryptographically bound to it, and the app identifies the calling session from the verified token rather than the request; the shared value became a signing key that is never handed out and is rotated on upgrade. Fixed in this release; 2.1.0-beta.8 and earlier are affected. Advisory GHSA-q83v-phcc-hgv4, severity high: it requires another program or session running locally that can reach the app's local service.
- Security: when the app sets up a remote SSH session it writes small token files into the remote account's ~/.claude folder. If that folder already existed it was not re-secured to your user only, and the token writes could follow a symbolic link planted in advance — letting another user on the remote host read the tokens or redirect the write. The folder is now always secured to your user, and the token files are created fresh and refuse to follow a planted link. Fixed in this release; 2.1.0-beta.8 and earlier are affected. Advisory GHSA-phr3-g5qh-q4v5, severity medium: it requires another user account on the remote SSH host.
- Windows: SSH sessions no longer fail to start when your global SSH configuration enables connection multiplexing (ControlMaster). Windows' built-in OpenSSH does not support it, which could make every SSH session in the app error out before it connected; the app now turns multiplexing off for its own SSH sessions on Windows and leaves your configuration untouched on macOS and Linux.

## [2.1.0-beta.8] - 2026-08-11

### Added
- Accounts can now be marked inactive. An inactive account still appears in the accounts list but cannot be chosen when you switch a session's account — it shows up greyed and labelled "inactive" in the switch menus. Toggle it from Settings › Accounts; every existing account stays active, and the primary account is always active. Handy for parking an account you are not using without removing it.

### Changed
- Windows releases are now digitally code-signed. The installer and the app carry a verified publisher, so Windows no longer shows an "unknown publisher" warning when you download or install them. SmartScreen may still show a reputation prompt for a little while — trust accrues to the new certificate with each install. Update downloads continue to be verified by SHA-256 checksum, as before.
- The product mark now appears in the title bar, and in the empty window before you start a session in place of the old terminal-prompt placeholder — so the app carries the same mark as its icon and start-up screen throughout.
- Terminal-only ("no AI") sessions now have a Restart control in the bottom-right, the same as Claude sessions — restart re-runs the shell without disturbing your other tabs.
- The per-session Draw button is now labelled Canvas and opens the same freehand sketchpad as before. This is the groundwork for an upcoming agent-assisted review surface; there is no change to how you sketch today.

### Fixed
- Terminal-only sessions no longer show a context-usage percentage on their sidebar card. A shell session has no reliable context signal, so the number could be stale or borrowed from another session; it is hidden until terminal integration improves. The model and mode still show.
- Switching a session's account no longer leaves a usage limit from the previous account showing. Changing accounts mid-session could keep the old account's exhausted-usage state painted on the meter until you restarted; the session now clears it on switch.

## [2.1.0-beta.7] - 2026-08-10

> A security release. Two high-severity local-attacker vulnerabilities are fixed — their advisories publish alongside this release — and every open dependency security alert on the project is cleared.

### Changed
- Security: updated bundled third-party components to clear every open dependency vulnerability alert on the project, including the id generator, URI parser, network-address parser, diagram renderer and HTML sanitiser the app ships. All updates are minor or patch releases, and the full test suite passed unchanged.
- A privacy policy now ships with the project, naming exactly what personal information the app handles and where it goes.

### Fixed
- Security: the token that protects the app's local browser-control service was stored in a file other users of the same computer could read. On a shared machine, another local user who read it could connect to that service and run code inside the app's embedded browser. The token file and the folder holding it are now created private to your user account and repaired to private if found otherwise, the token is rotated on upgrade, and the per-session files that carry it are private too. Fixed in this release; 2.1.0-beta.6 and earlier are affected. Advisory GHSA-58r3-f5hg-vxcq, severity high: it requires another user account on the same machine.
- Security: files the app saves safely (write-then-swap) used a predictable temporary name in a location where another local user could plant a link in advance, redirecting the write — including the sign-in credential file — and defeating its private-file protection. Staging names are now unpredictable, the swap refuses to follow planted links, and credential copies go through a hardened path. Fixed in this release; 2.1.0-beta.6 and earlier are affected. Advisory GHSA-pwfw-2ggq-569x, severity high: it requires another user account on the same machine.
- Windows: an Insights run could report itself as failed for no visible reason. Security software on Windows briefly holds a file open just after it has been written, and that could make saving the list of runs fail — more often when the machine was busy. Saving now waits a moment and tries again.
- Insights could get stuck insisting a report was already being generated when nothing was running, leaving restarting the app as the only way out. If saving the list of runs failed at the wrong moment, the app never cleared its "in progress" marker. That marker is now always cleared, however the run ends.
- The Saved Configs pin fix from the previous beta now also covers app launch: a pinned panel starts open, rather than pinned-but-collapsed, the first time the sidebar renders.

## [2.1.0-beta.6] - 2026-08-04

> The app is now AI Code Conductor, with a new icon, start-up animation and a rebuilt session setup dialog. Insights can also look at all of your accounts at once: one click generates every account's report and then a combined report that compares them side by side.

### Added
- The app is now called AI Code Conductor. Only the name and the artwork change: your saved configs, settings, history and accounts stay exactly where they are, the app installs and updates over the top of your existing copy, and nothing needs migrating.
- A new app icon, and a new start-up screen that draws the mark as the app loads.
- The session setup dialog has been rebuilt around the two questions that actually matter: what you are launching (Claude Code, Codex, or a plain terminal) and where it runs (this PC or over SSH). The rest of the form follows from those answers instead of showing every field at once, so a plain terminal no longer asks you about models and a Codex session no longer shows Claude-only options. Starting model and starting effort are now explicit choices, listed newest first.
- Insights: a "Run all" button generates a report for every signed-in account and then one combined cross-account report. It lines every metric the accounts have in common up side by side, marks the best and worst account for each, totals the counts, and adds a written comparison — where your work actually lives, which account is costing you the most friction, and what one account should copy from another. It appears once you have two or more accounts signed in; with a single account nothing changes.
- The combined report is kept alongside your normal reports and appears in the same dropdown as "All accounts", so you can go back to any earlier comparison. Each account's own full report is still generated and still there.
- The accounts view now tells you when each account will force you to sign in again — "Forced sign-in in 12 days" — and turns amber under a week, red under two days. It also offers "Refresh sign-in" on accounts that are working fine, so you can reset the clock at a convenient moment instead of finding out when something fails. The countdown deliberately tracks only the long-lived credential: the short one behind each session renews itself and is not shown, because showing it would look alarming for no reason.

### Changed
- A brand-new installation now carries the new name everywhere — the program folder, the executable you see in Task Manager, and the folders your data is kept in. Upgrading over an existing copy is unaffected: your data stays exactly where it is, and the app moves its own program folder across for you and clears the old one out.
- Downloads are now published under the new name as well. The previously-named files are still published alongside them, because existing installations look for that exact name when they check for updates — so updating keeps working either way.
- A terminal-only launcher no longer insists on a working directory, and the "run as administrator" wording now matches the platform you are on.
- Installed builds now enforce the same content restrictions the development build has always run under — an extra layer around anything the app displays, including text that comes from your repositories and sessions.
- The drawing canvas no longer fetches its fonts from the internet when you open it. They ship with the app, so it draws correctly offline and makes no outside requests.
- The in-app walkthrough screenshots have been retaken against the current app.
- A combined report never invents a number, and never claims two accounts measured the same thing unless they agree that they did. Where accounts describe a metric differently the report shows both wordings and stops ranking them, rather than silently treating one account's definition as the shared one. Totals appear only where adding up actually means something, and are dropped entirely when the accounts cover reporting periods of different lengths — each column shows its own period so you can see why.
- Metrics only one account reported now get their own section instead of being dropped. In practice that is most of them, and it is often the most interesting part: a tool or a kind of error that shows up in one account and nowhere else says more than a metric you already had side by side. Each account's top tools, languages and goals are carried into the comparison too.
- If the written analysis cannot be produced, you still get the measured comparison and the report says so rather than quietly leaving it out.
- While a cross-account run is in progress it reports which account it is on, and finishing accounts no longer pull the report you are reading out from under you.
- Generating the combined report costs roughly a tenth of what it did: it is now handed the comparison the app has already worked out rather than every account's full metric dump. That also makes it a better report, because the alignment is done before the analysis starts instead of during it.
- Generating Insights is far cheaper. Each analysis was quietly loading everything your account has configured — every connected tool server, every skill, your instruction files — into a job that only needed to read one report. Measured on a real setup that was about 193,000 words of context per account; it is now about 14,000. Nothing about the analysis itself changes.

### Fixed
- Security: the Insights page accepted a report identifier without checking it, and that identifier was used to build a file path — so a crafted one could point outside the Insights folder and read another file on your machine. Identifiers are now validated before they are used to build any path, both there and in the equivalent account-profile lookups. Fixed in this release; 2.1.0-beta.5 and earlier are affected. Advisory GHSA-rj3p-wqj3-p7w8, severity low: it needs something already running inside the app to make the request, and nothing in the app sends one.
- macOS, when upgrading by dragging the new app over: because the application has been renamed, the old "Claude Command Center" app is left behind in your Applications folder rather than being replaced. You can safely drag it to the Trash; your data and accounts belong to the new app. A brand-new install is unaffected.
- Pinning the Saved Configs list open now survives closing and reopening the app. The pin was being remembered correctly, but the list itself came back collapsed — so it looked pinned, with nothing under it, until you unpinned and re-pinned to bring it back.
- A pinned Saved Configs list can now be collapsed and expanded with its arrow. Previously pinning it also froze it open, so the arrow did nothing. Collapsing applies to the current session only — a pinned list starts open again next time you launch.
- Fixed: every button in the sidebar could end up announcing itself with the same label. That broke the guided tour and made the app significantly harder to use with a screen reader.
- Fixed: two of the tips could never appear, because they were waiting on activity the app never actually recorded.
- The accounts view now warns when two accounts are signed into the SAME Anthropic account, and explains why it matters: each time one refreshes, it invalidates the other, so they take turns mysteriously expiring. This is easy to cause by accident — sign one account in while your browser is still signed in as another and it happens silently.
- Signing an existing account back in now opens a tab labelled with that account, e.g. "Sign in: you@example.com". Previously the tab had no name at all for any account you had not manually renamed, which made it impossible to tell two of them apart when signing more than one account back in.
- Insights now tells you when an account needs signing in again, on the Insights page itself, with a button that signs it in. Previously an expired sign-in showed up as an unexplained "KPI extraction failed" and there was no way to tell which account was the problem — the report generated fine, so nothing looked broken, and the metrics simply never appeared. A combined cross-account report also no longer loses its written analysis just because the primary account is the expired one.
- Insights: when the analysis step fails, the report no longer just says "KPI extraction failed" with nothing to go on. The full reply is saved next to the report, and the actual reason is written to the log. Previously the result was discarded even when the work had already been paid for.
- Insights: the analysis result is read back much more tolerantly. Anything wrapped in explanation or code fences is now recovered instead of thrown away, which previously lost a complete and correct analysis. A result that arrives cut off part-way is still rejected rather than half-saved, so you never see a report built from a fragment.
- Multi-account: a report was able to compare itself against the wrong run — a combined cross-account report could be picked as the "previous run" for a single account, so the trend arrows were measuring against something unrelated. Comparisons now only ever pair a single account with its own earlier reports.

## [2.1.0-beta.5] - 2026-08-02

> A runtime refresh. The app now runs on Electron 43, with the terminal backend and the local database updated to match. No feature changes: this build exists so the beta channel is actually running what the beta line has been carrying.

### Changed
- Updated the application runtime to Electron 43, which brings a newer Chromium and Node.js underneath the app. A foundation update with no feature changes, carrying the browser and platform security fixes released with those versions.
- Updated the two native components the app depends on: the terminal backend that runs your sessions, and the local database that stores transcripts and usage. Both were rebuilt against the new runtime and exercised in a real launch before this release. Existing data is unchanged and nothing needs migrating.
- Updated the screen-capture component used when you attach a screenshot to a session.
- Updated the build pipeline that produces and publishes the installers. No effect on the application.

## [2.1.0-beta.4] - 2026-07-31

> Security fixes for the session-launch path, and 1M-context models now launch correctly on macOS. Recommended for everyone on the beta channel.

### Fixed
- Selecting a 1M-context model (Opus 1M) now launches correctly on macOS. The model name contains square brackets, which the macOS default shell treats as a filename pattern, so the whole launch command was aborted before the session started and nothing appeared to happen.
- Restoring a session on Windows no longer mangles the paths the app passes to Claude. The default data folder contains a space and the relaunch was splitting on it, which could silently drop per-session settings and turn the leftover text into an accidental first prompt.
- Extra command-line arguments set on a config can no longer override the flags the app manages for a session, including its per-session settings file. Certain spellings slipped past the existing check.
- Regenerating the changelog no longer fails when a comment in the source contains an apostrophe. Developer tooling only.

## [2.1.0-beta.3] - 2026-07-31

> Ctrl+V pastes into terminals — which also makes voice dictation and text expanders work — Check for Updates can install the update it finds, and a broad round of security hardening lands across the local tools server, the updater and the bundled dependencies.

### Changed
- Updated bundled dependencies to close 12 published security advisories, plus two more found while checking. No feature changes.

### Fixed
- Ctrl+V now pastes into terminals. Previously only right-click pasted: Ctrl+V was passed straight through to the session as a raw control code, which a shell happened to treat as its own paste command, while Claude ignored it entirely. Cmd+V, Shift+Insert and Ctrl+Shift+V work too, and if the clipboard has no text the app now says so instead of appearing to do nothing.
- Voice dictation and text-expander tools now work in terminals. Tools of that kind type into whatever is focused by copying text and sending Ctrl+V, so they were silently doing nothing in a Claude session — the same root cause as above.
- Settings -> Check for Updates can now install the update it finds. It used to only report that one existed, leaving you to hunt for the small Update pill in the bottom bar. Open sessions are still saved before the app restarts.
- Copying with Ctrl+Shift+C no longer fires for every open terminal at once, and no longer competes with a focused text box.
- Hardened the authentication check on the local Conductor server that Claude and Codex sessions use to reach the built-in tools. Its token check accepted some malformed credentials it should have rejected, and a crafted request could make the check do far more work than it needed to. Both are fixed. The server still listens only on your own machine, and no session behaviour changes.
- Session, config, team and agent-template identifiers are now generated with a cryptographic random number generator instead of a predictable one. Existing items keep the identifiers they already have and nothing needs migrating.
- The in-app updater now verifies every installer it downloads against the SHA-256 checksums published with the release, and refuses to run one that does not match. Previously it launched whatever it downloaded, with no client-side check on any platform. If a download fails the check it is discarded and you are told why, rather than the update silently doing nothing.
- Fixed a flaw in how a session's conversation transcript was located. A machine you opened an SSH session to could name a file outside the Claude projects folder — a private key or token elsewhere on your drive — and the app would open it and read its contents into that session's local transcript store. Transcript locations are now confined to the projects folder, and the status information a remote host sends is checked before it is used. Exploiting this needed you to connect to a host the attacker controlled, and the file contents stayed on your own machine. Advisory GHSA-hw7c-g5pw-w725.

## [2.1.0-beta.2] - 2026-07-29

> Resuming your work is far easier to read, your own Claude hooks now run in the app's sessions, and each config can set its own permission mode and CLI arguments.

### Added
- Each config can now set its own Claude permission mode and extra command-line arguments, instead of every session sharing one global setting.
- Sessions can be given a work name (renamed) independently of their config, so restored windows are recognisable at a glance. The startup "Resume previous sessions?" card is wider, lists each session on two lines so long names are not chopped, shows a count, and has a refresh button that picks up a session you restarted after launch.
- A development instance can now run alongside your installed copy with fully separate data, ports, and an amber DEV badge, so testing a change can no longer disturb your day-to-day sessions.

### Changed
- The Resume Conversation picker shown in the terminal is much easier to scan: it now fills the width of your window instead of being capped at a narrow column, leads each entry with a recognisable title (your session's work name when you renamed it, otherwise Claude's own summary of the conversation), and strips the slash-command markup that used to crowd out the actual content. Conversations that only showed "(continued session)" now show what they were about.

### Fixed
- Hooks you configure yourself now run in the app's sessions. The app was replacing the whole hooks block with its own, so hooks from your user settings or a project's .claude/settings.json never fired in an app session even though they worked in a plain Claude session in the same folder. They are now merged, so an app session behaves like a normal Claude session in that folder, plus the app's own hooks.
- The text cursor is visible and blinking again in shell terminals on Windows and macOS.
- Startup no longer freezes for roughly half a minute: two long synchronous sweeps during boot now run in the background.
- macOS: fixed the "A keychain cannot be found to store" error at launch, which was caused by the app redirecting your home directory away from your login keychain.
- Multi-account: sessions belonging to a signed-in account whose per-account project folder had been orphaned are recovered, so cross-account resume finds your conversations again.

## [2.1.0-beta.1] - 2026-07-17

> Experimental Linux support — Claude Command Center now runs on Linux as an AppImage, alongside Windows and macOS.

### Added
- Linux (experimental): download the AppImage, make it executable (chmod +x), and run it. Verified on Ubuntu 24.04 and Rocky Linux 10; needs a modern glibc (2.39+, i.e. Ubuntu 24.04+, Rocky 10+, Fedora 40+). Older distributions are not covered by this build yet.

### Changed
- The in-app updater and the vision browser tool now understand Linux. On Linux the vision tool needs a deb/rpm build of Chrome or Chromium — the Ubuntu snap build is sandboxed away from the debug port, so vision stays off there.

## [2.0.0-rc.2] - 2026-07-15

> Release Candidate 2: terminal scrolling holds your place during live output, and relaunch reopens every session under its saved account — the first community-contributed fixes.

### Fixed
- Scrolling up with the scrollbar or keyboard now holds your place while a session streams output. Previously only mouse-wheel scrolling was recognised, so any other way of scrolling up got yanked back to the bottom by the next burst of output.
- Relaunching the app reopens each session under the account it was closed with, instead of re-asking which account to use for every restored session.

## [2.0.0-rc.1] - 2026-07-10

> v2.0 Release Candidate 1: in-app updates work again, every signed-in account shows live usage, the stray blank browser window is gone, and a full dependency security refresh.

### Changed
- Security refresh: the one remaining vulnerable dependency (the WebSocket client used for browser automation) is patched, and the dependency audit is clean — 0 known vulnerabilities across the shipped tree.

### Fixed
- In-app update checks now find newer releases. Releases were being tagged against a stale commit, which mis-dated them so the updater never saw them; they are now tagged at the exact commit that was built, the updater scans the full release list, and it understands release-candidate versions.
- The all-accounts usage panel now shows live usage for every signed-in account — even ones you have not opened a session with recently. It quietly refreshes each account's short-lived key in the background, only for accounts with no running session or sign-in in progress. Your primary account is deliberately left untouched (its credentials are shared with Claude outside the app) — it shows last-known usage until you open a session.
- Codex sessions no longer double-count cached input and reasoning tokens in the statusline and Tokenomics — token counts and dollar costs for cache-heavy Codex sessions were inflated (input could read nearly double).
- Fixed a blank browser window that could appear on startup (and linger after closing the app) when the browser/vision tool was enabled. The automation browser is now kept off-screen and is reliably shut down together with the app.
- The automation browser no longer runs Chrome's first-run setup on every launch, which was touching the desktop shortcuts and making the Chrome icon flicker on OneDrive-synced desktops.
- Codex sessions: the context meter now shows how full the context window actually is (the last request against the window), instead of the session's lifetime token total — which pinned the bar red at ~100% on long sessions whose window was mostly free.
- Resumed sessions: after the resume replay finishes, the terminal geometry is re-confirmed and the view repainted — targeting the garbled overlay text (stray line fragments over the input box) that could appear and persist after resuming a session.

## [2.0.0-beta.6] - 2026-07-08

> The all-accounts usage panel is far more reliable — no more spurious "Sign in" or "HTTP 429" on accounts that are actually fine.

### Changed
- When a live refresh can't complete (rate-limit, a network blip, or a lapsed token), the panel keeps showing each account's last-known figures with their age, instead of blanking the card.

### Fixed
- The account usage panel no longer loads every account at once, which was triggering rate-limit (HTTP 429) errors on perfectly valid accounts. Accounts now load staggered, with automatic retry, so a transient rate-limit recovers on its own instead of showing an error.
- Accounts that are still signed in no longer show a false "Sign in" prompt. Between sessions only the short-lived access token lapses — the account stays logged in — so the panel now shows the last-known usage (or a quiet "open a session to refresh") instead of a misleading Sign in button. A real Sign in appears only when an account genuinely has no credentials.

## [2.0.0-beta.5] - 2026-07-07

> Two SSH fixes: Conductor tools and the session status line both work again inside SSH sessions.

### Fixed
- Conductor tools (host screenshot and browser vision) work in SSH sessions again. The reverse tunnel that carries them was connecting to the wrong loopback address on the host — the server listens on IPv4 while the tunnel was landing on IPv6 — so remote sessions saw the connection close immediately. It now targets the right address.
- The session status line shows again in SSH sessions on Linux hosts (model, context, cost, and rate limits). Over SSH, Claude runs the status-line command without a terminal of its own, so the update was being dropped; it is now routed back through the session's terminal.

## [2.0.0] - 2026-07-02

> Claude Command Center 2.0: a guided first-run setup, an in-app Ask Command Center guide, a modernized engine, and a privacy pass that keeps every Claude config write per-session.

### Added
- New guided setup on first launch (and once after this upgrade): pick your theme, point the app at your Claude install, see how accounts and GitHub connect, and switch on exactly the features you want. Every step shows real state from your machine, and nothing runs or gets enabled without you seeing it.
- A live guided tour follows setup: coach marks anchored to the real app walk you to your first session. The old static tour and the stack of first-launch popups are retired.
- Ask Command Center: the ? button in the sidebar opens a searchable guide to every feature, or hands your question to a Claude session primed with the app's docs so you can ask in plain language.
- Built-in tools are now under your control: a master switch plus per-tool toggles (vision, code review, host transfer) in setup and Settings, enforced everywhere a session spawns: local, SSH, and Codex.
- The status line has a real master switch: turn it off and the app stops injecting it into sessions entirely, local and SSH alike.
- Codex support is now clearly marked Beta with its own master switch, and you can sign in during setup with the browser flow or an API key. Off means off: Codex configs are marked disabled (with the reason) and will not launch while the master is off.

### Changed
- Engine modernization: Electron 42, React 19, xterm.js 6, Vite 7, and TypeScript 6. A faster renderer on a current Chromium security baseline.
- Privacy pass: the status line and the Conductor MCP server are now delivered per session instead of being written into your global Claude config, legacy global entries are cleaned up on boot, per-session SSH files are swept on close, and your ~/.claude/CLAUDE.md is never touched.
- Claude Code 2.1.195+ renders its questions with clickable answer options; inside the app a stray terminal click could select one, so they are switched off by default and answers stay keyboard-driven. Opt back in under Settings, General, Terminal.
- Sentinel and cloud-agent permissions now default to off. Both are opt-in, with the ask made plainly during setup, so nothing spends tokens or grants permissions without your say-so.
- Agent Hub is reorganized into Tasks, Pipelines, and Library, with clearer first-run guidance.
- Insights reliability round: runs compare against the previous run of the same account, concurrent runs are locked per account, failed runs and KPI-extraction failures are surfaced instead of silently vanishing, and KPI extraction no longer bypasses permissions.
- Security hardening: external links open only over verified https, config files are validated as they load, the vision browser's debug port binds to loopback only, memory files are contained against symlink escape, and all known dependency vulnerabilities are resolved (undici, ws).

### Fixed
- Alt+V now pastes copied image files (not just screenshots), with inline feedback when the clipboard has no usable image.
- Each rate-limit window in the status line shows its own reset time (5-hour and weekly), instead of one shared timestamp.

## [1.5.45] - 2026-06-14

> Sentinel's status dot now only turns amber when a finding actually affects your setup.

### Changed
- The Sentinel status dot is graded by reachability: amber means a compatibility finding reaches the accounts and features you actually use, and a calm grey state shows once you have reviewed the report.

## [1.5.44] - 2026-06-14

> Light theme: Claude sessions now start with a matching light terminal theme.

### Fixed
- When the app is in light mode, new Claude sessions are told about it (via the standard COLORFGBG signal) so Claude picks its light terminal theme instead of rendering dark-on-light. Applies to newly started sessions.

## [1.5.43] - 2026-06-14

> The Copilot AI-credits meter now tracks your current billing cycle, with a progress bar.

### Changed
- The Copilot chip counts credits used in the current billing cycle instead of a lifetime total, and gains an inline progress bar matching the Claude rate-limit meters.
- Copilot meter configuration (including your plan's included-credits cap) now lives in Settings, Status Line, next to the other status-line elements.

## [1.5.42] - 2026-06-13

> GitHub settings, round two: re-auth now targets the right account and asks only for what it needs, and a Copilot usage meter lands in the session status strip.

### Added
- A Copilot AI-credits meter in the session status strip, with a toggle to show or hide it.

### Changed
- Re-auth requests are additive and minimal: the scopes asked for are derived from the features you actually have enabled, so you never grant more than the app uses.
- GitHub settings are recomposed account-first, with one consistent panel per account and an app-wide group for the settings that span accounts.

### Fixed
- Re-authenticating a GitHub account now works per account and per auth kind (OAuth, PAT, or gh CLI), fixing the long-standing bug where re-auth could target the wrong profile or silently do nothing.

## [1.5.41] - 2026-06-13

> Copy the Sentinel compatibility report to your clipboard.

### Added
- The Sentinel report gains copy buttons: copy the whole report or a single finding, ready to paste into an issue or a Claude session.

## [1.5.40] - 2026-06-13

> Fix: conversations recorded outside an app session now show up in the resume picker.

### Fixed
- The resume picker now surfaces and resumes conversations that were recorded without a companion log folder (for example, work done directly in a repo before or outside the app's sessions). Existing conversations are backfilled on the next scan.

## [1.5.39] - 2026-06-13

> GitHub settings are rebuilt around your accounts, plus a batch of fixes: first-launch prompts no longer stack, the Sentinel watcher no longer hangs, and the Tokenomics cost donut is cleaner.

### Added
- GitHub settings are rebuilt around accounts. Each connected account gets its own panel with a Status and permissions tab and a Features tab, so you can see and control each account on its own terms instead of one flat list.
- A new "Features for all accounts" master section sits above the per-account panels: each feature shows a tri-state (on, off, or mixed across your accounts) with an "apply to all accounts" action to set it everywhere at once.
- Per-account feature toggles. Turn features like active PR, CI, reviews, linked issues, notifications, and AI credits on or off for each account independently, with the state held per account.

### Changed
- Honest re-auth surfacing. When a feature is switched on for an account whose token cannot power it yet, the account now shows a clear "switched on but needs re-auth" state instead of silently doing nothing, and a collapsible "what each feature needs" reference shows which scopes the features you enabled require.

### Fixed
- First-launch prompts (logging consent, What's New, setup steps) now appear one at a time in priority order instead of stacking on top of each other.
- Sentinel's background compatibility analysis no longer hangs on a shared login or leaves stray claude processes behind: it now runs against one of your signed-in accounts and tears the whole process tree down on timeout.
- The Tokenomics cost donut no longer shows a "<synthetic>" slice; those system rows are labelled and excluded from the cost breakdown.

## [1.5.38] - 2026-06-12

> Memory is now a full dashboard -- KPIs, charts, ranked projects, drilldown, and a reading drawer -- and the Sentinel status dot is now a labelled chip.

### Added
- The Memory page is rebuilt as a dashboard: a KPI strip (memories, projects, total size, stale over 30 days, and an index-health KPI that replaces the old warning banner), an activity area-chart, and a type donut for the whole store.
- Ranked project list with staleness dots, index warnings, and live-session chips. Click a project to drill in: a sortable memory table plus a sessions rail where live sessions jump straight to the terminal and recent sessions deep-link into the Logs viewer.
- New reading drawer for distraction-free memory reading, and the search view restyled to match.

### Changed
- The Sentinel status dot is now a persistent labelled "Sentinel" chip, so the compatibility watcher is easier to find.

### Fixed
- The memory scanner no longer warns about custom frontmatter fields or types, silencing hundreds of spurious warnings on stores with custom metadata while keeping real signals.

## [1.5.37] - 2026-06-11

> New: Sentinel -- an opt-in watcher that flags when a Claude Code update might affect the app, plus Memory and Hooks fixes.

### Added
- Sentinel (opt-in, fail-open) detects Claude Code version changes on startup, checks the CC changelog against the app's compatibility assumptions, and surfaces findings in a status dot plus a panel. It proposes model and effort registry fixes you apply yourself (never automatically) and reports compatibility for everything else. Toggle it in Settings, Sentinel.

### Changed
- A new hot-reloadable model and effort registry replaces around ten hardcoded model-identity sites, so an unknown or brand-new model now gets a colour, a label, and flagged pricing instead of vanishing.
- Memory scanning now runs off the main thread, so opening Memory on a large store no longer stalls the UI. Spurious "unknown frontmatter field" warnings for the standard metadata block are gone, and the close button is back on sessions.

### Fixed
- Raised the hooks request body cap from 256 KiB to 4 MiB so large file-edit events are no longer dropped from the activity feed; the first oversized payload per session is now logged.

## [1.5.36] - 2026-06-11

> Three big workstreams land: Logs v2 (a chat-transcript viewer), a ground-up Tokenomics rebuild, and the removal of the permission tray.

### Added
- Logs v2: a clean-slate transcript system. The app indexes Claude's own conversation transcripts and renders them back as a readable chat with a timeline rail and full-text search. Restart and relaunch now resume the conversation you were actually in, worktree-aware. The old logging stack is removed.

### Changed
- Tokenomics is rebuilt on its own background indexer that reads ALL transcripts including subagent and sidechain files (the old scan missed around half the events), dedups globally, computes cost at query time from live pricing, attributes by config, and opens instantly with an indexing state and a green nav badge.
- Heads up: life-to-date spend will read LOWER than the old page. The old ledger priced Opus at a stale 3x tier and double-counted statusline costs. The new number is the deduped API-equivalent at current pricing.
- Security: dependency updates (vitest, ws, hono, tmp). The Electron 38 to 39 upgrade is deferred to a dedicated task.

### Fixed
- The permission tray has been removed. Claude's permission notifications are generic and fire for auto-approved subagent tools, producing phantom cards no heuristic could filter. The session attention pulse is kept.

## [1.5.34] - 2026-06-09

> Fix: closing all your sessions now reliably means no resume prompt on the next launch -- even when you update via the installer.

### Fixed
- The "Resume previous sessions?" prompt no longer offers sessions you already closed. Your open sessions are now saved continuously as you open and close them, so the next launch always reflects what was actually open -- even if the app was force-closed by an external installer or a crash (which previously left a stale list and re-offered phantom sessions). Close everything, and there is nothing to resume.

## [1.5.33] - 2026-06-09

> Fable 5 support -- Anthropic's new flagship model (the tier above Opus) is now a first-class choice across the app.

### Added
- Fable 5 is now selectable in the session model dropdown and the agent/config model pickers. It is Anthropic's most capable model (the tier above Opus) and runs roughly 2x faster than Opus.
- Tokenomics now prices Fable 5 correctly out of the box ($10/$50 per 1M tokens) and gives it its own colour in the model breakdown, so Fable spend is tracked and shown distinctly. LiteLLM live pricing still wins when reachable.

## [1.5.32] - 2026-06-06

> Critical fix: importing your existing logs no longer freezes the app. Tested against a real 16 GB log set, with live progress, a completion notice, and safe interruption.

### Added
- A notice now appears when the log import finishes, wherever you are in the app, with a View report shortcut to the reconciliation report. If anything failed it says so clearly, and nothing is deleted.
- Closing the app while a log import runs now asks first. Quitting is safe: the import stops cleanly and continues from where it left off the next time you run it.
- New startup choice for saved sessions: Resume or Don't open. You are no longer forced to resume your saved sessions on every launch.

### Fixed
- Importing existing logs no longer freezes the app. The import now runs entirely in the background logging worker, streams the data in small pieces, keeps the app fully usable throughout, and shows live progress. Verified end to end against a real 16 GB, 990-session log set.
- An interrupted log import is now safe by design: anything already imported stays, the interrupted session is automatically redone on the next run, re-runs skip completed sessions instantly, and the permanent space reclaim stays locked until an import completes 100% cleanly.
- The per-session Logs pane no longer goes blank after running /clear in a session. The replay now keeps the full history scrollable and marks where the screen was cleared with a divider. Your captured logs were never lost; this was purely a display issue.

## [1.5.31] - 2026-06-05

> More accurate per-account cost tracking under the hood, plus a clearer warning in the account attribution tool.

### Changed
- Per-account cost tracking is now anchored to a stable account id captured when each session starts, so your usage stays attributed to the right account even if you later rename that account or change its sign-in email.
- Daily cost totals now keep a per-account breakdown, so your per-account spending history stays correct over time even as older session details age out.

### Fixed
- The account attribution tool now explains that its email suggestions come from a history that records one sign-in at a time, so they can be wrong for a setup that ran several accounts at once. Double-check each before applying, or mark a group as mixed.

## [1.5.30] - 2026-06-04

> Critical multi-account stability: upgrades no longer disrupt a running session memory, and your last-used account survives a crash.

### Fixed
- Upgrades no longer disrupt session memory. A session left running across an app update could end up pointing at an old per-session home that the update had cleaned away, so on resume it looked like it had lost its memory. The update now keeps those old homes and re-points them at your shared memory store, so resuming or switching accounts across an update always reaches the same memory. No data was affected, your memory is shared as designed.
- Your last-used account now survives a crash. The account you pick for a session is saved to disk immediately instead of only on a clean close, so after an unexpected shutdown a session still defaults to the account you last used for it.

## [1.5.29] - 2026-06-04

> Keeps your Claude login working in scripts outside the app, read each session effort and fast mode at a glance, with a tidier, more consistent dark and light theme, plus a new terminal-health view in the Conductor diagnostics.

### Added
- Session cards now show a colour-coded effort pill (Low through Ultracode) in the top-right, tinted from green to red as effort rises, so you can read each session effort level at a glance without opening it.
- Session cards now show a lightning bolt when a session is running in Fast Mode, so you can spot fast-mode sessions at a glance. It appears only while Fast Mode is actually on and clears the moment you turn it off.
- The Conductor diagnostics console gained a PTY integrity section with live terminal metrics per session (bytes received, resize events and width desyncs) to help track down terminal display glitches.

### Changed
- The effort pill now waits for live data before it appears, so a card no longer briefly shows a stale or default effort (for example XHIGH) before the real level loads. A restarted session stays calm until its new effort is known.
- Tidied the session cards by removing the small leading dot. It only showed grey when idle and duplicated the status pill already shown on the right.

### Fixed
- Running the Claude CLI outside the app (e.g. claude -p in your own scripts) no longer breaks authentication. The app now keeps your real Claude login in lockstep with your main account, so a token refresh inside a session never leaves your outside scripts on a dead login. Only your main account's token is mirrored, and only when both sides are still that account.
- Themed the Settings pages and the top and tab bars to match the rest of the app, removing the leftover near-black backgrounds and making dark and light mode consistent throughout. The window background now follows the theme instead of staying dark in light mode.

## [1.5.28] - 2026-06-02

> Per-account statusline stats, settable account colours, and the account follows a mid-session sign-in.

### Added
- Set a colour for each account in Settings that sticks, so you can tell your accounts apart at a glance.

### Fixed
- Each account now shows its own usage and rate limits in the statusline. Previously the usage numbers could briefly show another account figures.
- When you sign in to a different account inside a session, the account name and colour now follow the new account.
- Your captured main account now shows its email instead of a generic placeholder name.

## [1.5.27] - 2026-06-02

> Per-session account isolation, plus a safety backup of your Claude config taken before anything runs.

### Added
- Safety backup: on first launch the app snapshots your existing Claude login and settings to a backup folder before the multi-account feature does anything, so your original login is always recoverable.

### Fixed
- Two sessions running the same account are now fully isolated. Previously they shared one login on disk, so signing into a different account in one session changed the other and could overwrite the saved account. Each session now gets its own private home.

## [1.5.26] - 2026-06-02

> Multi-account is always on and clobber-proof: your accounts are protected and signing in never overwrites your main login.

### Added
- No on/off switch any more. On first run your current Claude login is captured into a protected account, and every session runs under a saved account, so you are multi-account ready from the start.
- New account detection: run /login as a different account inside a session and the app offers to add it as a separate named account, keeping your original account intact.

### Changed
- The Accounts list shows every account the same way, with the captured original marked as primary (and never deletable).

### Fixed
- Your main login can no longer be overwritten. A session never runs on the bare global login, so running /login in a session can no longer replace the account you are signed in with globally.

## [1.5.25] - 2026-06-01

> Sessions now genuinely run under the account you choose, with no impact on your other tools.

### Changed
- Zero degradation to your other tools: each account home mirrors your real home, so git, ssh, npm and the rest behave exactly as before. Only the Claude account is private; your memory and history stay shared.
- Cleaner session cards: removed the redundant right-side dots. The account colour dot stays next to the account name.

### Fixed
- Added accounts are now truly isolated. Previously only the credentials were separated, not the account identity, so a session could still run as the wrong account. Each added account now runs under its own private home, so the account you pick is the account Claude uses.
- One-time after this update: re-run /login once per added account so it re-establishes its isolated login.

## [1.5.23] - 2026-06-01

> Pick the account a session runs under when it starts, and a clearer Accounts list.

### Changed
- Account is now chosen when a session starts, not saved on the config. The first time a session launches you pick which account it runs under, so the account stays a live choice rather than a buried setting.
- The Accounts list in Settings now shows each account by its email, with a clearly labelled Name field below it to give the account a friendly label. Add and remove accounts as before.
- The start-session account picker now shows the friendly name you gave each account, including your default account.
- Added the independent-project disclaimer to the startup splash screen.

### Fixed
- If you run /login inside a session and change account, the status strip, session card and statusline now update to the new account (previously they stayed on the account the session started with).
- You can now switch a session between your Default account and a single added account from the status strip (previously this needed two added accounts).
- Removed the leftover Setup Statusline command from existing setups.

## [1.5.19] - 2026-06-01

> Run multiple Claude accounts in the app: add accounts, switch per session, keep them isolated.

### Added
- Multiple accounts: add a second or third Claude account and run different sessions under different accounts. A first-run prompt walks you through it, and you can manage accounts anytime in Settings then Accounts.
- Switch a session to another account from the status strip pill or the right-click menu (it respawns and resumes under the chosen account). Signing in or out of an added account never touches your other accounts.

### Changed
- The status strip shows which account a session is using, and the account chip now resolves correctly for single-account users.
- Effort level now reflects live /effort changes in the status line, and you can toggle the Effort and Account elements in Statusline settings.
- Removed the Mode pill from the status strip (use Shift+Tab to change permission mode) and the redundant Setup Statusline command.

## [1.5.18] - 2026-05-31

### Changed
- Permission tray no longer shows a card for the session you are currently viewing (Claude prompts you right there). The card appears if you switch to another session while the prompt is still waiting.
- Added a footer note clarifying this is an independent project, not affiliated with or endorsed by Anthropic.

### Fixed
- Permission cards now reliably show which tool and command Claude is asking about, even when several tools run at once.
- Permission cards are now mouse-only: they never steal keyboard focus or interrupt your typing, and a stray Enter or Escape can no longer action a card.

## [1.5.17] - 2026-05-31

### Added
- Each card has Go to session and Ignore; a Settings toggle disables the tray.

### Changed
- Permission tray now surfaces only genuine prompts Claude is blocked on, honoring your Claude settings (no more cards for auto-approved commands).

## [1.5.16] - 2026-05-30

### Added
- Permission tray: approve or deny any tool request from one place, across all sessions

### Changed
- Attention indicator no longer re-fires when you revisit a session

### Fixed
- Effort level now shows permanently in the status line
- Settings toggles no longer overlap their labels

## [1.5.15] - 2026-05-29

> Removes the per-session account alias feature. Showing which Claude account a session is on is not reliable without isolating each session's config (which would fragment your shared memory and settings), so the alias label on session rows, the right-click Account tagging, and the Settings account-alias list are gone. Per-account spend tracking on the Tokenomics page is unaffected.

### Changed
- Removed the session account-alias feature: the alias label on session rows, the right-click 'Account' tagging menu, and the Settings account-aliases list. Claude exposes no reliable per-session account signal (it is global / last-login only), so the labels were frequently wrong whenever more than one account was in use
- Tokenomics per-account spend (the Account filter and group-by-account view) is unchanged -- it uses a separate ledger-side mechanism, not the live session label

## [1.5.14] - 2026-05-29

> Polish pass: the session duration in the status strip now reads as hours and days past an hour (no more '1731m 38s'), the Permission Attention Tray stops false-flagging safe commands, and sessions whose saved folder no longer exists open in your home directory instead of dying on launch.

### Fixed
- Status strip: session duration rolls up to hours past 60 minutes and days past 24 hours, showing two units max (e.g. '1d 4h'). Long-running or resumed sessions no longer show an unreadable raw-minutes count
- Permission tray: `git push --force-with-lease` (the safe push form) is no longer flagged as a high-risk force-push, and `sudo` detection only fires when sudo is the command being run -- not when it appears inside a quoted string or a path like /etc/sudoers
- Sessions with a working directory that no longer exists (a deleted worktree, an un-cloned repo, a demo path) now fall back to your home directory instead of exiting immediately with '[Process exited with code 1]'

## [1.5.13] - 2026-05-29

> Day-two Opus 4.8 polish: Ultracode effort level (xhigh + automatic dynamic workflows), a global Disable Claude Code dynamic workflows toggle in Settings > Security, and new tour + tips entries for the Permission Attention Tray and Dynamic Workflows so they actually show up in /help.

### Added
- Effort dropdown: **Ultracode** option added. Sets `--effort ultracode` so Claude Code (2.1.154+) automatically plans dynamic workflows for every substantive task. Resets when you start a new session
- Settings > Security: **Disable Claude Code dynamic workflows** toggle writes `disableWorkflows: true` into the per-session Claude settings so workflows are off for newly spawned sessions. Applies on next spawn; existing sessions keep their setting
- Tour: dedicated **Permission Attention Tray** step covering the high-risk Bash patterns, the 50-entry cap, and how the gateway intercepts before Claude runs the command
- Tour: dedicated **Dynamic Workflows** step covering the three ways to invoke (workflow keyword, Ultracode, /deep-research), the /workflows progress view, the 1000-subagent cap, and the global disable

### Changed
- Tips: new entries for the Permission Tray and Dynamic Workflows so the contextual tip system surfaces them after first use

## [1.5.11] - 2026-05-29

> Opus 4.8 lands as the new default, with Extra high effort and a Fast mode toggle (2.5x speed at 2x cost). The Permission Attention Tray from v1.5.10 is now actually wired -- v1.5.10 shipped the toast stack but the hook injection was disabled, so no toast ever fired; v1.5.11 fixes the wiring and ties it to Claude Code's real PreToolUse hook.

### Added
- Opus 4.8 default: new Claude sessions land on Opus 4.8 (Anthropic's newest model, released 2026-05-28). The model dropdown uses the `opus` alias so the default stays current as Anthropic releases new versions
- Effort levels: Extra high (xhigh) and Max added to the Session dropdown; Opus 4.8 supports xhigh as its hardest-task setting
- Fast mode toggle for Opus 4.8: 2.5x speed at 2x cost ($10/$50 per 1M tokens vs standard $5/$25). Tokenomics tracks Fast spend through a separate `<model>-fast` pricing row

### Changed
- Tokenomics: hardcoded fallback pricing for Opus 4.8 + 4.7 ($5/$25 standard, $10/$50 fast). LiteLLM live pricing still wins when reachable

### Fixed
- Permission Attention Tray wiring: v1.5.10 had injectHooks disabled and the gateway only matched a 'PermissionRequest' event Claude Code never fires. v1.5.11 re-enables hook injection per Claude session, ties the gateway to the real PreToolUse hook for Bash, and updates the disposition rule so the tray only fires for the high-risk patterns (rm -rf, sudo, force-push, dd, mkfs, chmod 777, fork bombs)

## [1.5.10] - 2026-05-28

> V2 UX uplift across Tokenomics, Insights, Logs, Settings, and Agent Hub -- plus a new Permission Attention Tray for high-risk Bash prompts. Insights drops its iframe and renders natively, Logs paginates large buffers, and Tokenomics gains a Project / Account / Model group-by lens.

### Added
- Permission Attention Tray: high-risk Bash commands (rm -rf, dd, mkfs, force-push, etc.) now stack as toasts in the top-right corner. Keyboard shortcuts let you approve or reject without scrolling back to the prompt; auto-allow handles read-only commands transparently
- Tokenomics: new Group by lens (Project / Account / Model) pivots the breakdown panel + sessions table without re-running anything

### Changed
- Insights: native renderer replaces the iframe + injected dark theme CSS, so the report loads faster, follows your theme cleanly, and inherits the V2 surface tokens
- Logs: chunked virtualization (500 entries per page with a Load older button) plus incremental filter diff -- big session logs no longer freeze the UI
- Settings and Agent Hub: V2 primitive pass (StatusDot, MetricChip, SectionLabel, Kbd) and accent-token rails for tab + filter selection
- TitleBar and Session Status Strip lifted onto the V2 raised-surface tier so they read as a single instrument cluster against the chrome below

### Fixed
- Cloud agent status colours now go through semantic tokens; status dot uses the StatusDot primitive (no more broken hex+alpha concat on the box-shadow)

## [1.5.9] - 2026-05-27

> Account labels are now user-managed -- you set them once in Settings and tag any session by right-click. The v1.5.7 auto-detected email chip was structurally unreliable (the field it read is global, not per-session) and has been removed.

### Added
- Settings > General > Account Aliases lets you keep a short list of email + alias rows; right-click any session in the sidebar to tag it with one. The alias shows after the project name in non-bold text

### Fixed
- Removed the per-session account-email chip from the session header and status strip -- it was reading a global file and could display the wrong account when you switched logins in another session
- Use this repo: clicking on a freshly-spawned session now persists correctly instead of silently doing nothing (regression introduced in v1.5.8 where the session state had not yet been flushed to disk before the IPC write)

## [1.5.8] - 2026-05-27

> Three bug fixes: 'Use this repo' in the auto-detect banner now persists across restarts and skips the Settings detour when you are already authed; the Codex MCP server's 'Session not found' 404 now logs diagnostics and returns an actionable recovery message.

### Changed
- Conductor MCP /messages 404 now logs the requested transport id, active-transport count, sample ids and user-agent, and returns a multi-line recovery message instead of a bare 'Session not found' (helps when Claude reports the Codex review tool as unavailable mid-session)

### Fixed
- Clicking 'Use this repo' in the auto-detect banner now writes the repo to the parent saved config (not just the live session), so the selection survives an app restart
- When at least one GitHub auth profile already exists, 'Use this repo' enables the integration in place and auto-picks a matching profile by repo or username -- no more bounce to the Settings tab

## [1.5.7] - 2026-05-27

> Your account email is back in the status line and session header -- coloured per account -- and you can now pin a fixed colour to any account in Settings. The Update pill also appears on its own now, without needing a restart.

### Added
- Assign a fixed colour to any account email in Settings > General > Account Colours. Detected accounts are listed automatically, or add one manually; the chosen colour tints that account's email everywhere it shows

### Changed
- The app now re-checks for updates periodically and when the window regains focus, so the Update pill appears on its own instead of only after a manual restart

### Fixed
- The active account email is shown again in the per-session status line and the session header, coloured per account -- it was dropped during the V2 shell refactor

## [1.5.6] - 2026-05-26

> Identity colours now span the full hue wheel so sessions are instantly distinguishable, the GitHub panel slides in when shown, and a few first-launch papercuts are fixed.

### Changed
- Identity colours are re-tuned across the whole colour wheel (blues, teals, greens, ambers, oranges, roses, purples) so saved configs and active sessions are instantly distinguishable in the left rail, tabs, and inactive dots -- not all variations of purple
- The GitHub panel now slides in and fades when shown, and the collapsed floating logo button fades in (both respect reduced-motion)

### Fixed
- The Claude service-status pills (Code / Claude.ai) now appear immediately on launch instead of staying blank until the first background poll minutes later
- Pasting an image with Alt+V now works on the first try -- previously the first attempt after copying could report 'no image detected' until you typed something (a Windows clipboard timing quirk)

## [1.5.5] - 2026-05-26

> Bottom-region rework from UAT: the per-session status line now sits directly above the command rows, CLI/version is a slim status bar at the bottom-left, and the GitHub panel ends above the command rows with a floating logo button when collapsed.

### Changed
- The per-session status line (model, tokens, context, rate limits) and the Mode / Model / Compact / Restart controls now sit directly above the command rows, where the old context bar lived
- CLI, version and channel are now a slim global status bar pinned to the bottom-left of the window, spanning the full width -- separate from the per-session status line
- When the GitHub panel is collapsed it is now a floating GitHub-logo button in the top-right corner instead of a thin vertical bar (with a coloured hover)
- The update notification is no longer duplicated. The large 'Update Available' card is gone; the status-bar Update pill gently pulses when an update is ready
- Command chips and the Mode / Model / Compact / Restart controls restyled into one consistent set; the model name shows properly and Restart is set apart

### Fixed
- The GitHub panel no longer stretches down past the status line and command rows. It ends above them, beside the terminal
- The 'New: GitHub sidebar' onboarding popup no longer reappears on every launch once you have a GitHub account configured

## [1.5.4] - 2026-05-26

> V2 shell polish from first-look feedback: the bottom instrument bar now sits under the terminal only, inactive sessions keep their identity colour, and the global/custom command rows follow the theme.

### Fixed
- The bottom instrument bar is now scoped to the content area instead of spanning the full window width underneath the sidebar
- Inactive sessions keep a muted identity-colour rail, so you can still tell sessions apart at a glance; the selected session shows the full rail, tint, and border
- Global and custom command rows now use the theme's surface tokens instead of a fixed dark background, so they follow light and dark correctly

## [1.5.3] - 2026-05-26

> V2 command-center shell -- a ground-up visual redesign: dense session cards, a single bottom instrument bar, a cleaner header and terminal framing, light/dark theming, and per-session identity colours.

### Added
- New 'Command Workbench' shell. The session list is rebuilt as dense two-line cards with an unmistakable selected state (identity rail, tint, elevation, bold name, chip); health reads only as a status dot and pill; keyboard focus is a quiet dashed ring distinct from selection
- Single bottom instrument bar replaces the old status bar, the per-terminal context bar, and the dead toolbar: runtime (CLI, version, channel, update) on the left, live session telemetry inline in the middle, and Mode / Model / Compact / Restart controls on the right
- Per-session identity colours, resolved per theme, shown consistently on cards, tabs, and the header accent -- a curated non-status palette that never collides with running/warning/error status or the teal focus ring. Legacy session colours are migrated once, with a dismissible notice
- Light and dark themes with a one-click Light/Dark flip in the title bar; the full Dark / Light / System choice lives in Settings
- A passive breadcrumb strip in the header (working directory + detected repo), a quieter info-style repo auto-detect suggestion, and a collapsible command bar with neutral command chips

### Changed
- Context-aware empty state: with saved configs you get launch cards plus 'Show all configs'; with none, a clear 'Create a terminal config' action. Saved configs are reachable by keyboard, not hover-only
- Terminal container framing -- comfortable padding and a real left gutter so text no longer crowds the edge

### Fixed
- Theme toggle no longer shows duplicate icons or dead clicks -- every click reliably and visibly changes the theme
- Session attention pulse no longer re-fires when you simply switch away from a session; it only re-arms on genuine new keyboard input, not focus or mouse reports
- New branded startup splash

## [1.5.2] - 2026-05-24

> Per-session account attribution -- see which Claude/Codex account each session and dollar belongs to. Plus the Electron 38 engine upgrade.

### Added
- Per-session account attribution. The active account email now shows in the context bar, coloured deterministically per account, so you can tell at a glance which login a session is running under. Works for both Claude (read live from ~/.claude.json) and Codex (decoded from the session JWT)
- Tokenomics page gains an Account filter. Slice spend by account email, or by (Mixed) and (Unknown) for sessions that span logins or predate attribution
- Account attribution back-fill wizard. Historic sessions recorded before this release are bucketed by config and suggested an account from your ~/.claude backup timeline -- confirm, override, or mark mixed. Runs once on first launch and is re-openable from the tokenomics page

### Changed
- Removed the global account picker from the title bar. Attribution is now per-session and automatic -- no manual switching, and historic spend is never silently re-stamped to whoever is logged in now
- Electron 33 to 38 engine upgrade (Chromium 132 to 140). Newer rendering engine and security baseline under the hood

### Fixed
- Codex sessions no longer open to a blank terminal on Windows. ConPTY does not do PATH lookup, so the bare 'node' spawn failed silently -- now resolved to a full node.exe path
- Codex MCP handshake now speaks streamable HTTP alongside SSE, so the conductor tools (vision, codex review) connect correctly under Codex CLI 0.128+
- Codex resume picker reads the newer 0.133 rollout format, so resuming a Codex session lists the right sessions with readable labels instead of '(continued session)'
- GitHub sidebar can be collapsed when open, and its per-session enablement now persists across app restarts

## [1.5.1] - 2026-05-08

> Codex provider, mega release

### Fixed
- Removed the peak/off-peak indicator -- Anthropic no longer differentiates peak hours in their rate-limit policy, so the badge was reporting outdated information

## [1.4.3] - 2026-04-29

> New branded splash now actually shows on launch, plus a refreshed README with v1.4 feature highlights

### Changed
- README overhaul. Branded splash at the top, six new feature highlight cards (Excalidraw, Combined Mode, Insights, Logs, GitHub sidebar, Vision), accurate v1.4 feature audit, dedicated 'What's New' section, corrected installer naming, and a 'Defence in Depth' security subsection covering daily CONFIG backups

### Fixed
- Splash window now displays the new branded artwork. The 1.5 MB PNG was being inlined into a data: URL that exceeded Electron's loadURL size limit, so the window was created but never reached ready-to-show. Switched to writing the wrapper HTML to a temp file and loading via loadFile -- works for any image size

## [1.4.2] - 2026-04-28

> Safety-net daily backups of your CONFIG directory -- never lose a session list to a corrupted write again

### Added
- Daily auto-backup of CONFIG/*.json under CONFIG/_backups/YYYY-MM-DD/ on every app launch. Last 7 days kept, prunes older. Recovery is a manual copy back into CONFIG/ -- but the data is always there if anything goes sideways

### Fixed
- Capture-training script no longer destroys real config data on cleanup. PID lock prevents concurrent captures; cleanup only restores files it explicitly backed up; never blind-deletes by filename match
- Memory frontmatter writer now produces valid YAML for values containing backslashes, newlines, and other control chars. Previously only escaped quotes -- anything else round-tripped as malformed YAML. Switched to JSON-stringify which is a strict subset of YAML 1.2's double-quoted scalar grammar

## [1.4.0] - 2026-04-24

> GitHub sidebar -- PR, CI, reviews, linked issues, and session context next to the terminal

### Added
- New GitHub sidebar. Collapsible right panel that shows the PR for your current branch, CI runs, reviews, linked issues, local git state, and a session-context summary of what this terminal is working on
- Sign in with GitHub via OAuth device flow, fine-grained PAT, or gh CLI adoption. Nothing runs until you opt in per session
- Per-session enable with repo auto-detection banner. Ctrl+/ (Cmd+/ on Mac) toggles the panel
- PR-body reference scanning. Closes/fixes/resolves #N and owner/repo#N refs in a PR body all surface in the session context
- Notifications mini-section with mark-read, plus rate-limit and expiry banners on your auth profiles
- First-launch onboarding modal for the GitHub sidebar, with a Set up now button that deep-links into the GitHub settings tab

### Changed
- HTTP Hooks Gateway plumbing. Opt-in loopback 127.0.0.1 listener that receives tool-call, permission, and lifecycle events from your Claude Code sessions via per-session UUID secrets. No UI in this release - it's the foundation for desktop notifications and external automations in upcoming versions. Toggle under Settings > GitHub
- What's New modal fade-out now uses a shared 200 ms constant matched to the Tailwind transition, so the animation never truncates

### Fixed
- Right-click paste in terminals now respects bracketed-paste mode. Pasting multi-line text into Claude Code (or any other app that enables the mode) lands as a single atomic paste instead of submitting on the first newline
- Session labels no longer leak into Claude as user prompts. Dropped the --name CLI flag whose value was being split by Windows shell quoting, sending part of the label as the first message

## [1.3.1] - 2026-04-15

> First public release -- open-sourced on GitHub

### Added
- Command bar sections: drag commands into named sections, right-click to rename/delete, custom text colors, independent Claude/Partner row sections
- SSH statusline now shows full second line (rate limits, extra spend, peak/off-peak) -- fetches from Anthropic API on the remote
- Insights report links now open in your system browser instead of showing blank pages

### Changed
- Tips updated for new section features with trackUsage calls
- Pre-release checklist prompt added to release script

### Fixed
- SSH sessions now auto-start Claude (was broken for sessions without a post-connect command)
- SSH setup script no longer echoes binary text -- suppressed with stty
- Logs tab no longer freezes the UI -- async file reads with loading spinner
- Memory manager: 'originSessionId' recognized as valid field, warnings now expandable
- Insights KPI extraction: prompt piped via stdin instead of fragile shell arguments

## [1.2.166] - 2026-04-08

> Branching model: beta + main with promote flow

### Added
- New `npm run promote` command merges the beta→main PR and ships a stable release at the same version as the current beta
- New --no-bump flag on the release script reuses the current package.json version instead of incrementing -- used by the promote flow to keep beta and stable version numbers aligned
- New --ff-only and --yes flags on the promote script for partial/automated runs

### Changed
- New branching model: all feature work happens on the `beta` branch; the `main` branch is stable-only and receives fast-forwards from beta
- Release script now enforces branch ↔ channel correspondence -- --stable must run on main, --beta/--dev must run on beta (bypass with --skip-branch-check in emergencies)

## [1.2.165] - 2026-04-08

> Release script hotfix: cross-platform sleep + proper workflow watching

### Changed
- Run-ID detection picks the newest workflow_dispatch run regardless of branch, so the filter doesn't miss the just-dispatched run due to API pagination lag

### Fixed
- Local release script now uses Node-native sleep instead of shelling out to `timeout`/`sleep`, which was silently failing inside execSync and preventing the script from finding the dispatched workflow run ID
- Release script now surfaces real errors from the run-ID polling loop instead of swallowing them -- gives a useful hint if GitHub API is unreachable

## [1.2.164] - 2026-04-08

> Unified release pipeline + channel label on update button

### Added
- Check for Updates button now shows the active channel -- 'Check for Beta Updates' / 'Check for Stable Updates' / 'Check for Dev Updates' -- so you always know what you're checking against without opening the dropdown

### Changed
- Release script now dispatches the GitHub Actions workflow for canonical dual-platform builds (Windows EXE + macOS DMG, both signed/notarized, both VirusTotal-scanned, single release with checksums) instead of doing a Windows-only local build
- Local release script does fast smoke checks (typecheck + unit tests + build) for fast feedback before pushing to CI, then watches the workflow run to completion and verifies both .exe and .dmg are attached
- Release script now supports stable / beta / dev channels via --stable / --beta / --dev (default: interactive prompt with beta as fallback)

## [1.2.163] - 2026-04-08

> SSH statusline + unified MCP image transport + dual service status indicator

### Added
- Image paste, snap, and storyboard now work in BOTH local and SSH sessions via the conductor-vision MCP fetch_host_screenshot tool -- one unified code path, no path-vs-base64 hacks
- vision_screenshot returns inline image content directly -- no second Read tool call needed to view the captured browser screenshot
- Conductor MCP server now starts at app launch independent of browser/vision config so fetch_host_screenshot is always available
- Title bar service status redesigned: separate Claude Code + Claude.ai pills with colored dots, plus API status surfacing only when degraded

### Changed
- All screenshot capture sites cap longest edge to 1920px and use JPEG q85 (q78 for storyboard frames) to reduce token cost
- Clipboard paste regression fixed -- was sending raw base64 to the PTY, now uses saveImage path through the MCP fetch tool

### Fixed
- SSH statusline now updates: a tiny shim deployed to the remote ~/.claude emits an OSC sentinel via /dev/tty that the host parses out of the PTY stream (no SMB mount needed)
- 'Got it' tip button now actually clears the tip pill from the session header (markTipActed clears currentTipId)
- Snap, storyboard, and clipboard image resize now preserve aspect ratio -- was previously distorting non-square images by passing both width and height to nativeImage.resize()

## [1.2.162] - 2026-04-07

> Update system refactor: GitHub-only with stable/beta/dev channels + PTY dedupe

### Added
- Update checker now polls GitHub releases directly instead of a local WebSocket server
- New update channel selector next to Check for Updates button -- stable / beta / dev with full keyboard accessibility
- Dev channel for experimental builds (alongside existing stable and beta)

### Changed
- Update checker works without gh CLI once the repo is public (tries public GitHub API first, falls back to gh CLI only when needed)
- Safer update downloads: HTTPS-only redirects, Windows retry safety (unlinks stale files before rename), no shell injection risk
- Proper prerelease ordering (beta.2 > beta.1, final > beta)
- CI workflow on every PR -- typecheck, tests, build on both Windows and macOS

### Fixed
- Duplicate Claude prompts: PTY now suppresses identical submitted payloads within 300ms (prevents double-sends that triggered rate limits)

## [1.2.161] - 2026-04-07

> Intelligent tips system with 26 seed tips and transparency disclosures

### Added
- Animated tip pill in the session header shows contextual, one-per-session feature discovery hints
- Clicking a tip opens a platform-aware modal with full details, optional navigation, and dismiss/silence controls
- New Transparency category: explicit tips about statusline injection, Vision MCP, session logging, credential storage, resources folder, and all network activity
- Usage tracking persists to CONFIG/usage-tracking.json -- tips intelligently skip features you've already used or show 'did you know' variants
- Toggle 'Show intelligent tips' in Settings > General to disable the system

### Changed
- Platform-aware tip copy: Partner Terminal, Credential Storage, Resources Folder, and Session Logs tips show correct Windows vs macOS paths

## [1.2.160] - 2026-04-07

> Guided first-run config + terminal column fix

### Added
- New users see a 'Get Started' card with a guided split-view to create their first config with inline help

### Fixed
- Terminal column mismatch: wait for custom fonts to load before computing cols (no more text fragments on the right edge)

## [1.2.159] - 2026-04-07

> First CI/CD release: parallel Windows + macOS builds with signing

### Added
- GitHub Actions workflow builds Windows EXE and macOS DMG in parallel
- macOS DMG is code-signed and notarized via Apple Developer ID

### Changed
- Tour walkthrough consolidated to 7 focused steps with matching screenshots

### Fixed
- Splash screen now shows before main window renders
- CLI setup dialog now works on macOS via login shell PATH
- Setup dialog no longer crashes with null ResizeObserver target

## [1.2.158] - 2026-02-11

> Maintenance release with internal improvements

### Changed
- Internal code maintenance and stability improvements

## [1.2.68] - 2026-02-11

> Automated release pipeline with Claude CLI, VirusTotal, and GitHub Releases

### Added
- Release pipeline now auto-generates changelog and release notes via Claude CLI
- VirusTotal scan of installer with results linked in GitHub Release
- SHA-256 checksums generated and attached to each release
- GitHub Releases created automatically with installer download

### Changed
- Old installer versions auto-cleaned from project root on each release
- npm audit pre-check blocks release if critical vulnerabilities found

## [1.2.67] - 2026-02-08

> Platform v9 theme, rate limits, enriched statusline, config improvements

### Added
- Rate limit tracking -- 5-hour and weekly usage with colored dot bars, reset times, and extra usage cost shown in context bar
- Enriched context bar -- now shows model name, token count (135k/200k), context %, cost, lines changed, and session duration
- Config right-click menu now includes Edit and Delete options alongside group management

### Changed
- New platform v9 dark theme -- deeper blue-black backgrounds replace the old purple-tinted Catppuccin palette
- Config items show Claude/Shell badges and colored left borders. Active tabs have colored bottom border

### Fixed
- Command button context menu no longer truncates at window edge -- opens upward when near bottom

## [1.2.36] - 2026-02-07

> Insights fix, command button fix, update reliability

### Fixed
- Insights now works -- /insights runs via PTY with proper TTY instead of headless spawn that hung forever
- Custom command buttons no longer re-fire when pressing Enter -- buttons no longer steal keyboard focus
- Update process simplified -- copies installer to Downloads, kills PTYs, launches installer, exits immediately

## [1.2.24] - 2026-02-07

> Debug logging overhaul, input protection, crash recovery

### Changed
- Debug toggle now controls verbose app logging instead of screenshot capture -- logs persist across updates
- Log rotation increased to 10MB with 3 backup files for better diagnostic history
- Insights timeout increased from 5 to 10 minutes
- Error boundary catches renderer crashes and shows error with recovery button instead of blank screen
- Verbose PTY lifecycle logging (spawn, exit, kill) for debugging session issues

### Fixed
- Restored image paste handler -- clipboard images saved as JPEG (max 1920px, 85%) with file path sent to Claude
- Right-click in terminal pastes clipboard text when no text is selected
- Input bar blocks multi-char text when Claude is asking a question -- prevents losing typed content
- Image paste debounced (3s) to prevent duplicate sends via Alt+V or Ctrl+V

## [1.2.20] - 2026-02-06

> Config and session groups with collapsible tree view

### Added
- Group saved configs into named groups -- collapsible tree view in sidebar
- Launch all configs in a group at once with the group play button
- Active sessions auto-group based on their config's group
- Right-click configs to move between groups or create new ones
- Group field in config dialog for assigning during create/edit

### Fixed
- Context remaining indicator now works for SSH sessions (accumulation buffer for chunked data)

## [1.2.5] - 2026-02-06

> Image optimization, yellow cursor fix, and update button fix

### Fixed
- Clipboard images (Alt+V) now resized to max 1920px and saved as JPEG -- drastically reduces context usage
- Screenshot capture also switched from PNG to JPEG for smaller files
- Yellow cursor block eliminated by stripping yellow background color sequences
- Screenshot dropdown labels render properly (SVG icons instead of broken Unicode)
- Update button now runs pre-built installer instead of rebuilding from source

## [1.2.3] - 2026-02-06

> Smart insights with AI-powered analysis and actionable summaries

### Added
- KPI extraction now uses smart Claude skill that compares to previous run and produces actionable bullet points
- Insights sidebar shows improvements (green), regressions (red), and suggestions (purple) at the top

### Changed
- KPI format is now fully dynamic -- the skill decides categories, metrics, and lists without hardcoded schemas
- What's New modal now triggers on version change, not every build

## [1.2.2] - 2026-02-06

> Screenshot button redesign, input persistence, and release automation

### Added
- npm run release -- single command for full build, package, and update notification

### Changed
- Screenshot button restyled to match app design (no more garish cyan)

### Fixed
- Input text no longer lost when switching between sessions and other views

## [1.2.1] - 2026-02-06

> Better insights rendering, screenshot button fix, and clipboard paste fix

### Added
- CLI availability indicator (green/red dot) in status bar

### Changed
- Insights report now renders with full Catppuccin dark theme matching the app

### Fixed
- Screenshot button replaced with clean SVG icon instead of emoji
- Ctrl+V paste no longer intercepts clipboard images -- screenshot workflow uses right-click only
- Stuck insight runs automatically marked as failed on app restart
- Restart button now works for SSH/remote sessions (kills old PTY before re-spawning)

## [1.2.0] - 2026-02-06

> Insights analytics with KPI tracking and trend comparison

### Added
- Insights integration: run claude /insights from the sidebar and view reports in-app
- KPI extraction via Claude headless with automatic trend comparison between runs
- Insights archive with history browsing and versioned reports
- KPI sidebar showing metrics grouped by category with trend arrows
- Auto-seeds existing report on first launch so your data is immediately available

### Fixed
- Update process now properly rebuilds, runs the installer, and relaunches the app

## [1.1.0] - 2026-02-05

> Session restore, Docker screenshot support, and graceful shutdown

### Added
- Sessions are now saved on close and restored on launch with /resume
- Graceful shutdown sends /exit to Claude before closing
- Screenshots now work in Docker containers via docker cp
- Shell-only terminals (without Claude) option added
- Push-based update notifications via WebSocket

### Changed
- Build timestamp shown in status bar for version tracking
- Expanded color palette with 24 vibrant colors

### Fixed
- Log viewer now properly displays terminal logs
- Yellow cursor issue resolved by hiding cursor layer

## [1.0.0] - 2026-02-01

> Initial release

### Added
- Multi-session Claude Code terminal management
- SSH session support with password authentication
- Custom commands per session/config
- Session logging with history viewer
- Tab attention indicators for waiting prompts
- Context usage tracking via statusline API

[2.1.3-beta.42]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.42
[2.1.3-beta.41]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.41
[2.1.3-beta.40]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.40
[2.1.3-beta.39]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.39
[2.1.3-beta.38]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.38
[2.1.3-beta.37]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.37
[2.1.3-beta.36]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.36
[2.1.3-beta.35]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.35
[2.1.3-beta.34]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.34
[2.1.3-beta.33]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.33
[2.1.3-beta.32]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.32
[2.1.3-beta.31]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.31
[2.1.3-beta.30]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.30
[2.1.3-beta.29]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.29
[2.1.3-beta.28]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.28
[2.1.3-beta.27]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.27
[2.1.3-beta.26]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.26
[2.1.3-beta.25]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.25
[2.1.3-beta.24]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.24
[2.1.3-beta.23]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.23
[2.1.3-beta.22]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.22
[2.1.3-beta.21]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.21
[2.1.3-beta.20]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.20
[2.1.3-beta.19]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.19
[2.1.3-beta.18]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.18
[2.1.3-beta.17]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.17
[2.1.3-beta.16]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.16
[2.1.3-beta.15]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.15
[2.1.3-beta.14]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.14
[2.1.3-beta.13]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.13
[2.1.3-beta.12]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.12
[2.1.3-beta.11]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.11
[2.1.3-beta.10]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.10
[2.1.3-beta.9]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.9
[2.1.3-beta.8]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.8
[2.1.3-beta.7]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.7
[2.1.3-beta.6]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.6
[2.1.3-beta.5]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.5
[2.1.3-beta.4]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.4
[2.1.3-beta.3]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.3
[2.1.3-beta.2]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.2
[2.1.3-beta.1]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.3-beta.1
[2.1.2]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.2
[2.1.1]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.1
[2.1.1-beta.3]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.1-beta.3
[2.1.1-beta.2]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.1-beta.2
[2.1.1-beta.1]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.1-beta.1
[2.1.0]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0
[2.1.0-rc.17]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.17
[2.1.0-rc.16]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.16
[2.1.0-rc.15]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.15
[2.1.0-rc.14]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.14
[2.1.0-rc.13]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.13
[2.1.0-rc.12]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.12
[2.1.0-rc.11]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.11
[2.1.0-rc.10]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.10
[2.1.0-rc.9]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.9
[2.1.0-rc.8]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.8
[2.1.0-rc.7]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.7
[2.1.0-rc.6]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.6
[2.1.0-rc.5]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.5
[2.1.0-rc.4]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.4
[2.1.0-rc.3]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.3
[2.1.0-rc.2]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.2
[2.1.0-rc.1]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-rc.1
[2.1.0-beta.17]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.17
[2.1.0-beta.16]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.16
[2.1.0-beta.15]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.15
[2.1.0-beta.14]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.14
[2.1.0-beta.13]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.13
[2.1.0-beta.12]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.12
[2.1.0-beta.11]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.11
[2.1.0-beta.10]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.10
[2.1.0-beta.9]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.9
[2.1.0-beta.8]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.8
[2.1.0-beta.7]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.7
[2.1.0-beta.6]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.6
[2.1.0-beta.5]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.5
[2.1.0-beta.4]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.4
[2.1.0-beta.3]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.3
[2.1.0-beta.2]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.2
[2.1.0-beta.1]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.1.0-beta.1
[2.0.0-rc.2]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.0.0-rc.2
[2.0.0-rc.1]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.0.0-rc.1
[2.0.0-beta.6]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.0.0-beta.6
[2.0.0-beta.5]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.0.0-beta.5
[2.0.0]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v2.0.0
[1.5.45]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.45
[1.5.44]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.44
[1.5.43]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.43
[1.5.42]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.42
[1.5.41]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.41
[1.5.40]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.40
[1.5.39]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.39
[1.5.38]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.38
[1.5.37]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.37
[1.5.36]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.36
[1.5.34]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.34
[1.5.33]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.33
[1.5.32]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.32
[1.5.31]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.31
[1.5.30]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.30
[1.5.29]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.29
[1.5.28]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.28
[1.5.27]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.27
[1.5.26]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.26
[1.5.25]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.25
[1.5.23]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.23
[1.5.19]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.19
[1.5.18]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.18
[1.5.17]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.17
[1.5.16]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.16
[1.5.15]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.15
[1.5.14]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.14
[1.5.13]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.13
[1.5.11]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.11
[1.5.10]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.10
[1.5.9]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.9
[1.5.8]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.8
[1.5.7]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.7
[1.5.6]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.6
[1.5.5]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.5
[1.5.4]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.4
[1.5.3]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.3
[1.5.2]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.2
[1.5.1]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.5.1
[1.4.3]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.4.3
[1.4.2]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.4.2
[1.4.0]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.4.0
[1.3.1]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.3.1
[1.2.166]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.166
[1.2.165]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.165
[1.2.164]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.164
[1.2.163]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.163
[1.2.162]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.162
[1.2.161]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.161
[1.2.160]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.160
[1.2.159]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.159
[1.2.158]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.158
[1.2.68]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.68
[1.2.67]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.67
[1.2.36]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.36
[1.2.24]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.24
[1.2.20]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.20
[1.2.5]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.5
[1.2.3]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.3
[1.2.2]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.2
[1.2.1]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.1
[1.2.0]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.2.0
[1.1.0]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.1.0
[1.0.0]: https://github.com/nubbymong/ai-code-conductor/releases/tag/v1.0.0
