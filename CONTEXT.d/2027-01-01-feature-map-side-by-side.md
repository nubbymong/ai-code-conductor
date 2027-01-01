## 2027-01-01 -- The feature map says what each assistant does with every feature

- Why: the map is where a difference between the two assistants can be seen beside each other. Every feature now says it, and the judge holds it there (#1001).
- The type: `MapFeature.assistants` is a list with one line for each assistant the app registers (`same`, `differs` or `gap`, each with its word limit; a `differs` line quotes the screen or says `null`; a `gap` line has its public issue), or `{ none: '<why>' }`. A list and not a record keyed by id, so the name guards read it as data. No assistant is named in the type or the rule: a further one brings its own lines.
- The judge: a sixth rule in `tests/unit/architecture/feature-map.test.ts`, with its mutants.
- The counts at this change: 85 features. 25 where no assistant matters, 60 with a line for each assistant: 75 same, 22 differs, 23 gap.
- Five gaps have no public issue yet and are written with `issue: 0`; the judge fails for exactly those until the numbers are put in.
- Five features were added (the assistant terminal options, copy and paste, sessions on another machine, code review, dynamic workflows), and screen files that belonged to a feature were listed under it. The screen files in no feature are shared parts, or imported by nothing.
- `node scripts/feature-map.mjs page` shows the lines side by side with the gaps at the top; `sides` prints the same as plain text.
- Nothing a user sees changed: the app imports only the map's `layers.ts` and `writers.ts`.
