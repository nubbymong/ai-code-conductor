## 2026-12-24 -- Every tip is true, says one thing, and is short

TIPS43, pull request 1 (2.1.3-beta.43). Words only: no behaviour, no setting.

- All 143 tips were checked against the code and given a verdict: keep,
  rewrite or delete. Eight doubles are gone, each joined into another tip;
  four are new (the app log, the built-in browser's sign-ins, what a machine
  still needs, Persistent for Codex). 139 remain.
- A tip is one paragraph of at most three sentences with at most one bold word
  group, and names things as the screens name them.
  `tests/unit/architecture/tips-words.test.ts` holds that, the gone names, the
  tip button labels and the network tip against PRIVACY.md's table;
  `tests/unit/renderer/tips-shown-and-pruning.test.ts` holds where they lead.
- Four tips are exempt from the shape rule, each with its reason in that test:
  the two that list what the app keeps on disk and sends (a shorter text would
  say less than the code does), and the two session-helper tips.
- Ids did not change. A deleted id is named nowhere in the source, the tests or
  the docs.
- Tips that now describe both assistants lost their assistant mark, so the card
  no longer shows one; which tips are offered did not change. The remote
  attention tip keeps its mark.
- Detail that left a tip is in the Feature Guide, so several tests that pinned
  long tip texts now pin the short ones.

Left for later: the two session-helper switches and their tips (beta 44), tips
chosen by what a person uses (2.1.4), the first install and update screens
(beta 45), and the tour, which still says "AI usage meter" where the screen
says "AI credits usage".
