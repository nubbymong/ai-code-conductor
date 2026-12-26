## 2026-12-25: the repeated list of held terminals is read without holding the app

The app asks once a minute, while it is open, which terminals the session helper
holds, and reads the helper's own records for it. That read is now an
asynchronous one, one file at a time, so the main process goes on while the disk
answers. What the list says is the same; the reads at a start, an end or an
update stay as they are.

Test: `session-helper-manager.test.ts`, the quiet status reads no file of the
store with a synchronous call.

ADR-009 note: no new channel, file or program; the same records through the same
strict reader.
