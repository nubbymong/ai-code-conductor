// The form of Claude Code's text-only run: text in, nothing to act with,
// nothing kept. One form, used by the two that make such a run: the Claude
// package's review operations with purpose `analysis` (Ask Conductor's answer
// in place), and Sentinel's analysis, which reads it from here
// (sentinel/sentinel-analysis.ts re-exports it). Constants only: nothing in it
// reads, writes or starts anything.

/** Round 2: the second layer, every tool name the pinned CLI knows, denied
 *  by name (commas, no spaces: the headless spawner's argv rule). */
export const CLAUDE_ANALYSIS_DENIED_TOOLS = [
  'Agent', 'Task', 'Bash', 'BashOutput', 'KillShell', 'KillBash', 'PowerShell', 'REPL', 'JavaScript', 'Monitor', 'Read', 'Write', 'Edit',
  'MultiEdit', 'NotebookEdit', 'NotebookRead', 'Glob', 'Grep', 'LS', 'LSP', 'WebFetch', 'WebSearch', 'WebBrowser', 'TodoWrite', 'Skill',
  'SlashCommand', 'ToolSearch', 'ExitPlanMode', 'EnterPlanMode', 'EnterWorktree', 'ExitWorktree', 'AskUserQuestion', 'SendMessage',
  'SendUserMessage', 'ListAgents', 'TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList', 'TaskOutput', 'TaskStop', 'CronCreate', 'CronDelete',
  'CronList', 'RemoteTrigger', 'PushNotification', 'Sleep', 'Artifact', 'ListMcpResourcesTool', 'ReadMcpResourceTool',
].join(',')

/** The analysis argv (P3.9 rounds 1 and 2). The run is text in, JSON out:
 *  - `--tools=` is the empty tool list (the CLI's "" disables every tool),
 *    written with `=` so the one argument survives the headless spawner's
 *    shell (`--tools ""` would lose the empty argument; claude-headless.ts);
 *  - `--setting-sources=` loads no user, project or local settings file
 *    (their permissions, hooks, plugins and instructions): the CLI's own
 *    empty list, the form it passes to its own child runs;
 *  - `--strict-mcp-config` with no --mcp-config loads no MCP server;
 *  - the denied names are a second layer;
 *  - `--no-session-persistence` (round 3) keeps no transcript of the run in
 *    the account's projects folder;
 *  - `--output-format stream-json` with `--verbose` (the CLI takes the stream
 *    only with both; owner answers review): the run's events as they come,
 *    read while it runs (createClaudeRetryWatch); its last result line is the
 *    envelope the json format prints alone (claudeResultLine).
 *  The run's working folder is an empty one of its own (sentinel/index.ts,
 *  ask-conductor/answer.ts). */
export const CLAUDE_ANALYSIS_ARGS: readonly string[] = [
  '-p', '--model', 'sonnet', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config', '--setting-sources=', '--tools=', '--disallowedTools', CLAUDE_ANALYSIS_DENIED_TOOLS,
]

/** Claude Code's own switches for a text-only run: no CLAUDE.md or memory
 *  file of any scope, no auto memory, and no git status or git instructions
 *  in its context. The analysis's (CLAUDE_ANALYSIS_ENV) and the Insights
 *  roll-up's written analysis's (insights-cross-account.ts). */
export const CLAUDE_TEXT_RUN_SWITCHES: Readonly<Record<string, string>> = Object.freeze({
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1',
})

/** Claude Code's own switches for the analysis run: the text-only run's
 *  (CLAUDE_TEXT_RUN_SWITCHES), and its retry backstop. */
export const CLAUDE_ANALYSIS_ENV: Readonly<Record<string, string>> = Object.freeze({
  ...CLAUDE_TEXT_RUN_SWITCHES,
  // PR 4 (owner answers review): a backstop for a Claude Code that prints no
  // retry line (the pinned 2.1.287 to 2.1.289 print one; which older versions
  // do not is unread, and the VM run checks 2.1.278, the managed floor), where
  // the watch below sees nothing. Its
  // default, 10 retries, outlasts the 3-minute cap when the service cannot be
  // reached (Windows test VM: 192.7 s, then killed and tried again, 6 minutes
  // in all). With 8 it gives its own reason inside the cap, said as
  // unreachable, one attempt: 95.5 s of backoff, about 120 s with its 25%
  // jitter, plus about 3 s for each of 9 refused requests (an estimate from
  // that run). The one setting also covers answered retries (408, 409, 429,
  // 5xx, 529): an analysis rides out an overloaded service for up to 8
  // retries instead of 10; the two dropped would come about 128 to 160 s into
  // the backoff, where the 3-minute cap ends most runs anyway.
  CLAUDE_CODE_MAX_RETRIES: '8',
})
