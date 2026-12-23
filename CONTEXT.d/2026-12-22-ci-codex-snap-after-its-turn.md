## 2026-12-22 -- The paste check's Codex Snap waits for the turn before it to be over

**The red.** `Remote helper e2e (windows-x64)`, check 7 of `tests/live/remote-paste.live.ts`: the Snap into the Codex tab answered busy. The screen it left was
an idle composer, which the app's reader reads ready and empty; only a spinner window title makes it busy. The next check's wait then set a stale spinner title
aside, with no turn in between, so one was standing after the Alt+V turn. This is the recorded behaviour of Codex on a Windows machine: one more spinner title
after the turn's end, held as busy until nothing has set a title for 15 s. The door waits 5 s for a ready composer.

**What changed (the check only).** The check looked at the prompt as soon as the model had the request, which can be before the turn's end. It now waits for the
turn's answer and for the output to stop, then asks for the prompt as before, and that wait passes only where the door would. A paste that is not sent now also
notes the title reading. No paste is repeated and no limit is raised.

**Not changed, and still true.** A Snap made within those 15 s on such a machine is answered busy, and says to press Alt+V in the session.
