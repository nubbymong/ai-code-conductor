// Layer: Accounts (2.1.3-beta.42, #846). This file holds the line in an account's details that says a launch could not
// be what it should (with it the settings part of the session contract, ADR-068), the Setup token row, its windows and
// the Machines ticks (2.1.3-beta.44), the choice of account at a launch, the Accounts page and the accounts group of
// Settings. The rest is counted in NOT_YET until a lane maps it.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const ACCOUNTS_FEATURES = [
  {
    id: 'accounts.launch-notice',
    name: 'Launch notice',
    files: [R + 'components/settings/AccountIsolationNotice.tsx'],
    knowledge: [{ section: 'settings-scope', starts: 'One kind of setting is treated differently in that copy', covers: 'Anything that decides WHICH ACCOUNT a session signs in as is left out' }],
    guide: [],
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
    knowledge: [{ section: 'accounts', starts: 'Setup token (Claude Code accounts', covers: 'the machines it signs in' }],
    guide: [],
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
    elements: [
      { id: 'accounts.launch-choice.account', name: '[data]', anchor: { testid: 'account-launch-select' }, kinds: ['action'], does: 'Opens the list of accounts to start the session with' },
      { id: 'accounts.launch-choice.start', name: 'Launch', anchor: { testid: 'account-launch-confirm' }, kinds: ['action'], does: 'Starts the session with the chosen account' },
      { id: 'accounts.launch-choice.gate', name: 'Choose account for this session', anchor: { testid: 'account-launch-gate' }, kinds: ['notice'] },
    ],
  },
  {
    id: 'accounts.page',
    name: 'Accounts page',
    files: [R + 'components/accounts/AccountsPage.tsx', R + 'components/accounts/AccountCard.tsx', R + 'components/accounts/bar/AccountDetails.tsx', R + 'components/accounts/bar/AddAccount.tsx'],
    knowledge: [{ section: 'codex', starts: 'Each Codex account has its own sign-in folder', covers: 'The menu in each account\'s details on the Accounts page' }],
    guide: ['accounts'],
    elements: [
      { id: 'accounts.page.page', name: 'Accounts', anchor: { page: 'accounts', testid: 'accounts-page' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.add', name: 'Add account', anchor: { testid: 'accounts-add' }, kinds: ['action'], does: 'Opens the ways to add an account' },
      { id: 'accounts.page.sign-in', name: 'Sign in', anchor: { testid: 'accounts-add-sign-in' }, kinds: ['action'], does: 'Starts the sign-in of the new account' },
      { id: 'accounts.page.row', name: '[data]', anchor: { testid: 'accounts-row' }, kinds: ['choice', 'context'], states: ['chosen', 'not-chosen'], does: "Opens the account's bar" },
      { id: 'accounts.page.role', name: 'Role', anchor: { testid: 'accounts-card-role' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.reset', name: 'Reset time', anchor: { testid: 'accounts-card-reset' }, kinds: ['hover'], hover: 'When the limit starts again' },
      { id: 'accounts.page.figure', name: 'Usage figure', anchor: { testid: 'accounts-line-figure' }, kinds: ['hover'], hover: 'What the figure counts' },
      { id: 'accounts.page.used', name: 'Used', anchor: { testid: 'accounts-used' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.running', name: 'Running sessions', anchor: { testid: 'accounts-bar-running' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.sign-in-part', name: 'Sign-in', anchor: { testid: 'accounts-bar-sign-in' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.usage', name: 'Usage', anchor: { testid: 'accounts-bar-usage' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    id: 'accounts.settings',
    name: 'Accounts in Settings',
    files: [R + 'components/settings/accounts/AccountsSurface.tsx', R + 'components/settings/accounts/ProvidersCard.tsx'],
    knowledge: [{ section: 'providers', starts: 'At least one provider always stays on', covers: 'a provider cannot be turned off while anything of it is running' }],
    guide: ['code-review', 'assistants'],
    elements: [
      { id: 'accounts.settings.providers', name: 'Assistants', anchor: { testid: 'providers-card' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.settings.switch', name: '[data]', anchor: { testid: 'provider-switch-*' }, kinds: ['choice'], states: ['ticked', 'unticked'] },
      { id: 'accounts.settings.reviews', name: 'Code reviews', anchor: { testid: 'accounts-code-reviews' }, kinds: ['status'], states: ['shown'] },
    ],
  },
] as const satisfies readonly MapFeature[]
