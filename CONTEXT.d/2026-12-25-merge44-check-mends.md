## 2026-12-25: the What's New drift guard holds again for 2.1.3-beta.44

The merge had written a reason for 2.1.3-beta.44 into the guard's list of
releases without a line. A written reason holds whatever version the app is, so
the guard would still have passed at the cut with no line for beta.44, and the
page after an update would have told nothing of it.

The release is now named as still being put together, which holds only while
`package.json` is older than it. The version bump at the cut turns the guard red
until beta.44 has lines of its own in `WhatsNewV2Step.tsx`, written in the
release sweep. Lines added before the cut pass as they are.
