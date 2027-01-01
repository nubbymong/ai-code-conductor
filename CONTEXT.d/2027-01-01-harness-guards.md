## 2027-01-01 -- Tests say how far the app is from taking another assistant

- Why: an assistant should be added by its package alone. The name ratchet saw checks against a name, but not a list that has to name every assistant (it does not compile, or never takes a new one), and nothing tried a third one.
- `tests/unit/architecture/closed-harness-lists.test.ts`: those lists, counted from the parsed source, an exact number per file in `tests/wp1/closed-harness-lists.json`. At this change: 161 lists in 64 files. Two stay for good, each with its reason there: an old Settings tab name and sample text in a picture.
- `tests/unit/architecture/third-harness.test.ts` with `tests/fixtures/third-harness/`: a made-up assistant, Kite, written against the provider contract, asked at each surface of the app. The surfaces that do not carry it are in `tests/wp1/third-harness-missing.json` with what mends each; that list only gets shorter.
- The reader both ratchets use is `tests/helpers/source-reader.ts`. The name ratchet keeps each file's own exact number and no total of them, so two changes to two files no longer meet on one line.
- Tests only: nothing under `src/` changed.
