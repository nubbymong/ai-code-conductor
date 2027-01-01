// Kite's window part: a made-up assistant's descriptor, written against the
// renderer's provider contract only (main.ts beside it is its package). Nothing
// under src/ knows it, and it takes no other assistant's code. Its one option
// of its own is `kiteOptions.wind`.
import type { ConfigForm, RendererProviderDescriptor } from '../../../src/renderer/providers/core'
import { defaultProviderActions } from '../../../src/renderer/providers/core'
import type { TerminalConfig } from '../../../src/renderer/stores/configStore'
import { KITE_ID } from './main'

/** A saved config as Kite's form reads it: the app's config, with Kite's own options. */
export type KiteConfig = TerminalConfig & { kiteOptions?: { wind?: string; permission?: string; extraArgs?: string } }

const configForm: ConfigForm<KiteConfig> = {
  rows: { 'field-account': 'both', 'session-logs': 'both' },
  optionPlaces: { wind: 'field-model', permission: 'permissions-mode', extraArgs: 'startup-arguments' },
  permissions: [{ value: 'ask', label: 'Ask' }],
  defaultPermission: 'ask',
  hasAccount: true,
  read: (config) => ({
    model: config?.kiteOptions?.wind ?? '',
    effort: '',
    permission: config?.kiteOptions?.permission ?? 'ask',
    extraArgs: config?.kiteOptions?.extraArgs ?? '',
    logging: true,
    autoMemory: true,
  }),
  effortRuns: () => true,
  write: (active, values) => {
    if (!active) return { kiteOptions: undefined }
    return { kiteOptions: { wind: values.model || undefined, permission: values.permission, extraArgs: values.extraArgs || undefined } }
  },
  fromRecord: (record) => ({ model: (record as Partial<KiteConfig>).kiteOptions?.wind ?? '', effort: '' }),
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
  actions: (ctx) => defaultProviderActions(kiteDescriptor, ctx),
}
