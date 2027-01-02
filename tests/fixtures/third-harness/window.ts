// Kite's window part: a made-up assistant's descriptor, written against the
// renderer's provider contract only (main.ts beside it is its package). Nothing
// under src/ knows it, and it takes no other assistant's code. Its options name
// no field of their own, so a config and a saved tab keep them in
// `harnessOptions.kite`; their rows are the data of its part of the config
// editor. Several are Kite's alone, one or more of them in each group under
// More: two lists (one of them the permission, under an id of Kite's own) and
// four switches, one drawn on this computer alone.
import type { ConfigForm, RendererProviderDescriptor } from '../../../src/renderer/providers/core'
import { defaultProviderActions } from '../../../src/renderer/providers/core'
import { KITE_ID } from './main'

const configForm: ConfigForm = {
  rows: [
    { control: 'model', row: 'field-model', where: 'both', key: 'wind', newConfig: '' },
    // A list that is not the permission, listed ahead of the one that is.
    { control: 'list', row: 'kite-course', where: 'both', key: 'course', group: 'permissions', label: 'Course', testId: 'kite-course', choices: [{ value: 'calm', label: 'Calm' }, { value: 'brisk', label: 'Brisk' }], absent: 'calm', omitsAbsent: true },
    { control: 'list', row: 'kite-mode', where: 'both', key: 'permission', group: 'permissions', label: 'Mode', testId: 'permissions-mode-select', choices: [{ value: 'ask', label: 'Ask' }, { value: 'free', label: 'Free rein', hint: 'Kite changes files without asking', tone: 'danger' }], absent: 'ask', holds: 'permission' },
    { control: 'arguments', row: 'startup-arguments', where: 'both', key: 'extraArgs' },
    { control: 'switch', row: 'session-logs', where: 'both', key: 'loggingEnabled', group: 'session', label: 'Index transcripts', testId: 'logging-enabled', holds: 'logging' },
    { control: 'switch', row: 'kite-gusts', where: 'both', key: 'gusts', group: 'session', label: 'Gusts', testId: 'kite-gusts' },
    { control: 'switch', row: 'kite-tether', where: 'local', key: 'tether', group: 'secrets', label: 'Tether', testId: 'kite-tether' },
    { control: 'switch', row: 'kite-tail', where: 'both', key: 'tail', group: 'startup', label: 'Tail', testId: 'kite-tail' },
    { control: 'switch', row: 'kite-shelf', where: 'both', key: 'shelf', group: 'organise', label: 'Shelf', testId: 'kite-shelf' },
    { control: 'account', row: 'field-account', where: 'both' },
  ],
  carried: {},
  notSaved: 'drop',
  effortRuns: () => true,
  launchHost: () => undefined,
  extraArgsProblem: () => null,
  extraArgsWarnings: () => [],
}

export const kiteDescriptor: RendererProviderDescriptor = {
  id: KITE_ID,
  displayName: 'Kite',
  shortName: 'Kite',
  maturity: 'beta',
  accentToken: 'teal',
  // Its package (main.ts) says the same switch.
  enablement: { settingsKey: 'kiteEnabled', absent: 'undecided', answeredKey: 'kiteAnswered' },
  icon: { viewBox: '0 0 16 16', strokeWidth: 1.5, paths: ['M8 1 14 8 8 15 2 8Z'] },
  copy: {
    enabledSubtitle: 'Kite sessions',
    cliMissing: 'Kite is not installed',
    cliMissingHint: 'Install Kite',
    notSignedIn: 'Not signed in to Kite',
    signedInHint: 'Signed in to Kite',
  },
  setupSteps: [{ id: 'detect', kind: 'detect', title: 'Find Kite' }],
  authMethods: [{ method: 'browser', label: 'Sign in', capability: 'auth.browser' }],
  terminalSettings: {
    classicTerminalCopyPaste: true,
    clickableQuestions: true,
    disableBackgroundTasks: true,
    startClaudeInPowerShell: { instead: 'starts in the shell of the tab' },
  },
  configForm,
  modelControl: {
    models: () => [{ id: 'kite-small', label: 'Kite small', older: false }],
    levels: () => [],
    current: () => ({ model: 'kite-small', name: 'Kite small', level: null, byDefault: true, picker: false }),
    applyModel: () => ({ kind: 'picker' }),
    applyLevel: () => ({ kind: 'refused', why: 'Not offered' }),
    send: () => ({ typed: false, reason: null }),
  },
  modeControl: {
    modes: () => [{ id: 'ask', label: 'Ask', hint: 'Kite asks before it changes a file' }],
    current: () => ({ id: 'ask', label: 'Ask', title: 'Kite asks before it changes a file', from: 'session' }),
    apply: () => ({ kind: 'picker' }),
    send: () => ({ typed: false, reason: null }),
    waiting: () => null,
    answered: () => null,
  },
  // What its tab keeps of main's answer to a start: the course this run was started on.
  startedRecord: ({ launched }) => ({ kiteLaunchedCourse: launched?.kiteCourse }),
  actions: (ctx) => defaultProviderActions(kiteDescriptor, ctx),
}
