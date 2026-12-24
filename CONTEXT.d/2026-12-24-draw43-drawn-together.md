## 2026-12-24 -- DRAW43: the terminal frames of one read are handed on as one output

- Cause, measured with scripts/perf/output-parts.cjs on a windows-2025 runner: on Windows' own console engine a piece
  of output that ends in a line feed can come from the console as two reads, the line and then the line feed alone
  (1.32 to 1.33 parts a piece through node-pty and through the session helper; 1.00 on the bundled engine). The helper
  sends each of its reads as a frame, and the app passed each frame on as its own output, so each reached the tab as its
  own message.
- Change: HolderConnection hands the terminal frames that one read of the link brings on as one output. No wait and no
  timer; a frame alone goes on as before; a control message between two frames stays between them. One place, for
  every terminal the helper holds, on this computer and on another machine; no rule asks which assistant.
- Not reached: a part that arrives after the app has already read the one before it is still passed on by itself.
  Joining it would mean holding the first part, so that a key's echo could wait.
- The drawing part of the performance measure now also gives the output messages that reach the window, how close
  together they come, and the console hosts' memory and processor use.
- Considered and not done: running every local Windows terminal on the bundled console engine, which Codex tabs already
  use. First the engine of a terminal kept through an update would have to be written down, and the window told which
  engine a terminal got.
