// Which feature writes the lines of each tag of the app log (#849). The logger
// ends a line with `feature=<id>` from this table, and
// tests/unit/architecture/log-writers.test.ts holds the table to the text of
// src/main: a tag with no row fails, and so does a row no line uses.
//
// An id has the feature map's shape, layer.feature. The map covers part of the
// app so far, so most ids here are names kept for features it does not have
// yet. No id names an assistant: which one wrote is in the tag.
//
// One row an id, and no tag in two rows. Each tag stands alone in its row, so
// a tag that holds the word "log" is never read as words a screen says. Imports
// nothing.
/** The tags of each feature. */
export const LOG_WRITERS: Readonly<Record<string, readonly string[]>> = {
  'sessions.terminal': ['pty', 'pty-manager', 'conpty', 'binder', 'bind', 'codex-logs', 'session-input', 'claude-provider', 'session-name'],
  'sessions.start': ['spawn', 'spawn-claude', 'launch', 'managed-launch', 'codex-spawn', 'codex-sandbox', 'tab-launch-account', 'login-env', 'path', 'per-session', 'per-session-settings', 'throwaway', 'resume', 'first-start'],
  'sessions.saved': ['session-state', 'session-accounts', 'retention', 'conversations'],
  'sessions.assistant': ['codex', 'codex-submit', 'codex-typed', 'codex-screen', 'codex-skills', 'codex-usage', 'claude-headless', 'claude-version', 'legacy-version', 'start', 'cli', 'prompt-button', 'ask-mod'],
  'sessions.needs-you': ['attention'],
  'sessions.hooks': ['hooks', 'internal-events'],
  'sessions.watchdog': ['watchdog'],
  'sessions.paste': ['paste', 'clipboard-paste', 'codex-paste', 'screenshot', 'snap', 'pictures'],
  'sessions.helper': ['session-helper', 'console-hosts', 'helper-usage'],
  'status-strip.readings': ['statusline', 'status-file', 'status-post', 'status-fan-out'],
  'machines.link': ['remote-helper', 'ssh'],
  'machines.setup': ['machine-tools', 'program-update'],
  'machines.list': ['machines', 'remote-machines', 'helper-health'],
  'accounts.sign-in': ['account-web', 'account-auth', 'account-pane', 'artifacts', 'codex-web', 'client-certificate', 'credentials', 'setup-token'],
  'accounts.list': ['accounts', 'profiles', 'account-profiles', 'provider-accounts', 'registry', 'config-accounts', 'account-logs'],
  'accounts.usage': ['account-usage', 'copilot-usage', 'usage', 'usage-snapshots'],
  'services.tools-server': ['mcp', 'vision-mcp', 'conductor-mcp', 'conductor-tools', 'codex-mcp'],
  'services.state': ['services', 'service-status', 'app-usage', 'diagnostics'],
  'canvas.review': ['canvas', 'canvas-marker', 'canvas-store', 'canvas-review', 'canvas-reviews', 'canvas-review-store', 'canvas-plugin', 'canvas-evidence', 'canvas-completion', 'codex-canvas'],
  'browser.page': ['vision', 'vision-config', 'webview'],
  'reviews.second-opinion': ['codex-review', 'codex-review-usage', 'claude-review'],
  'transcripts.index': ['logs', 'logs2', 'reclaim', 'tail', 'open', 'normalize', 'cleanup', 'machine-conversations'],
  'usage.index': ['tokenomics', 'tokenomics worker', 'usage-history', 'claude-telemetry', 'codex/pricing', 'codex/telemetry'],
  'insights.run': ['insights'],
  'sentinel.checks': ['sentinel'],
  'github.panel': ['github', 'github-config', 'github-cache', 'gh-cli'],
  'updates.app': ['update', 'update-watcher', 'update-server', 'github-update', 'upgrade', 'release-table'],
  'cloud-agents.run': ['cloud-agent'],
  'help.ask': ['help-workspace', 'codex-ask', 'decision-inbox', 'channels', 'ask'],
  'app.saved-data': ['config-manager', 'config-handlers', 'platform-config', 'backup', 'save', 'journals', 'acl', 'scripts', 'memory-scanner', 'leftovers'],
  'app.setup': ['setup', 'first-setup', 'mac-permission'],
  'app.run': ['main', 'boot', 'quit', 'exit', 'splash', 'splash-readings', 'window', 'window-state'],
  'app.freeze': ['freeze', 'jank', 'perf', 'ipc', 'file-thread', 'fs', 'JSON'],
  'app.minute': ['minute'],
}

const BY_TAG: ReadonlyMap<string, string> = new Map(
  Object.entries(LOG_WRITERS).flatMap(([id, tags]) => tags.map((tag) => [tag, id] as const)),
)

/** The id of the feature whose lines carry `tag`, when a row has it. */
export function featureOfTag(tag: string): string | undefined {
  return BY_TAG.get(tag)
}
