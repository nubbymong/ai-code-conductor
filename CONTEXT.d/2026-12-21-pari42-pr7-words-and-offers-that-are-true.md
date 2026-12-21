## 2026-12-21 -- Words and offers that are true (2.1.3-beta.42, #828, #829, PARI42 PR 7)

Six places said or offered something that was not true for a session on another machine. Each now says or offers what is. The parity
list (`tests/wp1/remote-parity.json`) moves D11 and D19 from `different` to `same`; D20 stays `different`, now with its natural reason, and
D60 moves from `missing` to `different` with its natural reason; D21 and D23 move from `different` to `missing`, closed "later", their
`what` reworded to the gap that is left (reviews on a kind of machine no probe has passed on; Insights reads this computer only, as the
Tokenomics page says of itself) and each with its reason. So `missing` goes from 32 to 33: D60 leaves, D21 and D23 arrive. The two owed items
from PR 6 are done.

**An address of this computer's own, for a tab on another machine (D11).** The three places that open an address use this computer's
browser, so `localhost` there means this computer, not the machine the session runs on. All three now use the one rule MACU42 PR 1 gave
the terminal's links (`isThisMachinesOwnAddress`, `src/shared/terminal-link.ts`; no second table of hosts):
the browser pane's doors in main (`ipc/webview-handlers.ts`: open and navigate answer false, decided by `ownAddressOfAnotherMachine` in
`ipc/terminal-link-handlers.ts` from the helper's records and the saved session type, a throw reading as refused); the window
(`utils/ownAddress.ts`: the store's one `navigate`, the pane's address bar, a page button and the page watch of a command, saying
On the other machine in the tab's toast or the bar's error line, where `tabRunsOnAMachine` is the same rule as `useRunsOnAMachine`);
and the agent's tools (`conductor-mcp-server.ts`: `open_in_app_browser` and `vision_navigate` refuse for a session on a machine, and
their descriptions for such a session say in one sentence that the browser is the app's computer's). A tab on this computer opens its own
localhost as before. The link toast moved to `utils/linkNotOpened.ts` (same name re-exported from `hostSignIn.ts`) so the store can say it.
The known-issues entry in `app-knowledge.ts` names all four places and keeps its workaround.

**Index transcripts (D19), Insights header (D23), cloud agent configs (D60).** The Codex config's Index transcripts row is shown for a
config on this computer only (the app never indexes a session on a machine); the Insights header says This computer in the Tokenomics
words (`TK_SCOPE`); the New cloud agent list of saved configs is headed This computer only (`CLOUD_AGENT_CONFIGS_SCOPE`), and the heading stays over the list when none is on this computer, so the first choice keeps its words (Select a config...).

**canvas_render of a file from a machine (D20).** The tool's text for a session on a machine says first that the page goes as `html`;
a path is refused before anything is read, in words that name `html`. A session on this computer reads the text it always did
(pinned by hash in the test). A `uat` call from such a session is refused the same way, and serving a machine's build is D43, later. The
canvas tool takes one new optional dependency, `onAnotherMachine`, which the server answers from its own record of the session, failing closed.

**Reviews are offered only where proven (D21).** `remoteReviewOffered` and `remoteClaudeReviewOffered` read the same record the
refusal reads (`provenFor(REMOTE_REVIEW_PROVEN, machine)`), so a Mac, Windows and Linux arm64 machine are not shown a tool that could
only refuse. The tool is then not on the session's list at all, so a call by name is answered as for any tool the host does not have
(a test over a real tool stream shows it), and never with the reason of the proof; the refusal in both reviews stays behind as defence in
depth, reached only if the record changes after the offer. One test runs the real reviews over every machine kind and asks that offered and
not refused are the same thing. The changelog, the known issue, the Code review card, the tour card, the guide and the two review tips
say the same.

**One effort bound (owed from PR 6).** `src/shared/effort-word.ts` is the one function and bound (`EFFORT_WORD_MAX`, a short plain
lower-case word: a letter first, then letters, digits, dash or underscore, 32 characters at most) that Claude's and Codex's remote
status mappings both call. Codex's mapping now takes that shape (it took 1 to 16 letters), the only change in what it accepts.

**The Windows live proof (owed from PR 6).** `tests/live/plugin-proof.ts` reads the signed-in account's id in one short read and
applies the script's own two access-list patterns to the list read for each folder of the plugin tree (`notPrivateFolders`), not only
the owner; at the end of E8 the leg waits for the session's folder to go after its holder has ended. Measured by
`live-plugin-proof.test.ts` with made-up lists; the live file itself runs on the runners of `ci.yml` only.

**ADR-009 note (what this touches, what an attacker should try).** Touches: (1) the two pane doors in main and the two agent tools
that open an address (`open_in_app_browser`, `vision_navigate`) and the tool descriptions a session on a machine reads (try an
address written as a number, with a trailing dot or in brackets, with a user part, in upper case; a local tab that must still open its
own localhost; a tab main does not know, which reads as here); (2) the canvas tool's refusal and text (try `htmlPath` and `html` together,
a path with the session's own folder in it, a session id main does not know; try mode `uat` with a `distRoot` from a session on another
machine, and from a session main does not know); (3) the review offers (try a review asked by name where it
is not offered: the host must answer as for a tool it does not have, and no review may be read or run; and the refusal that stays behind must still stop a call after the record changes; a machine record with a hostile os or arch); (4) the effort word that
reaches a command line on a machine (try a word with a space, a dash first, a newline, 33 letters). Not done here, for later PRs: PR 8
(the helper's slow look at a Codex session) and PR 9. No adversarial pass is run here; it is held to the RC round.
