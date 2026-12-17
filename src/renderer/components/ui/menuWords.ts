// The words of the one menu (2.1.3-beta.38, ui/ItemMenu.tsx): each label more
// than one menu uses, so an action has one name wherever it is offered.
//  R1 sentence case; a name keeps its capitals.
//  R2 the ellipsis only where the press asks for more first (a confirm, a
//     field, a picker).
//  R3 one name per action: here, for every label two menus share.
//  R4 no sentences: a label is an action, a refusal's reason 1 to 4 words.
//  R5 red for an item that ends, deletes or removes.
export const MENU_WORDS = {
  copyReport: 'Copy report',
  openLogs: 'Open logs',
  showLog: 'Show log',
  openAccounts: 'Open Accounts',
  /** Ask first (R2): `asks(MENU_WORDS.rename)`. */
  rename: 'Rename',
  remove: 'Remove',
  archive: 'Archive',
  dismiss: 'Dismiss',
  /** The sidebar's own menu, and the command bar's (another setting). */
  compactView: 'Compact view',
  /** A config row's menu and a session row's. */
  removeFromGroup: 'Remove from group',
  /** A session row's menu and a tab's. */
  closeSession: 'Close session',
  /** A page tab's menu (43): keep the page as a tab of its own, or let it go back to the page tab. */
  pinTab: 'Pin tab',
  unpinTab: 'Unpin tab',
  /** A page tab's menu (43): close the page. */
  close: 'Close',
  /** The status strip's Model menu and its Effort menu: the harness chooses
   *  at the next start. */
  default: 'Default',
  /** Ask first (R2), `asks(...)`: the command bar's bar, band, Add and
   *  section menus. */
  addCommand: 'Add command',
  addSection: 'Add section',
  /** Ask first (R2): a core tool's menu (Notes) and the Add menu. */
  addNote: 'Add note',
  /** Ask first (R2): the command bar's bar, band and Add menus. */
  manageCommands: 'Manage commands',
  /** Ask first (R2), `asks(...)`: a config row's menu and a command button's. */
  edit: 'Edit',
  /** A config row's menu and a command button's. */
  duplicate: 'Duplicate',
  /** A session row's menu and a core tool's (Artifacts). */
  openArtifacts: 'Open artifacts',
  /** A config row's and a saved group's menu, and a command button's. */
  moveToSection: 'Move to section',
  /** A command button's menu and a section label's: a fold of where it goes. */
  move: 'Move',
} as const

/** The reasons an item is refused that more than one menu gives (1 to 4
 *  words, sentence case, no full stop). */
export const MENU_WHY = {
  /** Something on the page is under way. */
  busy: 'Busy',
  /** The line is to be copied before this. */
  copyFirst: 'Copy first',
  /** A tab runs on it. */
  inUse: 'In use',
} as const

/** The label of an action that asks for more first (R2). */
export const asks = (label: string): string => `${label}…`
