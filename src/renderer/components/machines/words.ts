// The Machines page's own words (2.1.3-beta.32, lane L6),
// the ones step L0.1 left to this lane: every word the
// approved "Accounts and Machines" mockup v3 draws on the page that the two
// shared words files (shared/machine-reason-words.ts, shared/account-state-
// words.ts) do not hold. Those two are read here, never changed.
//
// The owner's rule (8 Dec 2026, #565): no sentence anywhere. A state, then
// one to three words of action. Every word and line here is at most four
// words or one reason line, with no full stop at its end
// (tests/unit/renderer/machines-words.test.ts).

export const MACHINES_PAGE_WORDS = Object.freeze({
  // The page and its two parts.
  title: 'Machines',
  thisComputer: 'This computer',
  otherMachines: 'Other machines',
  preview: 'preview',
  // Other machines' "..." menu (2.1.3-beta.34, lane ND; the mockup's
  // kebab-other-machines): its name, and its one item, which opens the
  // Feature Guide on its Machines card (how remote tabs work).
  otherMachinesActions: 'Other machines: actions',
  howItWorks: 'How it works',
  // A remote machine while a Check runs on it.
  checking: 'Checking',
  noMatch: 'No machines match',
  // The bar's sections.
  running: 'Running',
  // 2.1.3-beta.42 (MACP41 stage 8): a machine's Setup section, and its quiet line of what works.
  setup: 'Setup',
  works: 'Works',
  // What a screen reader hears where the eye sees a chevron between two steps of a path, and a dot between two names in Works.
  afterStep: ', then ',
  betweenNames: ', ',
  vmsAndContainers: 'VMs and containers',
  // VMs and containers when the reading found none of them installed.
  noTools: 'None found',
  accounts: 'Accounts',
  software: 'Software',
  connection: 'Connection',
  needsCheck: 'Needs Check',
  helper: 'Helper',
  sessionHelper: 'Session helper',
  selfTest: 'Self-test',
  runSelfTest: 'Run self-test',
  lastSeen: 'Last seen',
  // 2.1.3-beta.44: a machine left out of Transcripts and Tokenomics, by the switch in its bar or the tick in its menu.
  transcripts: 'Transcripts',
  readTranscripts: 'Read its transcripts',
  stopReading: 'Stop reading',
  transcriptsGo: 'Transcripts and usage go',
  name: 'Name',
  address: 'Address',
  // A session's row: whether a tab shows it.
  inATab: 'In a tab',
  noTab: 'No tab',
  // A session on no account: its connection, on its row's pill.
  terminal: 'Terminal',
  partnerTerminal: 'Partner terminal',
  ssh: 'SSH',
  sshPersistent: 'SSH Persistent',
  // A card's Check pill while it needs one, for assistive technology.
  checkIt: 'check it',
  // An account's row.
  openInAccounts: 'Open in Accounts',
  inUse: 'in use',
  signedIn: 'Signed in',
  // The self-test while it runs and once it has passed.
  testRunning: 'Running',
  passedNow: 'Passed now',
  selfTestPassed: 'Self-test passed',
  // Add a machine.
  fillFromConfig: 'Fill from config',
  inactive: 'inactive',
  user: 'User',
  port: 'Port',
  signIn: 'Sign-in',
  keyFile: 'Key file',
  savedPassword: 'Saved password',
  // Step L5.5 (the approved mockup's Add panel): the Key side's path field
  // (its placeholder) and Browse, and the Password side's field. With the
  // form filled from a config that keeps a password, and none typed, the
  // field's placeholder says that config's password is the one used.
  keyFilePlaceholder: '~/.ssh/id_ed25519',
  browse: 'Browse',
  password: 'Password',
  fromConfig: 'From config',
  hostOrIp: 'Host or IP',
  machineName: 'Machine name',
  answered: 'Answered',
  notAnswered: 'Not answered yet',
  alreadyAdded: 'Already added',
  add: 'Add',
  cancel: 'Cancel',
  install: 'Install',
  details: 'Details',
  open: 'Open',
  rename: 'Rename',
  actions: 'Actions',
} as const)

/** One count and its noun, one or many ("1 account", "13 accounts"). */
function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** The accounts count on a machine's card: "13 accounts". */
export function accountsCountText(n: number): string {
  return counted(n, 'account', 'accounts')
}

/** The accounts fold's count in the bar: "13 signed in". */
export function signedInCountText(n: number): string {
  return `${n} signed in`
}

/** The count on a machine's card of what it needs: "2 to set up". */
export function setUpCountText(n: number): string {
  return `${n} to set up`
}

/** The sessions pill on a card: "4 sessions". */
export function sessionsCountText(n: number): string {
  return counted(n, 'session', 'sessions')
}

/** Why Remove is held back: "2 tabs open". */
export function tabsOpenText(n: number): string {
  return `${counted(n, 'tab', 'tabs')} open`
}

/** The page head's scope: "3 machines · 8 sessions running". */
export function machinesScopeText(machines: number, running: number): string {
  return `${counted(machines, 'machine', 'machines')} ${String.fromCharCode(0xb7)} ${counted(running, 'session', 'sessions')} running`
}

/** The toast after an End: "<name> ended". */
export const ENDED = 'ended'
export function endedText(name: string): string {
  return `${name} ${ENDED}`
}

/** The self-test's row once it has run: "Passed 09:14", "Failed 09:14". */
export function selfTestAtText(ok: boolean, time: string): string {
  return `${ok ? 'Passed' : 'Failed'} ${time}`
}

/** The in-use pill's name for assistive technology: "In use: 2 sessions". */
export function inUseLabel(n: number): string {
  return `In use: ${sessionsCountText(n)}`
}

/** The install question of Add's second step: "Install helper on <name>?". */
export const INSTALL_ON = 'Install helper on'
export function installQuestion(name: string): string {
  return `${INSTALL_ON} ${name}?`
}

/** The duplicate Connect found: "Already added", then " as <name>". */
export const ALREADY_ADDED_AS = ' as '
