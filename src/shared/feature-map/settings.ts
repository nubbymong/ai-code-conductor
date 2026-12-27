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
    files: [R + 'components/SettingsPage.tsx', R + 'components/BuildIdentityLine.tsx'],
    knowledge: [],
    guide: ['settings'],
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
    id: 'settings.usage',
    name: 'Usage figures',
    files: [R + 'components/settings/TokenomicsSettings.tsx'],
    knowledge: [],
    guide: ['kept-and-sent'],
    elements: [
      { id: 'settings.usage.section', name: 'Tokenomics', anchor: { testid: 'settings-tokenomics' }, kinds: ['status'], states: ['shown'] },
    ],
  },
] as const satisfies readonly MapFeature[]
