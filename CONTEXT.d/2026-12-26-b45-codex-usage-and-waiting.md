## 2026-12-26 -- A Codex account with no session open shows a figure that is true (#904)

What the app does now:

- The background usage read runs on a Codex newer than the tested range too,
  by the same rule as the model list read. An older or unknown version is
  still refused, said once per start in the log. A new shape of answer (a
  window length, a field or a method the reader does not know) gives no
  figure and leaves the last one with its age. The tested maximum is 0.180.0
  (ADR-022 amendment and the tested-range evidence document).
- A figure more than 6 hours old says its age where the hours to the reset
  sit, and the details offer Refresh, for both assistants, also for a used up
  account. Fresh figures look as before.
- A prompt that takes more than 3 seconds says Waiting for Codex until it is
  sent; a heads-up being typed cannot be taken back.
- A run the app makes itself on an account with no session (a code review, an
  Ask Conductor answer in place, a Sentinel analysis, an Insights report)
  makes that account due for the background read as it ends,
  however it ends: ahead of the others, never within 10 minutes of its last
  reading or read, never a sign-in renewal. A review with no session naming
  an account runs on the reviewer default, else the provider's default
  account. A review on a machine added to the app runs on the sign-in kept
  there, so no account here is marked. A session that ends marks nothing.
  Since the launch of a session no longer drops a reading, an account is read
  again 3 hours after the kept reading, not at once.
- A command that opens Codex's list of conversations (/resume) is delivered:
  the list's two rows of key hints are read as a list, in a wide and a narrow
  window, on each system.
- A long text Codex draws whole in place of its paste placeholder counts as
  shown. This was already mended on the beta.44 line; a test from the recorded
  screen now holds it, and nothing stays at the prompt where it is not shown.
- Ask Conductor's "limit reached" says when it is over for an account with no
  session open whose last reading the app holds in memory.
- Small: a quiet read of the session helper's records is shared by two
  askers; a repeated press says in the log why it was dropped.

Not done here: pictures on this computer (the built app is not run here). The
Snap e2e job's Accounts page check takes them on a CI dispatch with snap_e2e.

## Lines for the beta.45 entry

What is new:

- A Codex account with no session open is read again in the background with
  newer Codex versions too.
- A usage figure more than 6 hours old says its age, and Refresh reads it
  again.
- A prompt that Codex takes in slowly says Waiting for Codex until it is sent.
- After a code review the app runs with Codex or Claude, the account's usage is
  read again.
- /resume from a command button is no longer said to be not sent when Codex
  has opened its list of conversations.
- Ask Conductor says when a limit is over for an account with no session open.

App knowledge, tips, README, the user guide and PRIVACY.md: the lines this
change made untrue are changed in this pull request (the Accounts page
paragraph, the idle usage paragraph, the tested Codex version, and, in every
place that says how often an idle account is read, one sentence: at most once
every 3 hours, or, after a run the app itself made on that account, once 10
minutes have passed since its last reading; and when you press Refresh).
