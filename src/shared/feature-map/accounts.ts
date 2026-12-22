// Layer: Accounts (2.1.3-beta.42, #846). Only the line in an account's details that says a launch could not be what it
// should, and with it the settings part of the session contract (ADR-068), is mapped here. The rest of the Accounts
// page is counted in NOT_YET until a lane maps it.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const ACCOUNTS_FEATURES = [
  {
    id: 'accounts.launch-notice',
    name: 'Launch notice',
    files: [R + 'components/settings/AccountIsolationNotice.tsx'],
    knowledge: [],
    guide: [],
    tour: [],
    // Among what it says: the user's own settings of the program that could not be given to the account.
    harnessItems: ['settings'],
    elements: [
      { id: 'accounts.launch-notice.lead', name: 'Launch result', anchor: { testid: 'account-isolation-lead' }, kinds: ['status', 'notice'], states: ['not-started', 'started-unchecked'] },
      { id: 'accounts.launch-notice.what-to-do', name: 'What to do', anchor: { testid: 'account-isolation-what-to-do' }, kinds: ['action'], does: 'Opens each finding whole, with what to do about it' },
    ],
  },
] as const satisfies readonly MapFeature[]
