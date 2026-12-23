## 2026-12-20 -- a click on an http link in a terminal opens it, and a link that did not open says so (MACU42 pull request 1, 2.1.3-beta.42, #788)

**What was wrong.** A click on `http://localhost:3000`, the most common address a coding session prints, did nothing and
said nothing: the terminal's door (`terminalLinkHref` in `terminalLinks.ts`) and main's `safeExternalHttpsHref` took https
only. A link refused for any reason was dropped without a word, and a link to `localhost` printed in a session on another
machine would have opened this computer's own localhost, a wrong page or none. (What was already done and stays: a link a
program marks, OSC 8, has opened since 2.1.3-beta.32, `createMarkedLinkHandler`; its tests are green and unchanged in what
they hold.)

**What changed.**
- `src/shared/terminal-link.ts` is the pure rule, shared by the window and main. `terminalLinkHref(uri)`: http and https
  only, parsed and normalised (the parser's own `href` is handed on, never the text); any other scheme, text that does not
  parse and a non-string open nothing; an http address with a user name or a password opens nothing (they go in the clear,
  and `http://localhost:3000@host/` goes to `host`), an https one opens as before (nothing that worked is taken away).
  `isThisMachinesOwnAddress(href)`: the host names the computer it is read on: `localhost` and any name under it,
  127.0.0.0/8, 0.0.0.0, `[::1]`, `[::]` and an IPv4 address of those inside an IPv6 one, in any spelling the parser folds to
  them (`LOCALHOST.`, `127.1`, `2130706433`, `[0:0:0:0:0:0:0:1]`, `[::ffff:127.0.0.1]`). Only the host is read.
- `src/main/ipc/terminal-link-handlers.ts`, channel `shell:openTerminalLink` (`IPC.SHELL_OPEN_TERMINAL_LINK`), takes the
  address and the terminal's id and nothing else. Main parses the address itself and opens the parsed http or https address.
  For an address that names this computer, it asks its own records where the terminal runs (the helper's record of the tab,
  else the saved session's type: `runsElsewhere`; a partner terminal by its own place, `-partner` is the session's machine's
  and `-partner-here` is this computer's) and opens nothing for a terminal on another machine, answering `other-machine`.
  Any other address is the same from every machine and reads no record. The answer is `{ opened: true }` or
  `{ opened: false, why: 'other-machine' | 'refused' }`; a window that is not the app's own, an id that is missing and a
  record that cannot be read are `refused`. The shared `shell:openExternal` in `index.ts` is NOT touched: it stays https only
  for every other caller (sign-in, artifacts, GitHub, the in-app pages), and a sign-in tab's account door stays https only.
  No argument, flag or channel name a window sends makes main take another scheme (a test sends extra arguments).
- Window: `openHostTabLink` sends a plain tab's link (found or marked, https and http) to `shell.openTerminalLink` with the
  terminal's id; a sign-in tab keeps its door and asks none for an http address. A link that did not open is said once in the
  tab's own toast (`sayLinkNotOpened`, a partner terminal's goes to its tab): `On the other machine` for the other machine's
  localhost (hover: `Not opened here: the address is that machine's own`), `Not opened` for any other reason (main's refusal,
  a channel that fails or is missing, a scheme that is neither http nor https, an http address with credentials, a marked link
  whose text shows another address, an http address in a sign-in tab). The words are `TOAST_WORDS.linkNotOpened` and
  `linkOtherMachine`. A right or middle click is no refusal and says nothing.
- `markedLinkMisleads` needed no change: it compares the whole address with its scheme, so a change of scheme only (https
  shown, http behind, and the other way round) misleads, and http labels read like https ones. The cases were added (they
  passed before the change, as controls).
- Surfaces: the beta.42 changelog line (and `CHANGELOG.md`), the Feature Guide's terminal sentence, a Known issues entry
  with its workaround (forward the port), the `tip.terminal-links` tip, `tests/unit/renderer/macu42-release-copy.test.ts`.

**Left for pull request 2 (not in this one).** Vision's browser starts at the first vision call and ends after 15 minutes,
the Mac probe, Services' Idle state: none of it is here. Neither are a browser picker (it belongs to the Settings work) nor
the other machine's localhost opened by a forward (the user forwards the port, as the Known issues entry says).

**Proof.** `tests/unit/shared/terminal-link.test.ts` 69 cases (the rule: http, https, any case, credentials, 18 addresses of 16 schemes that
open nothing, text that does not parse, very long; 22 spellings of this computer and 16 addresses that are not),
`tests/unit/main/terminal-link-handlers.test.ts` 69 (main: the rule again, the other machine's localhost for 14 spellings by
the helper's record and by the saved type, partner terminals, extra arguments, a window that is not the app's, the shared
door's source, and the real wiring: registered with no deps it reads the helper's record and the saved file, and index.ts
registers it), `terminal-marked-links.test.ts` 180 (22 added: http both ways round, the refused callback),
`terminal-marked-links-f11.test.ts` 25 (the real xterm: an http marked target opens, a file or script target opens nothing,
a change of scheme only opens nothing), `terminalview-marked-links.test.tsx` 7, `host-signin-tab-end.test.tsx` 38 (7 added:
the toast for each answer, the partner's, the sign-in tab's http address), `macu42-release-copy.test.ts` 5,
`tests/unit/architecture/terminal-link-door.test.ts` 5 (the preload's door is read from one file of the renderer, utils/hostSignIn.ts,
and declared in one, types/electron.d.ts; no other file names it, and the channel's name is not written in the renderer). The cases were
red first (commits "test(links): red"): the shared rule and main's handler by the module not being there, the window's by
13 failing cases. Not run here: the e2e spec `tests/e2e/terminal-links.spec.ts` (it records the new channel and clicks an
http address; no e2e on this PC). No test id of the feature map was added, renamed or deleted; `provider-name-ceilings.json`
is unchanged (no comparison with a provider name is added).

**ADR-009 note (the boundary this touches).** What may reach `shell.openExternal` for a terminal link: a new IPC channel and
its preload door (`shell.openTerminalLink`), main's own parse of an address a program printed (http and https only, no
credentials on http), and a decision from main's records about where a terminal runs. The shared https-only check and the
account doors are untouched. What an attacker should try: any text a program prints that makes main open another scheme or an
address other than the one shown (credentials before an at sign, a host in another script, an IPv4 short form, tab and line
feed inside the text, very long text); an id that names another session or a partner of one, or none; a marked link whose text
and target differ by the scheme only; a sign-in tab's http address; a window that sends a third argument.
