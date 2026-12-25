## 2026-12-25 -- UNI44 PR 2: what goes along when the account changes, and what an account has

**MCP servers go along with an account change.** When a session starts on another
account, the servers that account does not have by name are added to its settings
file (`.claude.json`): the account's own and those filed under the session's
folder, with that folder's approvals of its own server file. What the new account
already has is never changed; another folder's entries are left alone; the app's
own old entries are not carried. Here: `providers/claude/carried-servers.ts`,
before the program starts, through the one writer of that file. On a machine: a
script of its own there (`carryservers`), so no entry comes to this computer. The
log says counts and cleaned names only. A settings file there over 4 MiB is left
as it is, so a start does not wait on a very large one.

**Codex.** A switch on a machine carries nothing (the conversations are in one
place there), said by the package and proved by a run with the real Codex in CI.
Tool connections already come along by the per-account switch.

**Sentinel.** The versions a machine's last Check read are compared as this
computer's are; the finding names the machine and goes with a later Check or with
the machine. The bundled Claude Code list has no lowest version, so only Codex
can raise one today.

**Models per account.** `registryForAccount` (shared/model-registry.ts) is the one
function that decides what a menu offers: the status row (the session's
account), the config editor (the account chosen in it, else the one the config
last ran on, else the default) and the two review tools (any account to choose,
then the account handed out, before anything starts). A Codex account's own list
comes from its usage reading and is kept in memory with the account. A model
marked `onlyWhereServed` is offered only where served. The Mythos rows are in
`resources/model-registry-where-served.json`, built into the app and never
published; `model-registry.json` and its revision are unchanged.

**Decisions.**
- Both accounts have a server of one name with different entries: the new
  account's own stays. The names are logged.
- A server removed on one account and not on the other comes back at a switch
  from the account that still has it.
- Claude Code signed out writes nothing about the models it is served, so a
  marked model shows for an account once a session on it has had an answer from one. Nothing is
  stored; the app forgets it when it closes. CI prints the keys the real program
  writes signed out.
- The article copy and its one reader still leave the mythos family out, so the
  three rows are marked `articleExempt`. Each has the list price of Anthropic's
  pricing page, with that page and the day it was read in its row.
- A review on a machine runs on that machine's own sign-in, which is no account
  here, so no marked model is offered there.

**ADR-009 note.** One file of an account is written, its `.claude.json`: at a
start on another account, only to add what it lacks, whole and renamed into
place (here by the one writer, on a machine by the script). Nothing of an entry
leaves the machine it is on, reaches a log, an error text or the window. A
review tool can now start a marked model only on an account that is served it.

**Left for later pull requests.** What a session is running (PR 3), conversations
of other machines (PR 4), the small mends (PR 5), the setup token and the Mac
words (PR 6). The helper is not changed here.

**Lines for the beta.44 entry.**
- What is new: "Switch account keeps your MCP servers, here and on your
  machines."
- What is new: "Sentinel now checks the versions on your machines too."
- What is new: "Each account offers the models it is served."
- app-knowledge, tips (Switch account) and the README lines are changed in this
  branch.
