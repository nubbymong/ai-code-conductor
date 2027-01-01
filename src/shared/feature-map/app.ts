// Layer: App (2.1.3-beta.43, #849): what the app does behind its screens. It starts with the minute line of the app log,
// whose writer the log's table (writers.ts) calls app.minute; what a user touches of it is the way to the log. The app's
// name at the top of the window is here too.
import type { MapFeature } from './types'
import { APP_NAME } from '../app-name'

const R = 'src/renderer/'

export const APP_FEATURES = [
  {
    id: 'app.minute',
    name: 'Minute line',
    files: ['src/main/log-minute.ts', R + 'components/SettingsPage.tsx'],
    knowledge: ['services', { section: 'troubleshooting', starts: 'If a session tab reads Not started', covers: 'Settings, General, App log opens the app\'s own logs folder' }],
    guide: ['kept-and-sent'],
    assistants: { none: 'The reading is of the app itself and names no assistant.' },
    elements: [
      {
        id: 'app.minute.open-logs', name: 'Open logs folder', anchor: { testid: 'settings-open-logs' }, kinds: ['action'],
        does: 'Opens the folder the app log and its minute lines are in', calls: ['DEBUG_OPEN_FOLDER'],
      },
    ],
  },
  {
    id: 'app.name',
    name: 'App name',
    files: [R + 'components/TitleBar.tsx'],
    knowledge: [{ section: 'names', starts: 'This app is', covers: `This app is ${APP_NAME}. It was called` }],
    guide: [],
    assistants: { none: "The app's own name is the same whatever runs in it." },
    elements: [
      { id: 'app.name.title', name: 'App name', anchor: { testid: 'titlebar-app-name' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    // 2.2.1: the dot on the bottom bar that says whether the Claude Code program is there.
    id: 'app.cli-check',
    name: 'Program check',
    files: [R + 'components/BottomBar.tsx'],
    knowledge: [],
    guide: [],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'The bottom bar checks that the Claude Code program is there, and offers help when it is not.' },
      { assistant: 'codex', kind: 'gap', what: 'The bottom bar does not say when the Codex program is missing.', issue: 1011 },
    ],
    elements: [
      {
        id: 'app.cli-check.dot', name: 'CLI', anchor: { testid: 'bottom-bar-cli' }, kinds: ['action', 'hover', 'status'], states: ['shown', 'not-installed'],
        when: { harness: ['claude'] }, does: 'Opens help when Claude Code is not found', hover: 'Whether Claude Code was found',
      },
      // Out of sight: what a screen reader is told once the check settles on not found.
      { id: 'app.cli-check.said', name: 'CLI not found', anchor: { testid: 'bottom-bar-cli-status' }, kinds: ['status'], states: ['not-installed'], when: { harness: ['claude'] } },
    ],
  },
  {
    id: 'app.key-store',
    name: 'No key store on this computer',
    files: [R + 'components/NoKeyStoreAsk.tsx'],
    knowledge: [{ section: 'privacy', starts: 'On a Linux computer with no key store', covers: 'you save it or stop' }],
    guide: [],
    assistants: { none: "The key store keeps the app's secrets the same way for every assistant." },
    elements: [
      { id: 'app.key-store.question', name: 'Before a secret is saved', anchor: { testid: 'no-key-store' }, kinds: ['notice'] },
      { id: 'app.key-store.accepted', name: 'Saved without a key store', anchor: { setting: 'noKeyStoreAccepted' }, kinds: ['choice'], states: ['ticked', 'unticked'], does: 'Set by Save in that question, which is then not asked again' },
    ],
  },
  {
    id: 'app.close',
    name: 'Close the app, and Update and restart',
    files: [R + 'components/KeepRunningDialog.tsx', R + 'components/SessionChips.tsx', R + 'components/CloseSessionRow.tsx', R + 'components/WindowControls.tsx', R + 'components/BottomBar.tsx'],
    knowledge: [{ section: 'sessions', starts: 'Closing or updating with sessions open', covers: 'a chip for each running session' }, { section: 'updates', starts: 'An update asks first when sessions are open', covers: 'Keep running, Close all or Cancel' }],
    guide: ['remote-sessions'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Closing asks first, lists each session still working or with background tasks, and offers to tell it before it ends.' },
      { assistant: 'codex', kind: 'same', what: 'Closing lists a working Codex session, or one with background terminals, and offers to tell it before it ends.' },
      { assistant: 'codex', kind: 'gap', what: 'Closing gives no warning while a sub-agent that Codex started is still working.', issue: 901 },
    ],
    elements: [
      { id: 'app.close.session-chip', name: '[data]', anchor: { testid: 'keep-running-chip' }, kinds: ['hover'], hover: '[data]' },
      { id: 'app.close.assistant-mark', name: 'Assistant mark', anchor: { testid: 'harness-pill' }, kinds: ['hover'], hover: '[data]' },
      { id: 'app.close.session-row', name: '[data]', anchor: { testid: 'keep-running-row' }, kinds: ['hover'], hover: '[data]' },
      { id: 'app.close.tell', name: 'Tell session', anchor: { testid: 'keep-running-row-tell' }, kinds: ['action'], does: 'Types the closing heads-up into the session' },
      { id: 'app.close.go-to-tab', name: 'Go to tab', anchor: { testid: 'keep-running-row-goto' }, kinds: ['action'], does: 'Puts the dialog away and shows the tab' },
      { id: 'app.close.keep', name: 'Keep running', anchor: { testid: 'close-dialog-save' }, kinds: ['action'], does: 'Closes the app and keeps the sessions for the next start; it says Save sessions where an update ends the sessions of this computer, or keeps none anywhere' },
      { id: 'app.close.window-close', name: 'Close window', anchor: { testid: 'window-close-button' }, kinds: ['action'], does: 'Closes the app; it asks first when sessions are open' },
    ],
  },
  {
    id: 'app.resume',
    name: 'Resume sessions, at a start',
    files: [R + 'components/ResumeWindow.tsx', R + 'components/RestoringCover.tsx', R + 'components/UpdateHandoverNotice.tsx'],
    knowledge: [{ section: 'sessions', starts: 'Resume sessions. When the app opens again', covers: 'Press a chip to leave that session out' }],
    guide: ['coming-back'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Sessions reopen on their conversations, under the account each last used, unless you choose Ask each time.' },
      { assistant: 'claude', kind: 'gap', what: 'With Ask each time, resuming asks for the account session by session instead of once in the Resume window.', issue: 912 },
      { assistant: 'codex', kind: 'differs', what: 'Codex sessions reopen in the same conversation under their own Codex account and are never asked which account. On this computer no notice says that a conversation was not found.', says: { words: 'Codex sessions keep their own Codex account', file: 'src/renderer/components/SettingsPage.tsx' } },
    ],
    elements: [
      { id: 'app.resume.chip', name: '[data]', anchor: { testid: 'resume-chip' }, kinds: ['choice', 'hover'], states: ['ticked', 'unticked'], hover: 'Whether it attaches or opens its conversation, or stays running or in history' },
      { id: 'app.resume.window', name: 'Sessions to resume', anchor: { testid: 'resume-window' }, kinds: ['notice'] },
      { id: 'app.resume.resume', name: 'Resume', anchor: { testid: 'resume-window-resume' }, kinds: ['action'], does: 'Resumes the ticked sessions' },
      { id: 'app.resume.cover', name: 'Restoring', anchor: { testid: 'restoring-cover' }, kinds: ['status'], states: ['shown'] },
      { id: 'app.resume.overlay', name: 'Restoring, over the window', anchor: { testid: 'restoring-overlay' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    id: 'app.crash',
    name: 'Something went wrong, after a crash',
    files: [R + 'components/ErrorBoundary.tsx'],
    knowledge: [],
    guide: [],
    assistants: { none: "The crash screen is the app's own and does not depend on a session." },
    elements: [
      { id: 'app.crash.page', name: 'Something went wrong', anchor: { testid: 'crash-page' }, kinds: ['notice'] },
    ],
  },
] as const satisfies readonly MapFeature[]
