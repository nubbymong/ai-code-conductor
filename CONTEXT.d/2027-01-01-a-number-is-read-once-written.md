## 2027-01-01 -- A number another program writes is read once it is written (#1026)

CI run 53171653958, "Test part 2 of 4 (windows-11-arm)", failed once in the
case "Cancel ends the program and what it started, and then gives the launch
back": the file a stand-in writes its child's number into was read while it was
there and still empty. An empty text is the number 0, and signal 0 to 0 always
answers.

What the tests do now:

- A process number in a file is read with writtenPid
  (tests/helpers/started-processes.ts; a file on another machine through the
  same rule, pidIn). The writer ends the number with a line
  end; the reader takes it only with that line end, and says what the file held
  when it gives up.
- pidAnswers and groupAnswers ask whether a number answers. Both throw for a
  number that names no one process or group.
- tests/unit/meta/pid-files-through-the-helper.test.ts fails on the
  usual forms of a read by hand.
- Other waits on a file another program writes now wait for all of it: the
  mirror of the saved sessions, a probe's output, the fake Codex's records, the
  list of tool addresses, the hook logs, and, through wholeText, the mark files
  of the stand-ins that real Windows shells start and two records of the checks
  with the real Claude Code.
