## 2026-12-24 -- The usage history takes about a fifth of the disk (TKST43, 2.1.3-beta.43)

The usage store keeps one row for each answer, for good. The turns and their
indexes were 95% of the file: long texts repeated on every row, and a long
text key held twice.

Measured on made-up stores with the true text lengths of both assistants
(dbstat, bytes per turn):

- Before: rows 296, key index 76, session index 53, day index 22; the whole
  file 468.
- After: rows 46, keys 25, session index 11, texts under 1; the whole file 102.
  Rollups and sessions are unchanged.
- On a large history the change takes a few minutes of steps, none longer than
  a few seconds. The last two are the long ones, the switch (dropping the old
  table reads every page of it and its indexes) and the VACUUM, and each waits
  until the page is closed.

What changed (src/main/tokenomics/tk-compact.ts):

- Repeated texts live once in tk_text; tk_turns holds numbers and their ids;
  tk_turn_keys holds each turn's key as the first 16 bytes of SHA-256 of the
  same text as before. Two different texts meeting needs 128 equal bits: about
  1.5e-19 for ten thousand million turns.
- tk_events is now a view with the old columns, so reads are one statement for
  both shapes; only the insert and the stamp by key are written per shape.
- An existing store is changed after the worker's first pass, in steps that can
  stop anywhere: copy and check a page, carry what changes behind the copy,
  switch in one transaction once counts agree, then VACUUM. Room is asked
  first, and again by each run that goes on with it. A copy that differs is
  dropped and that version does not try again.
- The switch and the VACUUM answer nothing while they run, so each waits for
  the usage page to go and runs in the worker's minute after it. Turns that
  arrive while the switch waits are copied first, in small steps as before. A
  page opened during either waits for it, up to ten minutes, with no error; a
  minute that ends during the switch still lets the space be given back before
  the worker stops.
- Nothing is lost: no age limit, no roll-up.
- A build from before this cannot open a changed store: its CREATE INDEX on
  the view is refused, it writes nothing, and its usage page shows the database
  error. Someone who goes back to beta 42 sees no usage history until they are
  on beta 43 or later again, and nothing is lost. Stores not yet changed still
  open in it. A changed store no longer writes the two totals kept for builds
  from before the account split.

Checked against a twin running the beta.42 store code on 160 random made-up
stores: inserts, re-reads, stamps, sessions moved, price renames, refused
batches, reopenings, steps with and without room, and the page going on and off
between the steps. 23,524 operations, 44,712 turns, 1,295 reopenings, 160
switches and 160 VACUUMs (none with the page on screen), a long step held 2,174
times, 38 stores written while their switch waited. Every row, key, figure and
total equal; integrity_check ok.

Left alone: the transcript store (already done), and the rollup tables' shape.
