## 2026-12-24 -- beta.43: Services sent on change, one identity read, one registry read

- **Services picture.** Main now sends the window the Services picture only when
  something a person can see flips (a state, sleep, on demand, the helper's last
  error, a watched session's marks, a freeze, the week read), at once, with a
  250 ms hold so that a burst gives the first and the last, and once when the PC
  wakes (the title bar judges Slow by the clock of the last picture it had). The
  open Services page reads the picture itself, as it opens and once a second,
  over the call it already had. No new channel. The supervisors no longer push a
  picture of their own, and the usage index's own throttle is gone with its
  pushes for counts and walk figures: only a change of state is told.
- **Account identity.** One read and one parse for each account file and change,
  whatever the number of sessions, off the main thread, keyed by time, size and
  the sign-in stamp. A failed read is not kept, and a reading is kept only while
  a watched session is on its account. The other readers of the file are not
  timer driven and still read it fresh.
- **Registry.** A key is read once in a run and every value of it answers from
  that read: a packaged start runs reg.exe 5 times where it ran 9.
- **Status files (the fallback reader).** One write gives two file events; they
  are now one read, with no look before it: 1 call for each write where there
  were 3. It uses a one-shot 10 ms timer that runs only after a write. The 5 s
  poll costs more than it did: a file that changed since the last poll is looked
  at and read once, where it was only looked at, and a file that never parses is
  read again at every poll, where it was read once.
- **Held output for tabs nobody sees: left out.** The rule was that holding must
  save at least a tenth of main's work at 25 working tabs. In the harness's
  beta.42 run main used about 235 ms of CPU a second there, and sending terminal
  output took 16 to 18 ms of it on the JS thread; holding cuts about 86 percent
  of the sends, so about 6 percent of main's work. That is the JS thread's part
  only: in the same run main's processor time outside its JS thread rises from
  3.5 to 16.4 percent of a core between 1 and 25 working tabs, and how much of
  that the sends are is not measured. So the point is open, not proven either
  way. It was built and tested on a PC before that figure was settled; the commit
  "revert(output): leave held output out" undoes it, and reverting that commit
  brings it back.
- **ADR-009 note.** This changes the account identity path
  (claude-account-identity.ts). The one door of session output is unchanged.
- **Session contract.** One listed name moved with a rename (the identity watch's
  last read for a session); no count rose.
