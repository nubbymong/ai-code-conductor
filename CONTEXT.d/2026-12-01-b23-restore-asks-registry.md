## 2026-12-01 -- 2.1.3-beta.23: the crash resume asks the provider registry which tabs take a newer record

**Problem.** The beta.23 release PR failed one test on macOS, Ubuntu and
Windows alike: the provider-name ratchet
(`tests/unit/architecture/provider-name-ratchet.test.ts`). The crash resume
step added by aicc_planning#466 (`src/main/session-restore-newest.ts`) chose
the tabs it reads with `(s.provider ?? 'claude') === 'claude'`. That is one
comparison with a provider name and one id defaulted to a provider name, in a
file that had none, so the totals read 270 comparisons and 91 defaulted ids
against the ceilings' 269 and 90.

**Decision: a declared provider member, asked by the tab's own id.** The
ceilings file (`tests/wp1/provider-name-ceilings.json`) is untouched: it is
never raised and never given a new file. The real condition is whether the
app's transcript binder keeps this provider's conversation records. Its
`persist` (makeTranscriptBinder in `logging-service.ts`) is the only writer of
the `session_conversation` row, and it reads Claude Code's transcripts only;
the Codex log binder never goes through it. No existing member meant that.
The members only the Claude Code package declares (the statusline setting,
the remote launch, the local sign-in tab) each mean something else, so using
one would have been a proxy that breaks the day the two come apart. So:

- `SessionProvider.recordedByTranscriptBinder?: true` is new in
  `src/main/providers/types.ts`, on the pattern of `localSignInTab` (#458,
  beta.22). The Claude Code package declares it; the Codex package does not.
- `app-session-durability.ts` hands the restore step
  `recordsConversationsOf`, which is
  `tryGetProvider(provider)?.recordedByTranscriptBinder === true`. It looks
  the provider up by the tab's own id, so no name is compared.
- The restore step stays pure: no registry import. A tab saved with no
  provider is the default provider's (`s.provider ?? DEFAULT_PROVIDER_ID`, the
  route `src/shared/providers/ids.ts` sanctions). An id this version does not
  know is never asked about, and an answer that throws reads as no.
- The ratchet is green again at the ceilings' totals (269 and 90). No other
  file gained a count.

**Behaviour unchanged.** A Claude Code tab, and a tab saved with no provider,
take their newer record. A Codex tab, a tab of an unknown provider and a
terminal-only tab are never read and restore exactly as saved. With the app's
own two packages registered, that is the old check's answer for every value
of the field (missing, `claude`, `codex`, an empty or unknown id).

**Legacy Codex ledger.** Regenerated with `--skeleton`, `--write` and
`--check --phase candidate` (ledger complete). The
`src/main/session-restore-newest.ts` row is dropped with the script's own
`--allow-drop`: its only hit (P05) was the name check this removes, and the
script refuses to mark an `added` row resolved, so dropping it is the only
route. The two test files' rows record their new hits (P10 in the durability
test; P05 and P07 in the crash resume test), with notes on why each is there.

**Tests.** In `tests/unit/main/session-crash-resume-newest.test.ts`: a tab
saved with no provider takes its newer record and the registry is asked with
the default id; which tabs are read is the registry's answer per tab (a
registry that says yes to Codex and no to Claude Code reads only the Codex
tab, and an unknown id is never asked about); a throwing answer reads as no;
the real Claude Code package declares the member and the real Codex package
does not. In `tests/unit/main/app-session-durability.test.ts`: the real wiring
through the registry moves a Claude Code tab and a tab with no provider,
leaves a Codex tab and a terminal-only tab, and reads nothing once no provider
declares the member. Each was seen red under its mutant: the old check put
back (the ratchet fails both its cases, and four behaviour tests fail); the
wiring loosened to `tryGetProvider(provider) !== null` (the durability test
fails); the declaration removed from the Claude Code package (the package test
fails).
