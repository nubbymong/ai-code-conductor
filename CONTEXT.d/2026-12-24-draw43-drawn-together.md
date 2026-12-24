## 2026-12-24 -- DRAW43: parts of one piece of output are drawn together

- Cause, measured with scripts/perf/output-parts.cjs on a windows-2025 runner: Windows' own console host writes a piece
  that ends in a line feed as two writes, the line and then the line feed alone (1.32 to 1.33 parts a piece through
  node-pty and through the session helper; 1.00 on the bundled engine). The helper sends each of its reads as a frame,
  and the app passed each frame on as its own output, so each reached the tab as its own message. When the app held
  the terminal itself it read a byte stream, which gives what has arrived as one.
- Change: HolderConnection hands the terminal frames that one read of the link brings on as one output. No wait and no
  timer; a frame alone goes on as before; a control message between two frames stays between them. One place, for
  every terminal the helper holds, on this computer and on another machine; no rule asks which assistant.
- Not reached: a part that arrives after the app has already read the one before it is still passed on by itself.
  Joining it would mean holding the first part, so that a key's echo could wait. What is left shows in the drawing part
  of the performance measure.
