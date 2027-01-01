// Layer: Settings (2.1.3-beta.42, #824). This file holds the Transcripts group of Settings (its heading's hover says
// what the group was called before 2.2.0), the Settings page itself (its tabs and the parts the guide shows) and the
// group of the usage figures. The rest of Settings is counted in NOT_YET until a lane maps it.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const SETTINGS_FEATURES = [
  {
    id: 'settings.transcripts-group',
    name: 'Transcripts group',
    files: [R + 'components/SettingsPage.tsx', R + 'components/settings/LogsSettings.tsx'],
    knowledge: [],
    guide: ['kept-and-sent'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'An Index Claude Code switch says whether its conversations are read into Transcripts; its own files stay.' },
      { assistant: 'codex', kind: 'differs', what: 'An Index Codex switch does the same, and Codex conversations are read in only once the notice about it was seen.', says: null },
      { assistant: 'codex', kind: 'gap', what: 'Index subagents does nothing for Codex conversations.', issue: 1013 },
    ],
    elements: [
      { id: 'settings.transcripts-group.heading', name: 'Transcripts', anchor: { testid: 'settings-section-hover' }, kinds: ['hover'], hover: 'Logs before 2.2.0' },
      { id: 'settings.transcripts-group.restart', name: 'Restart', anchor: { testid: 'settings-logs-restart' }, kinds: ['action'], does: 'Restarts Transcripts when it stops answering, the same Restart the Services row has' },
      { id: 'settings.transcripts-group.old-delete', name: 'Delete old recordings', anchor: { testid: 'settings-logs-old-delete' }, kinds: ['action'], does: 'Asks before what earlier betas recorded is deleted' },
      { id: 'settings.transcripts-group.old-sure', name: 'Delete the old', anchor: { testid: 'settings-logs-old-sure' }, kinds: ['action'], does: 'Deletes the old terminal recordings' },
      { id: 'settings.transcripts-group.old-cancel', name: 'Cancel', anchor: { testid: 'settings-logs-old-cancel' }, kinds: ['action'], does: 'Keeps the old terminal recordings' },
      { id: 'settings.transcripts-group.old-word', name: 'Old recordings not deleted', anchor: { testid: 'settings-logs-old-word' }, kinds: ['status'], states: ['shown'] },
      { id: 'settings.transcripts-group.section', name: 'Transcripts', anchor: { testid: 'settings-logs' }, kinds: ['status'], states: ['shown'] },
      { id: 'settings.transcripts-group.row', name: '[data]', anchor: { testid: 'settings-logs-row-*' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    id: 'settings.page',
    name: 'Settings page',
    files: [R + 'components/SettingsPage.tsx', R + 'components/BuildIdentityLine.tsx', R + 'components/settings/AccountLogFoldersPanel.tsx', R + 'components/SettingsRange.tsx', R + 'components/ThemeToggle.tsx'],
    knowledge: [],
    guide: ['settings'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "The settings pages hold what applies to its sessions; App log opens the app's own log folder." },
      { assistant: 'codex', kind: 'differs', what: "App log also lists each Codex account's own log folders, under their own heading.", says: { words: 'Codex log folders', file: 'src/renderer/components/settings/AccountLogFoldersPanel.tsx' } },
    ],
    elements: [
      { id: 'settings.page.page', name: 'Settings', anchor: { page: 'settings' }, kinds: ['status'], states: ['shown'] },
      { id: 'settings.page.tab', name: '[data]', anchor: { testid: 'settings-tab-*' }, kinds: ['action'], does: 'Shows that tab' },
      { id: 'settings.page.theme', name: 'Theme', anchor: { testid: 'settings-theme' }, kinds: ['choice'], states: ['chosen', 'not-chosen'] },
      { id: 'settings.page.channel', name: 'Update Channel', anchor: { testid: 'settings-update-channel' }, kinds: ['choice'], states: ['chosen', 'not-chosen'] },
      { id: 'settings.page.text-size', name: '[data]', anchor: { testid: 'settings-typography-*' }, kinds: ['input'] },
      { id: 'settings.page.statuses', name: 'Statuses', anchor: { testid: 'settings-statuses' }, kinds: ['status'], states: ['shown'] },
      { id: 'settings.page.line-preview', name: 'Status line preview', anchor: { testid: 'status-line-preview-row' }, kinds: ['status'], states: ['shown'] },
      { id: 'settings.page.ask-runs-on', name: 'Ask Conductor runs on', anchor: { testid: 'settings-ask-conductor-runs-on' }, kinds: ['status'], states: ['shown'] },
      { id: 'settings.page.changelog', name: 'View full changelog', anchor: { testid: 'settings-view-changelog' }, kinds: ['action'], does: 'Opens the changelog' },
      { id: 'settings.page.keys-reset', name: 'Reset to Defaults', anchor: { testid: 'settings-shortcuts-reset' }, kinds: ['action'], does: 'Puts every shortcut back' },
      { id: 'settings.page.keys', name: '[data]', anchor: { testid: 'shortcut-keys-*' }, kinds: ['action', 'hover'], does: 'Press it, then the new keys', hover: 'What a press does' },
      { id: 'settings.page.key-test', name: 'Test', anchor: { testid: 'shortcut-test-*' }, kinds: ['action', 'hover'], does: 'Waits for the keys and says if they arrive', hover: 'What a test does' },
      { id: 'settings.page.build', name: 'Version and build', anchor: { testid: 'build-identity-line' }, kinds: ['hover'], hover: 'The build you run' },
    ],
  },
  {
    id: 'settings.watchdog',
    name: 'Session Watchdog',
    files: [R + 'components/SettingsPage.tsx'],
    knowledge: [],
    guide: ['settings'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'When switched on, types a retry after a usage limit resets, an overload or a flagged-safeguard message.' },
      { assistant: 'claude', kind: 'gap', what: 'With an API key, a usage limit on a nearly empty tab is not read, so no retry starts.', issue: 891 },
      { assistant: 'codex', kind: 'differs', what: 'Has the usage limit and overload checks and no safeguard one.', says: { words: 'Claude Code sessions only: Codex has no such message.', file: 'src/renderer/components/SettingsPage.tsx' } },
    ],
    elements: [
      { id: 'settings.watchdog.on', name: 'Session Watchdog', anchor: { setting: 'watchdog' }, kinds: ['choice'], states: ['ticked', 'unticked'], does: 'Turns the automatic retry on for sessions started afterwards' },
      { id: 'settings.watchdog.check', name: '[data]', anchor: { testid: 'watchdog-check-*' }, kinds: ['choice'], states: ['ticked', 'unticked'], does: 'Lets one check type the retry, in sessions started afterwards' },
    ],
  },
  {
    id: 'settings.hooks',
    name: 'Hooks',
    files: [R + 'components/github/config/HooksGatewaySection.tsx', R + 'components/SettingsPage.tsx'],
    knowledge: [],
    guide: ['settings'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'While on, hooks from Claude Code sessions light Needs you, on this computer and on your machines.' },
      { assistant: 'codex', kind: 'differs', what: "Lights Needs you once you trust the app's hooks, once per account and again on each machine; until then a session sends none.", says: { words: 'until you trust them, a Codex session sends none', file: 'src/renderer/components/github/config/HooksGatewaySection.tsx' } },
    ],
    elements: [
      { id: 'settings.hooks.on', name: 'Enabled', anchor: { setting: 'hooksEnabled' }, kinds: ['choice'], states: ['ticked', 'unticked'], does: 'Turns the hook listener on or off' },
      { id: 'settings.hooks.port', name: 'Port', anchor: { setting: 'hooksPort' }, kinds: ['input'] },
    ],
  },
  {
    id: 'settings.usage',
    name: 'Usage figures',
    files: [R + 'components/settings/TokenomicsSettings.tsx'],
    knowledge: [],
    guide: ['kept-and-sent'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'The Tokenomics switch and the account list cover Claude Code accounts, each labelled with its assistant.' },
      { assistant: 'codex', kind: 'same', what: 'The Tokenomics switch and the account list cover Codex accounts, each labelled with its assistant.' },
    ],
    elements: [
      { id: 'settings.usage.section', name: 'Tokenomics', anchor: { testid: 'settings-tokenomics' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    // 2.2.1: the terminal rows of General that reach one assistant only; each row says under it what the others do instead.
    id: 'settings.terminal',
    name: 'Assistant terminal options',
    files: [R + 'components/SettingsPage.tsx', R + 'providers/core/descriptor.ts'],
    knowledge: [{ section: 'shortcuts', starts: 'Right-click in a terminal, with Select and right-click to copy', covers: 'Clickable question options, Disable background tasks and, on Windows, Start in PowerShell are for Claude Code' }],
    guide: ['settings'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Clickable question options and Disable background tasks reach Claude Code sessions started afterwards, here and on machines; Start in PowerShell reaches only local Windows ones.' },
      { assistant: 'codex', kind: 'differs', what: 'None of the three rows reaches Codex; each row says what Codex does instead.', says: { words: 'has no clickable answers', file: 'src/renderer/providers/codex/index.ts' } },
    ],
    elements: [
      {
        id: 'settings.terminal.clickable-questions', name: 'Clickable question options', anchor: { setting: 'clickableQuestions' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], when: { harness: ['claude'] }, does: 'Lets a click pick an answer of a question',
      },
      {
        id: 'settings.terminal.background-tasks', name: 'Disable background tasks', anchor: { setting: 'disableBackgroundTasks' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], when: { harness: ['claude'] }, does: 'Stops a session being moved into the background',
      },
      {
        id: 'settings.terminal.powershell', name: 'Start in PowerShell', anchor: { setting: 'startClaudeInPowerShell' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], when: { harness: ['claude'] }, does: 'Starts a tab on this computer inside Windows PowerShell',
      },
    ],
  },
] as const satisfies readonly MapFeature[]
