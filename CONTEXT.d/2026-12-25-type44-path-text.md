## 2026-12-25 -- a text that starts with a folder path reaches Codex

One run of the real CLI check (Windows, Codex 0.180.0) left a prompt button's
text that starts with a folder path unsent: the composer held more than the app
had typed, so it took nothing back and pressed no Enter.

Cause. Codex takes a write as typed keys and tells typing from a paste by the
time between them (paste_burst.rs, 8 ms). When it takes longer than that for the
second key, the first "/" stands in the box alone and Codex opens its command
list. The keys that follow are held as a burst, and the next "/" is read by the
list as "take the highlighted command" (chat_composer/slash_input.rs): the box
then holds "/model p11/notes ..." without that "/". The time is Codex's own, so
the app cannot prevent the gap.

What was measured, all on the Windows runner with Codex 0.180.0. Before the
change, the path case ran 40 rounds (20 after a /status closed with Esc) and 40
more on a busy machine: none failed, so the gap did not come by itself. With the
first write split by the probe so that the "/" arrived alone (15 ms or 50 ms
before the rest), 6 of 6 were not sent, with the screen and the log line of the
failed run. With one space in front, 3 of 3 sent the exact text.
With the change, the same 80 rounds all sent, and 11 of 11 rounds with the write
split (after the space, after the space and the "/", after the first folder
name) sent the exact text. The link to the one failed run rests on its log line
and on this: that run kept no screens.

Change. A text that starts with "/" and whose first word is no command's name is
typed after one space. Codex opens no list for it and trims the space as it
sends. Commands are typed as before. The command name's shape now has one
definition (CODEX_COMMAND_NAME in shared/codex-screen.ts), used by the door and
by the typing. The space applies on every system and through every route that
types a text (prompt button, broadcast, retry, Ask Conductor).

The check's F6 cases now record the screens, what was read and each write when a
prompt door does not send, so a future red explains itself.

Left for a later change, none new in this one:

- A real command with a "/" in the words after it ("/goal fix src/main") meets
  the same gap, and a space in front would stop it being a command. It needs
  the name typed and seen before the rest.
- A first word that is a plain name ("/tmp is full", or a root folder whose
  name has a space) is a command to Codex, which answers that it knows no such
  command, as it does when typed by hand.

## Lines for the beta.44 entry

- What is new: "A prompt that starts with a folder path such as
  /home/me/notes is no longer lost on its way into Codex."
- Feature Guide and Ask Conductor, tips, README: no line needed.
