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
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Says what a start could not give a Claude account, such as your own settings or a start check, and what to do.' },
      { assistant: 'codex', kind: 'differs', what: "A Codex account shows only what your own config.toml or instructions could not bring; the start checks are Claude Code's alone.", says: null },
    ],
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
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Makes a one-year token in your browser for the ticked machines, used there only by Claude Code; on a Mac only the primary account can.' },
      { assistant: 'codex', kind: 'differs', what: 'A Codex account has no setup token and no machine tick: it is signed in on each machine from the Machines row.', says: null },
    ],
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
    assistants: [
      { assistant: 'claude', kind: 'same', what: "With two or more accounts (on a machine, signed in or ticked there), a start asks which; a Mac's local sessions take only the primary." },
      { assistant: 'claude', kind: 'gap', what: 'With only one Claude Code account added, a start asks nothing, so it cannot be told to use another sign-in.', issue: 995 },
      { assistant: 'codex', kind: 'differs', what: 'A start asks no account question: each Codex config names its account, and only an account marked Confirm each launch asks.', says: { words: 'Confirm each launch', file: 'src/renderer/components/accounts/ledger.ts' } },
    ],
    elements: [
      { id: 'accounts.launch-choice.account', name: '[data]', anchor: { testid: 'account-launch-select' }, kinds: ['action'], does: 'Opens the list of accounts to start the session with' },
      { id: 'accounts.launch-choice.start', name: 'Launch', anchor: { testid: 'account-launch-confirm' }, kinds: ['action'], does: 'Starts the session with the chosen account' },
      { id: 'accounts.launch-choice.gate', name: 'Choose account for this session', anchor: { testid: 'account-launch-gate' }, kinds: ['notice'] },
    ],
  },
  {
    id: 'accounts.page',
    name: 'Accounts page',
    files: [R + 'components/accounts/AccountsPage.tsx', R + 'components/accounts/AccountCard.tsx', R + 'components/accounts/bar/AccountDetails.tsx', R + 'components/accounts/bar/AddAccount.tsx',
      R + 'components/accounts/PendingAccountCard.tsx',
      // Signing an account in: the parts of the right panel's form and of the window.
      R + 'components/accounts/sign-in/SignInRunView.tsx', R + 'components/accounts/sign-in/KeyStep.tsx', R + 'components/accounts/sign-in/DetailsBlock.tsx',
      R + 'components/accounts/sign-in/NameColourFields.tsx', R + 'components/accounts/sign-in/NamedStep.tsx', R + 'components/accounts/sign-in/SignInGo.tsx',
      R + 'components/accounts/sign-in/parts.tsx',
      R + 'components/accounts/bar/ViewEditor.tsx',
      R + 'components/accounts/ConflictBanner.tsx',
      R + 'components/accounts/ExternalAckDialog.tsx',
      R + 'components/accounts/SignInLayers.tsx',
      R + 'components/accounts/UsageCell.tsx',
      R + 'components/settings/accounts/IdentityEditor.tsx',
      R + 'components/NewAccountPrompt.tsx',
      R + 'components/DateField.tsx'],
    knowledge: [{ section: 'codex', starts: 'Each Codex account has its own sign-in folder', covers: 'The menu in each account\'s details on the Accounts page' }],
    guide: ['accounts'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Add an account by signing in, sign in again, set the reviewer, remove it, and see usage and machines.' },
      { assistant: 'claude', kind: 'gap', what: 'An added Claude Code account has no sign-out in its menu.', issue: 993 },
      { assistant: 'codex', kind: 'differs', what: 'Has Make default, Sign out of Codex and Archive, where Claude Code has Remove; adds by ChatGPT, device code or API key; brings your AGENTS.md and config.toml into added accounts.', says: { words: 'Make default', file: 'src/renderer/components/accounts/bar/AccountDetails.tsx' } },
    ],
    elements: [
      { id: 'accounts.page.page', name: 'Accounts', anchor: { page: 'accounts', testid: 'accounts-page' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.add', name: 'Add account', anchor: { testid: 'accounts-add' }, kinds: ['action'], does: 'Opens the ways to add an account' },
      { id: 'accounts.page.sign-in', name: 'Sign in', anchor: { testid: 'accounts-add-sign-in' }, kinds: ['action'], does: 'Starts the sign-in of the new account' },
      { id: 'accounts.page.row', name: '[data]', anchor: { testid: 'accounts-row' }, kinds: ['choice', 'context'], states: ['chosen', 'not-chosen'], does: "Opens the account's bar" },
      // The card of an account being added: its own press opens its sign-in.
      { id: 'accounts.page.adding', name: '[data]', anchor: { testid: 'accounts-pending-card' }, kinds: ['choice'], states: ['chosen', 'not-chosen'], does: "Opens the account's sign-in" },
      { id: 'accounts.page.adding-name', name: '[data]', anchor: { testid: 'accounts-pending-name' }, kinds: ['hover'], hover: 'The name, whole' },
      { id: 'accounts.page.role', name: 'Role', anchor: { testid: 'accounts-card-role' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.reset', name: 'Reset time', anchor: { testid: 'accounts-card-reset' }, kinds: ['hover'], hover: 'When the limit starts again' },
      { id: 'accounts.page.figure', name: 'Usage figure', anchor: { testid: 'accounts-line-figure' }, kinds: ['hover'], hover: 'What the figure counts' },
      { id: 'accounts.page.used', name: 'Used', anchor: { testid: 'accounts-used' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.running', name: 'Running sessions', anchor: { testid: 'accounts-bar-running' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.sign-in-part', name: 'Sign-in', anchor: { testid: 'accounts-bar-sign-in' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.page.usage', name: 'Usage', anchor: { testid: 'accounts-bar-usage' }, kinds: ['status'], states: ['shown'] },
      // Its buttons are the shared dialog buttons, whose own insides the scan reads as theirs.
      { id: 'accounts.page.way', name: '[data]', anchor: { testid: 'sign-in-way-*' }, kinds: ['choice', 'hover'], states: ['chosen', 'not-chosen'], hover: 'What the way is' },
      { id: 'accounts.page.who', name: '[data]', anchor: { testid: 'sign-in-who-*' }, kinds: ['choice', 'hover'], states: ['chosen', 'not-chosen'], hover: 'What happens to the account' },
      { id: 'accounts.page.details', name: 'Details', anchor: { testid: 'sign-in-details' }, kinds: ['action'], does: 'Shows what the program says while it signs in' },
      { id: 'accounts.page.copy-address', name: 'Copy address', anchor: { testid: 'sign-in-copy-address' }, kinds: ['action'], does: 'Copies the address of the sign-in page' },
      { id: 'accounts.page.output-line', name: '[data]', anchor: { testid: 'sign-in-output-line' }, kinds: ['hover'], hover: 'The line, whole' },
      { id: 'accounts.page.copy-code', name: 'Copy', anchor: { testid: 'sign-in-copy' }, kinds: ['action'], does: 'Copies the device code' },
      { id: 'accounts.page.show', name: 'Show', anchor: { testid: 'sign-in-show' }, kinds: ['action'], does: 'Shows the sign-in under way' },
      { id: 'accounts.page.another', name: 'This is another account', anchor: { testid: 'sign-in-another' }, kinds: ['hover'], hover: 'Which account stays as it is' },
      { id: 'accounts.page.key', name: 'API key', anchor: { testid: 'sign-in-key' }, kinds: ['input'] },
      { id: 'accounts.page.key-note', name: 'Where the key goes', anchor: { testid: 'sign-in-key-note' }, kinds: ['notice'] },
      { id: 'accounts.page.add-name', name: 'Name', anchor: { testid: 'accounts-add-name' }, kinds: ['input'] },
      { id: 'accounts.page.name', name: 'Name', anchor: { testid: 'sign-in-name' }, kinds: ['input'] },
      { id: 'accounts.page.add-colour', name: 'Colour', anchor: { testid: 'accounts-add-colour-*' }, kinds: ['choice', 'hover'], states: ['chosen', 'not-chosen'], hover: 'The colour, and who uses it' },
      { id: 'accounts.page.colour', name: 'Colour', anchor: { testid: 'sign-in-colour-*' }, kinds: ['choice', 'hover'], states: ['chosen', 'not-chosen'], hover: 'The colour, and who uses it' },
      { id: 'accounts.page.error', name: 'Why it was not added', anchor: { testid: 'sign-in-error' }, kinds: ['notice'] },
      { id: 'accounts.page.why', name: 'Why the button is off', anchor: { testid: 'sign-in-why' }, kinds: ['hover'], hover: 'The line, whole' },
      { id: 'accounts.page.code', name: 'Device code', anchor: { testid: 'sign-in-code' }, kinds: ['hover'], hover: 'How long the code lasts' },
      { id: 'accounts.page.window-note', name: 'Opened a normal window', anchor: { testid: 'sign-in-window-note' }, kinds: ['hover'], hover: 'Why no private window' },
      { id: 'accounts.page.moving', name: 'Bringing your conversations over', anchor: { testid: 'sign-in-moving' }, kinds: ['hover'], hover: 'What is being carried' },
      { id: 'accounts.page.left', name: 'Files left behind', anchor: { testid: 'sign-in-left' }, kinds: ['hover'], hover: 'What was left, and where it stays' },
      { id: 'accounts.page.failed-why', name: 'Why it failed', anchor: { testid: 'sign-in-failed-why' }, kinds: ['hover'], hover: 'The reason, whole' },
    ],
  },
  {
    id: 'accounts.settings',
    name: 'Accounts in Settings',
    files: [R + 'components/settings/accounts/AccountsSurface.tsx', R + 'components/settings/accounts/ProvidersCard.tsx', R + 'components/settings/accounts/ManagedAccountsSection.tsx'],
    knowledge: [{ section: 'providers', starts: 'At least one provider always stays on', covers: 'a provider cannot be turned off while anything of it is running' }],
    guide: ['code-review', 'assistants'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Settings choose where claude.ai sign-ins and artifacts open, and which account a resumed session uses.' },
      { assistant: 'claude', kind: 'gap', what: 'An empty .claude folder is made at each start with Claude Code switched off.', issue: 983 },
      { assistant: 'codex', kind: 'differs', what: 'No place setting for chatgpt.com: its sign-in opens in a window of the app. Claude Code has one for claude.ai and artifacts. Archived accounts and unfinished setups are listed here, for Codex only.', says: { words: 'claude.ai sign-in and artifacts', file: 'src/renderer/components/settings/accounts/AccountsSurface.tsx' } },
    ],
    elements: [
      { id: 'accounts.settings.providers', name: 'Assistants', anchor: { testid: 'providers-card' }, kinds: ['status'], states: ['shown'] },
      { id: 'accounts.settings.switch', name: '[data]', anchor: { testid: 'provider-switch-*' }, kinds: ['choice'], states: ['ticked', 'unticked'] },
      { id: 'accounts.settings.reviews', name: 'Code reviews', anchor: { testid: 'accounts-code-reviews' }, kinds: ['status'], states: ['shown'] },
    ],
  },
] as const satisfies readonly MapFeature[]
