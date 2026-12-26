// Layer: Accounts (2.1.3-beta.42, #846). Only the line in an account's details that says a launch could not be what it
// should, and with it the settings part of the session contract (ADR-068), and (2.1.3-beta.44) the Setup token row, its
// windows and the Machines ticks are mapped here. The rest of the Accounts page is counted in NOT_YET until a lane maps it.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const ACCOUNTS_FEATURES = [
  {
    id: 'accounts.launch-notice',
    name: 'Launch notice',
    files: [R + 'components/settings/AccountIsolationNotice.tsx'],
    knowledge: [],
    guide: ['accounts'],
    tour: [],
    // Among what it says: the user's own settings of the program that could not be given to the account.
    harnessItems: ['settings'],
    elements: [
      { id: 'accounts.launch-notice.lead', name: 'Launch result', anchor: { testid: 'account-isolation-lead' }, kinds: ['status', 'notice'], states: ['not-started', 'started-unchecked'] },
      { id: 'accounts.launch-notice.what-to-do', name: 'What to do', anchor: { testid: 'account-isolation-what-to-do' }, kinds: ['action'], does: 'Opens each finding whole, with what to do about it' },
    ],
  },
  {
    id: 'accounts.setup-token',
    name: 'Setup token',
    files: [R + 'components/accounts/bar/SetupTokenRow.tsx', R + 'components/accounts/bar/MachinesRow.tsx'],
    knowledge: [{ section: 'accounts', starts: 'Setup token (from 2.1.3-beta.44', covers: 'the machines it signs in' }],
    guide: ['accounts'],
    tour: [],
    elements: [
      // Its buttons are the shared line and dialog buttons, whose own insides the scan reads as theirs.
      { id: 'accounts.setup-token.window', name: 'New token', anchor: { testid: 'token-window' }, kinds: ['notice'] },
      { id: 'accounts.setup-token.waiting', name: 'Approve in your browser', anchor: { testid: 'setup-token-waiting' }, kinds: ['status', 'hover'], states: ['approving'], hover: 'Which account to approve as' },
      { id: 'accounts.setup-token.valid', name: 'Valid until', anchor: { testid: 'setup-token-valid' }, kinds: ['hover'], hover: 'Where the token is kept' },
      { id: 'accounts.setup-token.refused', name: 'Why none was made', anchor: { testid: 'setup-token-refused' }, kinds: ['hover'], hover: 'The reason, whole' },
      { id: 'accounts.setup-token.pick', name: 'Machine name', anchor: { testid: 'accounts-machine-pick' }, kinds: ['hover'], hover: 'What does not work in a session on the token' },
      { id: 'accounts.setup-token.tick', name: 'Use the setup token', anchor: { testid: 'accounts-machine-tick' }, kinds: ['choice'], states: ['ticked', 'unticked'] },
    ],
  },
  {
    id: 'accounts.launch-choice',
    name: 'Account of a launch',
    files: [R + 'components/AccountLaunchGate.tsx'],
    knowledge: [],
    guide: ['first-config', 'transcripts'],
    tour: [],
    elements: [
      { id: 'accounts.launch-choice.account', name: '[data]', anchor: { testid: 'account-launch-select' }, kinds: ['action'], does: 'Opens the list of accounts to start the session with' },
      { id: 'accounts.launch-choice.start', name: 'Launch', anchor: { testid: 'account-launch-confirm' }, kinds: ['action'], does: 'Starts the session with the chosen account' },
    ],
  },
] as const satisfies readonly MapFeature[]
