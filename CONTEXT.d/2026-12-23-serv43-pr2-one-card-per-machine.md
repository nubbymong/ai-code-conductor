## 2026-12-23 -- Services shows one card for each machine

SERV43, pull request 2 (2.1.3-beta.43, #850). The page is the approved
Services v2: one card for each machine with everything that runs there. This
computer's card holds the app's own figures, its session helper, its sessions,
the app's services beside them and This week at its foot; a machine added holds
its helper and its sessions. Simple shows each card's head, and the row of a
service that needs the user under this computer's.

- Figures are read once as the page opens, one read for each card (the app's
  too, on this computer's). A card whose machine gets its link back while the
  page is open is read then; Check now reads a card again. Nothing polls.
- A machine that is away keeps its last figures under their read time and its
  helper's curves stop with its reports, also after the page was shut and opened
  again (kept in memory only). Away is a card with no link that needs the user,
  is on its way back, or where the app still has a session. A machine here
  again with nothing there shows dashes and keeps nothing, and so does a removed
  one. With nothing ever read, dashes beside the sessions' names, ended tabs
  still open included. What was read over a link goes from the page with it, so
  a link that comes back brings no older read: what stood stays until the new
  one answers, and a linked helper not yet read says no figure on its card's
  line.
- A card's sum never looks whole when a part of it is missing: the sessions its
  line counts that the read did not answer with both figures are said as no
  report, and where no such words say what is missing a running helper's missing
  figure makes the sum a dash.
- With a long list on one card the next cards take the space under a shorter
  one; the order in the page does not change.
- Gone with the plan's section 3 and its ruling that a row or a card no longer
  opens at a press: the chevrons and their reads, the reveal of an opened read,
  the lit and opened row and card, the App and Session helpers sections, and
  `UsageBlock.tsx`. Sentinel draws the same sheet, so its chevron and lit row
  stay.
- A machine's sessions stand in the sidebar's order; a partner terminal follows
  its tab; one no open tab names comes last.
- `MachineCard.tsx` is the one card for every machine: it asks only whether
  there is an app here (its own figures) and whether there are services here.
  No branch on an assistant.
- The guide, the Feature Guide, the tip, the Settings and Machines cards, the
  README, the changelog and the update page's Services line say the new page.
  The end-to-end specs follow it; they run only on the dispatched jobs.
- Left for a later pull request: nothing of SERV43; its two pull requests are
  both built.
