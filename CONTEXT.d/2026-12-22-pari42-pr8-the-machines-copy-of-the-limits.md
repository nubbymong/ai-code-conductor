## 2026-12-22 -- A machine's own copy of the limits, and the rest of the Codex figures (2.1.3-beta.42, #828, #829, PARI42 PR 8)

A tab on another machine now shows the limits a local tab shows. The parity list (`tests/wp1/remote-parity.json`) moves D12, D15, D22,
D26, D30, D31 and D32 to `same`; D13 stays `different` for its two gaps (the Codex package's at every place, this computer included;
the holder reads every 15 seconds while a turn runs) and D34 stays `different` for one bound (a Codex file over 32 MiB shows no lines
or time). D8's reason now says a container tab is read and the start binding reaches the header. Counts: same 43 to 50, different 45 to
43, missing 31 to 26, places 268 to 275 (main's own questions of a remote session are now listed with the window's).
On the merged list, with the other work of this beta in it: same 50, different 43, missing 27, 120 entries, 280 places (the
sixth new entry, the user's own settings in an added account, came with #846's first part).

**The copy.** Claude Code saves its last `/usage` answer in its sign-in folder's config file. A holder offers the capability `limits`
(last in `HOLDER_CAPS`) and answers `limits.read` with `limits.report`: a closed shape, at most 16 limits, 128 bytes a text, 8 KiB a
report, percentages 0 to 100, from a regular file of the user's own of at most 5 MiB under the home folder, by the field mode's walk.
The app asks when a tab connects and when its windows change, at most once a minute for a machine (or container) and folder, and files
the copy only when its account id and its email agree with the tab's. A holder kept running since before the update offers no `limits`: after
attaching to one, the installed helper (0.5.0 or newer) is asked for the same through the field mode (name `usageLimits`), once, one
ssh call the start does not wait for. A start under such a helper also reads the Codex account's sign-in method through the claim key
`signIn.method`, whose answer is one of two words, `apiKey` or `account`; no start waits for it either, and it reaches only a tab
whose start stood. A tab on a container asks the copy once after its own sign-in notice.

**Codex.** From helper 0.5.0 the session-file read posts the newest report of each limit (at most 8, with the account's credits), the
lines its edits changed and the conversation's time, on Windows too; the holder reads it every 15 seconds while a turn runs, only when
the file grew. Of a file over 32 MiB the reports come from its last 32 MiB, and no lines or time are shown. The whole file is read at a
session's start, a prompt, a Stop and by the holder's look; a tool's event, before and after every call, reads its last 512 KiB. A look
that a Stop or a new turn overtook is not posted, and one last look follows a turn's Stop 15 seconds later unless a new turn has begun.
The status carries the helper's own clock (`now`), so the app dates each report by its own age; `limits` carries the time of the line
that gave it (`limits.at`), which dates the five-hour and weekly pair.

**From the review.** After an attach the app judges a machine's copy by the account the session was launched on: by its address
held here (while that is still the address the launch named: a profile that has signed in as another since gives no copy), or, for
one not held here, by a one-way digest of that address the launch record keeps (never the address); a session launched before the
digest was kept shows no copy for such an account until it is restarted. It also files a saved copy window by window by each one's
own time; drops an older ask's late answer; lets the newer statement of extra usage win, on or off, each at its own time; and
carries the extra usage's currency and decimal places. The Windows host now has the made-up-file case too, and both live cases
follow the report to the strip's fields. No live case holds an older holder: CI builds only this source, so that run waits for a
released helper of 0.5.0 to upgrade from; the path is covered by unit tests.

**A further review round.** A held profile that has signed in as another account since the launch gives no copy; a start's late
answer of how the sign-in pays is dropped once a sign-in in the session has moved the tab; with the helper's clock a Codex pair is
dated by `limits.at` alone, else its time is not known; and a conversation that starts outside a turn forgets the file of the one
before. None of the Rust tests of the limits line's time, of the last look after a `Stop` or of the forgotten file was seen red:
this PC has no Rust toolchain, and CI ran only the mended code.

**At the next merge check.** The same comparison now decides the profile, not only the copy: at an attach, a profile found by its
address that no longer has the address the launch named takes nothing of the kept session. No session stays open on it, the tab
does not take its label, and the tab's own windows are filed under nobody. A record with no digest, and a source that names its
account (Codex), are as before.

**The name, at the check after that.** "Does not take its label" held for the filing and not for the name: with no account here
for the session, the tab still carried the address the machine's folder read at the attach, and the bottom bar counted the
session's own figures under it. Now that address is shown only where it is the launch's (its digest); else the header says the
session was started on another account. A tab told why no account is named takes no stand-in from its launch profile. The next
start of the tab is still judged against the address that was read, and a sign-in inside the session counts as a change of
account.

**A whole read of a 32 MiB session file**, as the Rust test timed it on CI run 51009237015: a made-up file of 33,501,121 bytes and
8,796 lines, just written (so read from the system's cache), opened by the holder's walk, read whole and parsed, in a debug test
build, not the shipped release build. ubuntu-latest (x86_64) 2.5 s; windows-2025 2.6 s; windows-11-arm 3.8 s; macos-latest (arm64)
4.8 s; ubuntu-24.04-arm 5.2 s; the x86_64 macOS build on the arm64 macos-latest runner (under Rosetta) 8.0 s. The release build was
not timed.

**The helper's version number is not raised here** (the release step does it, as for earlier versions): until it reads 0.5.0 the
app's version-gated start reads stay off. The holder's own `limits.read` is by capability and works with this build's helper.

**Owed from earlier lanes, done here:** the header binding (PR 5); main's own remote-session questions in the finder and the two link
cases of the quarantined plugin-folder test (PR 7); and the plugin's skill no longer tells a session on another machine to render a
built site (version 1.5.1).

**Left for PR 9:** starting a reading on the machine (`claude -p "/usage"`), its new `term.launch` field and the timer that renews the
copy. Nothing of it is here.

**ADR-009 note (what this touches, what an attacker should try).** Boundaries: (1) the closed messages `limits.read` and
`limits.report` and the capability ack; (2) the one path under the home folder the app may name (the provider package's sign-in folder
and config file name), walked as the field mode walks it; (3) the keys that may leave the file (`fetchedAtMs`, `accountUuid`,
`limits[]` with group, kind, percent, reset time, severity and model name, and the extra usage's four figures with their currency and
decimal places), plus the account's id and email, and the helper's clock and the limits line's time beside a Codex status; (4) the
size bounds above; (5) the sign-in names compared (account id and email, both from the file); (6) the walk below the
Codex sessions folder on Windows (no link or junction but the account folder's own to the user's own sessions folder); (7) the one
new claim key and its two words; (8) the launch record on this computer (`tab-launch-accounts.json`), which now also holds the
digest of the launch account's address. Attacks to try: a path with `..`, an absolute path or a link out of the home folder; a file that
grows while it is read; a copy whose `accountUuid` is another account's; a second email in the same file; a figure outside 0 to 100;
a reset far in the future; an answer to an old request; a machine that names another account's address after an attach; a launch
record altered or written by an older build; a holder that did not ack `limits`; a tab on a container (only the
container's own file may be read). No adversarial pass is run here; it is held to the RC round.
