// Layer: Settings (2.1.3-beta.42, #824). Only what the rename of the page called Logs put on screen is mapped
// here: the hover on the heading of the Transcripts group, which says what the group was called before 2.1.3.
// The rest of Settings is counted in NOT_YET until a lane maps it.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const SETTINGS_FEATURES = [
  {
    id: 'settings.transcripts-group',
    name: 'Transcripts group',
    files: [R + 'components/SettingsPage.tsx', R + 'components/settings/LogsSettings.tsx'],
    knowledge: [],
    guide: ['kept-and-sent'],
    tour: [],
    elements: [
      { id: 'settings.transcripts-group.heading', name: 'Transcripts', anchor: { testid: 'settings-section-hover' }, kinds: ['hover'], hover: 'Logs before 2.1.3' },
      { id: 'settings.transcripts-group.restart', name: 'Restart', anchor: { testid: 'settings-logs-restart' }, kinds: ['action'], does: 'Restarts Transcripts when it stops answering, the same Restart the Services row has' },
    ],
  },
] as const satisfies readonly MapFeature[]
