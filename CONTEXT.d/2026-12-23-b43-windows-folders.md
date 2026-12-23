## 2026-12-23 -- beta.43: folders with accents on Windows, a drive that is away at the picker, two readings

**Folders with accents (Windows).** The app read its two folders from what
reg.exe prints, which is in the console's code page and was read as UTF-8.

- Read on the hosted windows-2025 and windows-11-arm machines (code page 437,
  CI run 51356223074): an accented letter came back as U+FFFD; in a Polish name
  the barred L and the accented z came back as a plain L and z; a curly
  apostrophe came back as a plain one; Japanese, Chinese, Cyrillic and emoji
  came back as "?". Plain ASCII, %, !, & and a drive root came back as
  written.
- `reg.exe export` of the key to a file gave the name as saved (UTF-16LE with
  BOM, 1192 bytes for the recorded key, the same bytes as the tests' stand-in).
- Cost, 20 runs each: x64 query median 16.3 ms (longest 18.7), export with the
  read and the removal 20.6 ms (33.8); arm64 24.1 ms (25.4) and 29.5 ms (35.8).

The mend: one reader, `readKey`, exports the key to a file of its own in the
temp folder, reads only that key's own REG_SZ values and removes the file on
every path. When the export fails, the query follows: a key it does not find is
not there; a plain ASCII value with no question mark is taken as printed; any
other is unknown. Unknown takes the road of a reg.exe that did not answer: the
start stops with the sentence it had, and nothing is written, copied or deleted.
The migration reads each key once, and an earlier key that is not there is not
asked for again in the run. reg.exe starts: 2 for the folders at start, 4 for
the migration (new install, or oldest key gone, whatever the number of values),
1 or 2 for a later read of a value set nowhere.

Left: the export fails AND the console swapped a letter for a plain one (the
curly apostrophe, for one). That value is taken as printed. No value an earlier
start copied wrong is repaired; what the app made meanwhile stays where it was
made.

**A drive that is away, at the picker.** Two folder names that differ only in
capitals had their real paths asked of the disk even after the launch check of
one had timed out. A real path is now asked only when both checks answered
clean; otherwise they are compared by spelling. The case twin is checked before
the comparison. Proven with a faked check, not on a real mapped drive.

**A plain terminal at ssh's password prompt (reading, nothing built).** On the
hosted windows-x64 machine (10.0.26100, Windows PowerShell, the app's own
terminal start), five tries: kill() took 3 to 4 ms, the event loop's longest
stop 16 to 17 ms, the shell was gone after 85 to 95 ms, and the one ssh.exe
running at the prompt was gone after each close. At a plain prompt: 3 ms, 16 to
17 ms, 59 to 64 ms. All under the 500 ms that would have asked for a mend (CI
run 51356223074). SSH tabs run through the session helper's own ssh, which is
no console terminal, so from beta.44 nothing of this fault is left on any tab.
Where the session helper carries a local tab, its close is not made on the main
thread; the main process's own close was the route measured.

**Sign out after a failed sign-in.** A sign-in that fails leaves the account
reading signed out, and the menu offered Sign out only to the others. The
account's view now says the sign-in failed, and Sign out is offered then too. An
account that never tried has no such item. The mark is set only when the tool's
sign-in ran and did not sign the account in: not after a try refused before it
started (another browser sign-in running, a refused key, a held account), and
not after one the user cancelled. The mark is kept in memory only: after
a restart it is gone until a sign-in fails again. Sign out with a tab of that
account open is refused, and the window says "This account is in use (1).
Running now: 1 session."

**The Codex sign-in file (reading, no mend).**
Real CLI 0.153.4 and 0.155.1 on the hosted windows-2025 machine, a made-up
API key on standard input, no browser (CI runs 51356223074 and 51360302386;
the two versions answered the same).

- Writes: an empty folder; over its own file; a file with a second name; a file
  another user owns, rights as they were; the folders as the app prepares them,
  before the first sign-in and again with the file there; while node holds the
  file open for reading, as the app reads it; two sign-ins at once; the password
  store setting; the default home.
- "Access is denied. (os error 5)": a read-only file, and a file this user may
  only read. Codex's sign out then removes it, and a sign-in again writes.
- "used by another process. (os error 32)": another program holds the file open
  without sharing writes. Sign out fails the same way while it is held.

So neither the app's folder rule nor its reader is the cause, and nothing was
mended. The default home (CODEX_HOME not set) signs in the same way; the other
states were tried only in a folder CODEX_HOME names. Source at both versions'
tags: the API-key road and the browser road save through one function
(`save_auth`, which opens auth.json to truncate and write it), and the browser
road says "credentials could not be saved locally" when that step fails, or when
it cannot read the token it was given. The browser road itself was not run.

**ADR-009 note.** Sensitive: the start path (reg.exe with fixed arguments, one
file in the temp folder) and Sign out offered in one more case. No adversarial
pass was run by the author.

**Not checked.** The browser sign-in road; what else may hold the sign-in file
(a sync tool, a virus scanner, a running Codex); a real mapped drive; a registry
export that fails on a real machine (faked in the tests).

**Left for the lane's last PR:** the surface lines below (known issues,
changelog, then `npm run changelog`).

### Surface lines

- Known issue that goes: "On Windows, the app does not find its data or
  resources folder when the full path of that folder holds a character other
  than a plain English letter, a digit or ordinary punctuation..." (the whole
  entry).
- Sentence that goes, in the known issue "Status line, resume list or Codex
  hooks missing when the resources folder is on a FAT drive or a network share
  that cannot keep file permissions": its last one, "On Windows, if the name of
  your user folder holds a character other than a plain English letter, a digit
  or ordinary punctuation, choose a folder outside it instead (see the entry
  above about such folder paths)." The rest of the entry stays.
- Bullet that goes, in `docs/USER_GUIDE.md`: "**Configs, accounts and sessions
  look missing after a start (Windows):** ..." (the whole bullet).
- Said with the changelog line: "If you used the app while it could not find
  your folder, what you made then is in a folder whose name holds the changed
  characters. The app does not move or delete it."
- Changelog: "Fixed: on Windows, a data or resources folder whose path holds
  accents, a curly apostrophe or Chinese or Japanese characters is found."
- Changelog: "Fixed: a mapped drive that no longer answers no longer holds up a
  session's resume list after the app has given up on it."
- Changelog: "Fixed: Sign out is offered on an account after a sign-in that
  failed."
- Known issue that comes: "If a Codex sign-in ends with credentials could not be
  saved locally, Codex's sign-in file is read-only or another program has it
  open. Close that account's tabs, open Accounts, choose Sign out on that
  account, then sign in again. If Sign out fails too, the file is still open:
  close the program that has it, or restart the computer, and try again. If the
  account's menu has no Sign out, choose Sign in again first."
- Tip: none.
