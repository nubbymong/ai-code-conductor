## 2026-12-25 -- texts the one Switch account list had left untrue

The check of the merged aggregate found three places that still described Switch
account as it was before the one list, and two more were found after it, five in
all. The three: the tip on a remote session's account
tools (it said the list holds only the accounts signed in on that machine), the
example of a menu's side layer in the README and the agent conventions (the
accounts layer is gone; a command bar section's Colour is one that exists), and
the Feature Guide's sentence on a start whose account is not signed in on its
machine (it named a button of the old notice). Comments in the menu part and the
helper switch that said the same are mended with them.

The two found after, both in the Feature Guide: the known issue of the update's
Machines page still told of the old notice and its button (and of signing in from
the Machines page), and the paragraph on Adopt still gave a next step for an Adopt
from a refused start and from a Switch Account notice, where Adopt is offered from
the Accounts page only.

The tip and the Feature Guide sentence are pinned in
`tests/unit/renderer/beta33-release-copy.test.ts`. The changelog needs no new
line: the beta.44 entry already describes the one list.
