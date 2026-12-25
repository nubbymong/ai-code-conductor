## 2026-12-25: a helper test ended a terminal before the program under it was on it

On Windows on ARM one case of the helper's hold tests was red once: a plain
terminal's end left the second program running. Neither the code of that end nor
the test had changed. The test program printed the second program's id as soon as
it had started it, and on Windows a program joins its parent's console as it
starts, which can be later. Closing a terminal reaches only what has joined. The
test program now prints the id once that program is in the console's own list.

The app is not at fault: a terminal closed the usual way does the same with and
without the helper. The cause is read from the code and the log; it was not
reproduced, so one green run does not prove it.
