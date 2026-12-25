## 2026-12-25 -- a text that starts with a folder path reaches Codex

One run of the real CLI check (Windows, Codex 0.180.0) left a prompt button's
text that starts with a folder path unsent: the composer held more than the app
had typed, so it took nothing back and pressed no Enter.

Cause. Codex takes a write as typed keys and tells typing from a paste by the
time between them (paste_burst.rs, 8 ms). When it takes longer than that for the
second key, the first "/" stands in the box alone and Codex opens its command
list. The keys that follow are held as a burst, and the next "/" is read by the
list as "take the highlighted command" (chat_composer/slash_input.rs): for a
typed "/p11/notes ..." the box then holds "/model p11notes ...". The time is
Codex's own, so the app cannot prevent the gap.

What was measured, all on the Windows runner with Codex 0.180.0. Before the
change, the path case ran 40 rounds (20 after a /status closed with Esc) and 40
more on a busy machine: none failed, so the gap did not come by itself. With the
first write split by the probe so that the "/" arrived alone (15 ms or 50 ms
before the rest), 6 of 6 were not sent, with the log line of the failed run.
With one space in front, 3 of 3 sent the exact text. With the change, the same
80 rounds all sent, and 11 of 11 rounds with the write split (after the space,
after the space and the "/", after the first folder name) sent the exact text.
The link to the one failed run rests on its log line and on this: that run kept
no screens.

Those 80 rounds and 11 split rounds measured the plain write, which the
Watchdog's retry still uses. The button's present way is proven by the two path
cases of the real CLI check, on three systems with three Codex versions each.

Change.

- A text that starts with "/" and whose first word is no command's name is typed
  after one space. Codex opens no list for it and trims the space as it sends.
  This holds on every system and by every route that types a text: prompt
  button, broadcast, Announce, retry, Ask Conductor and Type it only (the Codex
  package says how a text is typed: codexTypedText, the run screen's typedText).
- While a turn runs, such a text goes into the turn like any other message. The
  command name's shape has one definition (CODEX_COMMAND_NAME in
  shared/codex-screen.ts), used by the turn rule and by the typing.
- A command with a "/" in the words after it ("/goal fix src/main") met the same
  gap: with the first key taken alone the box held "/model goal fix srcmain".
  Its name and space are now written first, and the rest once the screen shows
  the name with no command list, for at most as long as any text is waited for;
  the rest then has that wait of its own. A list is read only off a row that was
  not on the screen before typing, so a reply that lists commands is none. Where
  the prompt box cannot be read by then, with no question, no list (Codex's
  command list still over the name is one) and no key of the user's, the rest
  goes all the same, as an Enter does (#880). Else nothing more is typed and
  nothing is sent: the name is taken back. It is left where it is with a question
  up, with a list up and no prompt box to read, after a key of the user's, or
  where the screen cannot be read at all. A command with no "/" in its words is
  typed as before. With the first write split by a probe, five such
  commands sent through the prompt door arrived as written, split and not split
  (10 of 10). The real CLI check now sends one (/rename) through a prompt button
  on every system and version.

The check's F6 cases now record the screens, what was read and each write when a
prompt door does not send, so a future red explains itself.

Left as it is: a first word that is a plain name ("/tmp is full", or a root
folder whose name has a space) is a command to Codex, which answers that it
knows no such command, as it does when typed by hand. While a turn runs it is
not typed, as another command is not. With Prompt buttons set to Type it only, a
command with a "/" in its words is still typed in one write; nothing is sent
there and the user sees the text. Where the screen cannot be read at all, the
name of such a command stays at the prompt unsent, as a plain text does.

## Lines for the beta.44 entry

- What is new: "A prompt that starts with a folder path such as
  /home/me/notes is no longer lost on its way into Codex."
- Feature Guide and Ask Conductor: the one sentence about what is not typed
  during a turn is corrected in this change. Tips, README: no line needed.
