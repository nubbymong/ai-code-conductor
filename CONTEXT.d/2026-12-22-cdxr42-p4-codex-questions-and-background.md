## 2026-12-22 -- A Codex question raises Needs you; Codex's background commands count (#855, #857)

- #855: a main-side provider package names the tools its CLI asks the user by
  (`SessionProvider.questionTools`; Codex: `request_user_input`, Claude Code
  none). `attention-source.ts` maps the start of such a call to Needs you in one
  function (`asksTheUser`); its PostToolUse or the next prompt clears it, as for
  any call, and a pending approval is left as it was. The provider of a tab is
  its run's, else the one whose launch holds its gateway token.
- #857: the Codex descriptor fills `backgroundTasksOnScreen` from Codex's own
  line ("N background terminals running"), idle row or status row, above the
  composer: a row counts only when what it says from the number on is Codex's
  summary, or its start as Codex cuts it, all of it dim; anything else counts
  none. The Tell session note now asks to stop background agents and commands.
- The real-Codex CI job asks a question and leaves commands running on a
  stand-in model, at each version the job installs.
- ADR-009: none of its paths is touched; held to the one round before stable.
- Left for #861 (ASK42): a question holds Needs you until it is answered (today
  another action of the session, a sub-agent's included, can clear it). Codex's
  `request_user_input_async`, which does not wait, is not mapped.
