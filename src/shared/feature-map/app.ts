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
    guide: ['kept-and-sent'],
    tour: [],
    elements: [
      {
        id: 'app.minute.open-logs', name: 'Open logs folder', anchor: { testid: 'settings-open-logs' }, kinds: ['action'],
        does: 'Opens the folder the app log and its minute lines are in', calls: ['DEBUG_OPEN_FOLDER'],
      },
    ],
  },
  {
    id: 'app.key-store',
    name: 'No key store on this computer',
    files: [R + 'components/NoKeyStoreAsk.tsx'],
    knowledge: [{ section: 'privacy', starts: 'On a Linux computer with no key store', covers: 'you save it or stop' }],
    guide: [],
    tour: [],
    elements: [
      { id: 'app.key-store.question', name: 'Before a secret is saved', anchor: { testid: 'no-key-store' }, kinds: ['notice'] },
      { id: 'app.key-store.accepted', name: 'Saved without a key store', anchor: { setting: 'noKeyStoreAccepted' }, kinds: ['choice'], states: ['ticked', 'unticked'], does: 'Set by Save in that question, which is then not asked again' },
    ],
  },
  {
    id: 'app.close',
    name: 'Close the app, and Update and restart',
    files: [R + 'components/KeepRunningDialog.tsx', R + 'components/SessionChips.tsx', R + 'components/CloseSessionRow.tsx'],
    knowledge: [{ section: 'sessions', starts: 'Closing or updating with sessions open', covers: 'a chip for each running session' }],
    guide: ['remote-sessions'],
    tour: [],
    elements: [
      { id: 'app.close.session-chip', name: '[data]', anchor: { testid: 'keep-running-chip' }, kinds: ['hover'], hover: '[data]' },
      { id: 'app.close.assistant-mark', name: 'Assistant mark', anchor: { testid: 'harness-pill' }, kinds: ['hover'], hover: '[data]' },
      { id: 'app.close.session-row', name: '[data]', anchor: { testid: 'keep-running-row' }, kinds: ['hover'], hover: '[data]' },
      { id: 'app.close.tell', name: 'Tell session', anchor: { testid: 'keep-running-row-tell' }, kinds: ['action'], does: 'Types the closing heads-up into the session' },
      { id: 'app.close.go-to-tab', name: 'Go to tab', anchor: { testid: 'keep-running-row-goto' }, kinds: ['action'], does: 'Puts the dialog away and shows the tab' },
    ],
  },
  {
    id: 'app.resume',
    name: 'Resume sessions, at a start',
    files: [R + 'components/ResumeWindow.tsx'],
    knowledge: [{ section: 'sessions', starts: 'Resume sessions. When the app opens again', covers: 'Press a chip to leave that session out' }],
    guide: ['coming-back'],
    tour: [],
    elements: [
      { id: 'app.resume.chip', name: '[data]', anchor: { testid: 'resume-chip' }, kinds: ['choice', 'hover'], states: ['ticked', 'unticked'], hover: 'Whether it attaches or opens its conversation, or stays running or in history' },
    ],
  },
  {
    id: 'app.crash',
    name: 'Something went wrong, after a crash',
    files: [R + 'components/ErrorBoundary.tsx'],
    knowledge: [],
    guide: [],
    tour: [],
    elements: [
      { id: 'app.crash.page', name: 'Something went wrong', anchor: { testid: 'crash-page' }, kinds: ['notice'] },
    ],
  },
] as const satisfies readonly MapFeature[]
