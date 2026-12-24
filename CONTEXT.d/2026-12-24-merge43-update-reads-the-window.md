## 2026-12-24 -- beta.43: the update test and the Resume sessions window

A check of the group found that the update test (#871) knew the question about
saved sessions only by the old card's words, so from beta.43 on it could not
fault a new version that asks, and could not start from a version with the
window. It now reads the title each dialog starts with, either wording, and a
unit case holds it. Only the start is read, because What's new names the window
in its own text. The update dispatch was not run again for this; the next one
is the first run of the changed spec.

With it: comments and two e2e titles name the window, and the update target
script says its installer names are this tree's (2.1.2 does not take the
AI-Dev-Conductor- name, which matters for the rename before stable).

The group's CI run then failed two cases of the Codex conformance job with the
minimum CLI on Windows: the composer on screen was empty and ready, and the wait
read the raw window title, where Codex can leave one spinner frame after a turn's
end. The waits now read the title by the app's own clock, and the two that
failed say the raw title if they fail again. Test files only.

A later run then failed one rc job with every case passed, on the typing
block's 30 s teardown hook, which the log shows was near that limit in passing
runs too. The hook was given two minutes and a line of what each part of it
took. The line showed the temp folders taking up to 24.7 s on Windows: each
Codex start of that block cloned openai/plugins into its home. The block turns
plugin sync off now, as the rights cases do, and the hook has 30 s again.
