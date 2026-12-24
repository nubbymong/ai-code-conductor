// Layer: App (2.1.3-beta.43, #849): what the app does behind its screens. It starts with the minute line of the app log,
// whose writer the log's table (writers.ts) calls app.minute; what a user touches of it is the way to the log.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const APP_FEATURES = [
  {
    id: 'app.minute',
    name: 'Minute line',
    files: ['src/main/log-minute.ts', R + 'components/SettingsPage.tsx'],
    knowledge: ['services'],
    guide: [],
    tour: [],
    elements: [
      {
        id: 'app.minute.open-logs', name: 'Open logs folder', anchor: { testid: 'settings-open-logs' }, kinds: ['action'],
        does: 'Opens the folder the app log and its minute lines are in', calls: ['DEBUG_OPEN_FOLDER'],
      },
    ],
  },
  {
    id: 'app.late-panes',
    name: 'Panes loaded when opened',
    files: [R + 'components/latePanes.tsx'],
    knowledge: [],
    guide: [],
    tour: [],
    elements: [
      {
        id: 'app.late-panes.retry', name: 'Retry', anchor: { testid: 'pane-load-retry' }, kinds: ['action'],
        does: 'Loads the Agent Canvas or the browser pane again after it could not be loaded',
      },
    ],
  },
] as const satisfies readonly MapFeature[]
