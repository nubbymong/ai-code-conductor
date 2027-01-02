## 2026-12-29 -- The installer check's first windowed case waits for a window that is up (#923, NSIS22)

Test only: tests/unit/main/installer-nsis-behaviour.test.ts. build/installer.nsh is unchanged.

**What failed.** "installer pass: closes this user's copies ..." now and then found its copy with a window ended after
the check's 5 seconds, though that copy closes on WM_CLOSE. Three CI runs, always the first copy with a window.

**Why.** In the probe the close was late, never lost. The first such window on a machine has Windows read its text
input and folder box code from disk: some 180 reads between the stand-in's "-ready", said in .onGUIInit, and its page,
and some 50 more until the window is shown. Until then the copy takes no message. With the disk kept busy by the probe,
one of the copy's reads took about 64 ms (median), and it made some 255 of them, one after the other, before its page,
which came 3 to 27 seconds after "-ready" (median 16). In all three runs the check had found 2 or 3 of the copy's windows, not the 5 it
has once its page is made.

**Measured on windows-2025, on a branch that is not kept.**
- 7,050 closes, idle and beside part 2 of the suite, some with the files dropped from memory first: every copy closed;
  9 took more than 5 seconds, 4 of them while the page was being made and 5 while shutting down after it
  (run 52425464481).
- With the disk kept busy and the files dropped from memory, 38 of 39 copies closed too late; with "-ready" said later
  and nothing else changed, none did, but 33 of 38 were not ready within the 10 seconds a case waits; after a copy that
  had opened and closed its window first, 0 of 68 failed (run 52430609717).
- The real case on such a disk: the file before the change failed 24 of 36 times, with the line of the three CI runs;
  as it is now it passed 36 of 36 (run 52435880172).

**Changed.** "-ready" is said once the window is shown and has taken a message. Before the cases, one copy opens its
window and closes it (/window-once), so the files are read there, inside the set-up's own time limit. No case waits
longer, and none tries twice. The cases still fail when no WM_CLOSE is posted, and when the copy is ended at once
(run 52432937581, both changes made to build/installer.nsh for that run only).

**Open.** The busy disk was made by the probe, and the three CI runs logged no disk times, so their cause is inferred
from the 2 or 3 windows found: beside the suite alone, a copy was late in making its page only with the files dropped
from memory. A stall of several seconds while a copy shuts down can still fail the case (seen once in about 3,500
starts beside the suite with the files not dropped from memory).
