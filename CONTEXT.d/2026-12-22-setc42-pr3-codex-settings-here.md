## 2026-12-22 -- Your own Codex settings reach every added account on this computer (#846, third part)

- Codex's settings part (`config.toml`, not `whole`, ADR-068): the user's keys are
  merged into an added account's file before a session or an agent starts on it.
  The account's own value wins; the app's last line names what it brought, so a
  changed or removed key follows the user's file and one changed in the account
  stays the account's. Sign-in, addresses, another provider, hooks, profiles and
  folders are left out. A review takes none, and the user's own file is never
  written by this.
- Tool connections and notify are carried (owner, 2026-12-22), with one switch on
  each added account, on by default: the fifth member of the settings part,
  `choices`, and a plain id on the account record (account list schema 5, so an
  older build reads the list as newer).
- An account says what a start could not bring (a file that does not read, with its
  line; a tool entry Codex cannot load). A compose that throws is a refusal in
  fixed words here and on a machine.
- The app's own clean-up of the user's file also takes out a tool approval left
  under the app's own server name with no entry above it.
- The agent dialog no longer says Auto can change nothing outside the project: the
  folders the user's settings add are the account's now.
- The real Codex reads merged files in CI (the codex-conformance job): the four
  cases of the issue's plan, the F6 block's start among them.
- A table the app brought as one inline value is brought again when the user adds
  a key to it or changes its only one. A tool or group the account took a key
  out of is the account's own as it stands, whole, and no tool is written without
  a command or an address. A tool with both stays at home. The two names of a
  tool's start timeout are one setting. A tool the account switched off comes
  back switched off, and the log names what went with it. Turning the tools off
  also takes out equal entries after a rewrite of the account's file lost the
  app's line.
- On an account's details the line now opens with Settings were not added where
  every warning on it is about the user's own settings, for a Claude Code account
  too (it read A session started unchecked there before).
- After the last check: a key Codex drops when it writes a tool again is no key
  the account took out, a tool that stays with the tools turned off is named (the
  guide and the changelog say it stays), and a key written back with the user's
  value is the user's again at the first start.
- Lines: the product code is +1146/-85 and the tests +1996/-24 (without the
  changelog, the guide, the fixture and the ledger), against about 250/15 of
  product code planned. Not in the estimate: the owner's switch for each account
  (record, channel, page), the line an account says, the rules for tool servers
  and Codex's groups.
- ADR-009 note. Touches the start of a session and an agent (the accounts
  service), a write into an account folder that holds its sign-in (keys only; the
  sign-in file is never opened), what runs with an account (tool connections and
  notify are the user's programs, now started under another account),
  sandbox settings that now count in Standard and Auto tabs and agents, the shared
  atomic writer, and one new IPC channel with its preload member. What to try: a
  key that changes who signs in or where the work goes under another spelling,
  table form or alias; a value or name that reaches a log line or the account
  line; the switch off leaving a tool behind; a link or redirected folder at the
  account's file; a write over a file Codex changed meanwhile; an IPC request for
  another account or an unknown choice. No adversarial pass in a beta.
- Left for the later parts of the lane: the same on a machine (the choice is
  already on the account record); the words of the release; the user's own
  AGENTS.md here. When the machine side lands, the same-member row for Codex's
  settings in the conformance test goes.
