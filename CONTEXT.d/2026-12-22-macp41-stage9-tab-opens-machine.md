## 2026-12-22 -- MACP41 stage 9: the tab's notice leads to the Machines page (2.1.3-beta.42, #814, #813)

Built on feat/b42-tab-opens-machine (from c117e5064, the beta.42 aggregate). Stage 9 of 10 of "image paste and Snap into a tab on
any added machine", the last of the three stages of #814 ("guide the user through what a remote machine needs"). Stage 8 drew the
Setup section; this stage takes the user to it from the tab: the design's section 8, stage 9, and the approved mockup "Machine setup
and Left running" v1, its section 4 and the first row of section 5. NOT in this stage: one set of words for local and remote tabs
(stage 10), Left running, pictures, the helper, any new reading, any new IPC channel.

### What was built

- The notice **Nobody signed in there** (a paste or a Snap not made because nobody is signed in at a Mac's own screen) has one
  action, **Open Machines**, in the built tab notice's lip. It is a real button (keyboard, with its name). The press sends the notice
  away and goes through what exists: OPEN_MACHINES_EVENT, answered by the Machines page's focus hook with that machine's bar open at
  Setup, the focus on the Setup heading, and the Image paste row lit once (one 1.6 s fade; nothing with reduced motion). Where the
  last Check read nothing missing, or nothing at all, the bar opens and no row is lit: no need is claimed that was not read.
- The notice goes as every tab notice goes (its time, its close). The button keeps it up no longer. It was never cleared by the
  prompt being sent, before this stage or now, because nothing about it is at the prompt.
- No button where the tab's machine cannot be told or is no longer on the list. A machine removed between the notice and the press
  opens nothing; the notice goes.
- A page whose list is older than the app's waits for the list being read before the press is used up, and never leaves another
  machine's bar up. The row is lit on arrival only: not by a later read, nor on coming back to the page. With no Setup section the
  bar's close button takes the focus.
- A picture that failed this way is not kept or sent again by itself later.
- Nothing raises 'update helper' today, so it has no button.
- A tab on this computer shows none of this: the outcome comes only from the helper's route, which serves tabs on other machines,
  and a local tab has no machine.

### Which outcomes get the button

Signed out: yes (the Mac's Image paste row; Snap shares it). No button for: no picture on the clipboard, the session not
showing a placeholder, may already be sent, the sentence not sent, a question at the prompt, the session or the machine busy, no
paste key, a clipboard tool missing on this computer, too large, wrong type, not written, an older session helper (restart the
tab), no clipboard reader, no question to ask, not connected, the session not running: none of these has a row on the Machines
page that mends it. Stay awake and the Windows Connect row have no tab outcome. The two rows the table marks as failure words
(Mac Connect, the Windows key file) have no row on the page: their words are below.

### The setting and its place beside a refusal

Where the app knows which system a machine is, the tab's note for a start that did not happen also says what to check, in the words
of the existing table (`MACHINE_REFUSAL_PLACES` in shared/machine-reason-words.ts): a Mac that refuses the connection or the
sign-in, or does not answer: Remote Login (and, where it does not answer, the firewall); a Windows PC that refuses the app's key:
the administrators' key file. A tab on an account says it too where the read of the machine's accounts did not reach it. Nothing
for a sign-in question that was cancelled or not answered, no key file where a password was sent and refused or for a machine that
signs in by password, and nothing for Linux, an unknown system or another kind of failure. The exec's result carries whether a
failed sign-in was sent a password, or was given nothing; no words are read for it. The record kept of a machine is unchanged.

A Check's answer names no setting. Its only reader is the Machines page's toast, one cut line that goes in 4 s and takes no
hover, so words added there reach nobody. Showing them in the machine's bar needs the view to say how far the last Check's try
got, which it does not carry today.

### Tests

tests/unit/renderer/picture-toast-machines.test.tsx, tests/unit/shared/machine-refusal-places.test.ts and
tests/unit/remote-helper/refused-setting-words.test.ts, each committed red before the code. The tab toast e2e spec gained one test
that shoots the notice and the page it opens, dark and light (the snap job's bound moves by a minute). The test that holds page
effects to running once names the focus effect's three new calls and the leave effect's one.

### Security (ADR-009)

The pass is held for the release candidate by the owner's ruling and was not run here. For it: no new IPC channel and no new
argument to one; the button carries a machine's id the app already holds (read from its own machine list at the press) and a need's
id from a fixed table, and nothing a machine printed; the words added are fixed strings.
