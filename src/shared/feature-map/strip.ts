// Layer: Status strip (2.1.3-beta.42, #847). The strip under a session's terminal. On the map so far: the mode pill
// (components/strip/ModeControl.tsx), what the session may do and a way to change it; the rest of the strip is counted
// in its own files.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const STRIP_FEATURES = [
  {
    id: 'status-strip.mode',
    name: 'Mode',
    files: [R + 'components/strip/ModeControl.tsx'],
    knowledge: [],
    guide: [],
    tour: [],
    harnessItems: ['mode'],
    elements: [
      {
        id: 'status-strip.mode.pill', name: '[data]', anchor: { testid: 'strip-mode' }, kinds: ['action', 'hover'],
        does: 'Change mode', hover: '[data]',
      },
      {
        id: 'status-strip.mode.menu', name: 'Permissions menu', anchor: { menu: 47, testid: 'mode-menu' }, kinds: [],
        items: [
          { id: 'status-strip.mode.menu.mode', name: '[data]', anchor: { menu: 47, item: '*' }, kinds: ['action'], does: 'Set mode' },
        ],
      },
    ],
  },
  {
    // 2.1.3-beta.44: Switch account is one list at what opened it, with one
    // question in the list's own frame. The account on the status line is one
    // of its doors; the account in the header, a session card's menu (menu 1,
    // item switch-account), the notice that a machine is not signed in and the
    // notice of a refused start (menu 39, item use-another) open the same list.
    id: 'status-strip.account',
    name: 'Switch account',
    files: [R + 'components/SessionStatusStrip.tsx', R + 'components/switch-account/SwitchMenu.tsx'],
    knowledge: [{ section: 'accounts', starts: 'On Windows and Linux you can run each local session', covers: 'Switch account is one list, opened at what you pressed' }],
    guide: ['multi-account'],
    tour: [],
    elements: [
      {
        id: 'status-strip.account.pill', name: '[data]', anchor: { testid: 'strip-account-pill' }, kinds: ['action', 'hover'],
        does: 'Opens the list of accounts to switch the session to', hover: '[data]', opens: 'status-strip.account.list',
      },
      { id: 'status-strip.account.waiting', name: '[data]', anchor: { testid: 'strip-switch-waiting' }, kinds: ['status', 'hover'], states: ['switch-waiting'], hover: 'Switch waiting' },
      { id: 'status-strip.account.signing-in', name: 'Signing in', anchor: { testid: 'strip-signing-in' }, kinds: ['status'], states: ['signing-in'] },
      { id: 'status-strip.account.list', name: 'Switch account', anchor: { testid: 'switch-list' }, kinds: ['context', 'notice'] },
      { id: 'status-strip.account.machine', name: '[data]', anchor: { testid: 'switch-list-machine' }, kinds: ['hover'], hover: '[data]' },
      {
        id: 'status-strip.account.row', name: '[data]', anchor: { testid: 'switch-row-*' }, kinds: ['action', 'hover'],
        does: 'Switches to the account, signs it in, or takes back a waiting switch', hover: '[data]',
      },
      { id: 'status-strip.account.problem', name: '[data]', anchor: { testid: 'switch-list-problem' }, kinds: ['hover'], hover: '[data]' },
      { id: 'status-strip.account.question', name: 'Switch to', anchor: { testid: 'switch-ask' }, kinds: ['notice'] },
      { id: 'status-strip.account.question-account', name: '[data]', anchor: { testid: 'switch-to-*' }, kinds: ['hover'], hover: '[data]' },
      {
        id: 'status-strip.account.when', name: '[data]', anchor: { testid: 'switch-when-*' }, kinds: ['choice'],
        states: ['chosen', 'not-chosen'],
      },
      {
        id: 'status-strip.account.answer', name: '[data]', anchor: { testid: 'switch-ask-*' }, kinds: ['action'],
        does: 'Cancels, waits for the work to end, switches now, starts a new conversation or carries the conversation on',
      },
    ],
  },
] as const satisfies readonly MapFeature[]
