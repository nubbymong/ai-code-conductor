## 2026-12-24 -- AFTR43: the page after an update says what beta 42 and 43 brought

- The page had no line newer than 2.1.3-beta.40. Six lines added (two of
  beta.42, four of beta.43); the Services usage line is now beta.43's one card
  for each machine; Logs reads Transcripts; the machine filter and sort, and the
  statuses always folding, were no longer true.
- The drift guard passed any line of the final release. It now asks the newest
  changelog release with something new for a line of its own, or a reason named
  in the test. So the next release's entry needs its lines in the same change.
- The crash page printed the message twice. The machine bar's Helper row was
  empty when no version was known; both bars now draw it one way.
- The plan is one PR: nothing is left for a later one. Not changed: the page's
  layout, the tips and the guide. Three fix lines for this work are in the
  beta.43 changelog entry, added at the merge.
- After the review three lines say what holds today: pictures reach a tab on
  any machine, the browser's sign-ins line adds "where it has one" for a
  computer with no key store, and Plan mode takes a prompt when its turn ends.
