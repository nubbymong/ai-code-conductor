// The menu inventory (2.1.3-beta.38, lane MENU38, moved out of one-menu.test.ts
// in 2.1.3-beta.42, lane FMAP): every right-click and "..." menu of the app by
// its number, its name, and the function that returns its entries; the numbers
// retired; and the pins the one-menu scan holds (each mount of the part, each
// trigger, each right-click). Two tests read it: one-menu.test.ts (its five
// rules, unchanged) and feature-map.test.ts (each menu is an element of the
// feature map, and each literal entry of its function an item of it).
//
// A number is never reused. A new menu is added here with the next number.

/** The one menu part: the only file that may set a menu role, and DotsButton's home. */
export const PART = 'src/renderer/components/ui/ItemMenu.tsx'

export interface MenuDef {
  n: number
  /** The name the menu pins (menu-pins.test.tsx) and the map use. */
  name: string
  /** The function that returns its entries, as `<file>#<name>`; null where its entries are written in the mount. */
  fn: string | null
}

const C = 'src/renderer/components/'

/** The menus on the part, by their number: every live menu, nothing is owed. 41 is the Start session dialog's
 *  Account menu, 42 the status strip's Effort menu, 43 a page tab's menu, 44, 45 and 46 the Logs page's More,
 *  the open conversation's More and its Export, 47 the status strip's mode menu, 48 a saved group's heading. */
export const MENUS: readonly MenuDef[] = [
  { n: 1, name: 'Session row', fn: C + 'sidebar/SessionContextMenu.tsx#sessionMenu' },
  { n: 2, name: 'Config row', fn: C + 'sidebar/sidebarMenus.tsx#configMenu' },
  { n: 4, name: 'Quick Start header', fn: C + 'sidebar/sidebarMenus.tsx#quickStartMenu' },
  { n: 5, name: 'Running group header', fn: C + 'sidebar/sidebarMenus.tsx#runningHeadMenu' },
  { n: 6, name: "The sidebar's own", fn: C + 'sidebar/sidebarMenus.tsx#sidebarMenu' },
  { n: 7, name: 'Dock rows', fn: C + 'sidebar/sidebarMenus.tsx#dockRowMenu' },
  { n: 8, name: 'Left running card', fn: C + 'sidebar/LeftRunningSection.tsx#leftRunningMenu' },
  { n: 9, name: 'New', fn: C + 'sidebar/sidebarMenus.tsx#newMenu' },
  { n: 10, name: 'Tab', fn: C + 'TabBar.tsx#tabMenu' },
  { n: 11, name: 'More tabs', fn: C + 'TabBar.tsx#overTabsMenu' },
  { n: 12, name: 'Tab notice', fn: C + 'TabToast.tsx#noticeMenu' },
  { n: 13, name: 'Terminal', fn: C + 'TerminalContextMenu.tsx#terminalMenu' },
  { n: 15, name: 'Model', fn: C + 'strip/ModelEffortControls.tsx#modelMenu' },
  { n: 16, name: 'Command button', fn: C + 'command-bar/menus.tsx#commandMenu' },
  { n: 17, name: 'Core tool', fn: C + 'command-bar/menus.tsx#coreToolMenu' },
  { n: 18, name: 'Partner', fn: C + 'command-bar/menus.tsx#partnerMenu' },
  { n: 19, name: 'Section label', fn: C + 'command-bar/menus.tsx#sectionMenu' },
  { n: 20, name: 'Bar', fn: C + 'command-bar/menus.tsx#barMenu' },
  { n: 21, name: 'Band', fn: C + 'command-bar/menus.tsx#bandMenu' },
  { n: 22, name: 'Add', fn: C + 'command-bar/menus.tsx#addMenu' },
  { n: 23, name: 'Snap', fn: C + 'ScreenshotButton.tsx#snapMenu' },
  { n: 24, name: 'Services head', fn: C + 'services/servicesMenus.ts#servicesHeadMenu' },
  { n: 25, name: 'Service row', fn: C + 'services/servicesMenus.ts#serviceRowMenu' },
  { n: 26, name: 'Helper card', fn: C + 'services/servicesMenus.ts#helperCardMenu' },
  { n: 27, name: 'Sentinel head', fn: C + 'sentinel/sentinelMenu.ts#sentinelHeadMenu' },
  { n: 28, name: 'Account card', fn: C + 'accounts/AccountsPage.tsx#accountLineMenu' },
  { n: 29, name: 'Account details', fn: C + 'accounts/bar/AccountDetails.tsx#accountDetailsMenu' },
  { n: 30, name: "An account's machines", fn: C + 'accounts/bar/MachinesRow.tsx#machineOffersMenu' },
  { n: 31, name: 'Machine bar head', fn: C + 'machines/machineMenus.ts#machineBarMenu' },
  { n: 32, name: "A machine's session row", fn: C + 'machines/machineMenus.ts#machineSessionMenu' },
  { n: 33, name: 'Accounts section', fn: C + 'machines/machineMenus.ts#machineAccountsMenu' },
  { n: 34, name: 'Account row', fn: C + 'machines/machineMenus.ts#machineAccountMenu' },
  { n: 35, name: 'Other machines', fn: C + 'machines/machineMenus.ts#otherMachinesMenu' },
  { n: 36, name: 'Fill from config', fn: C + 'machines/AddMachinePanel.tsx#fillMenu' },
  { n: 37, name: 'Canvas history', fn: null },
  { n: 38, name: 'Canvas queue', fn: null },
  { n: 39, name: 'Launch notice', fn: C + 'LaunchAckConfirm.tsx#launchAckMenu' },
  { n: 40, name: 'Tip card', fn: C + 'TipCard.tsx#tipCardMenu' },
  { n: 41, name: 'Start session account', fn: C + 'switch-account/startRows.tsx#startMenu' },
  { n: 42, name: 'Effort', fn: C + 'strip/ModelEffortControls.tsx#effortMenu' },
  { n: 43, name: 'Page tab', fn: C + 'TabBar.tsx#pageTabMenu' },
  { n: 44, name: 'Logs more', fn: C + 'GlobalLogsView.tsx#logsMenu' },
  { n: 45, name: 'Conversation more', fn: C + 'logs/OpenConversation.tsx#conversationMenu' },
  { n: 46, name: 'Conversation export', fn: C + 'logs/ConversationButtons.tsx#exportMenu' },
  { n: 47, name: 'Mode', fn: C + 'strip/ModeControl.tsx#modeMenu' },
  { n: 48, name: 'Saved group header', fn: C + 'sidebar/sidebarMenus.tsx#savedHeadMenu' },
]

/** The numbers of the live menus. */
export const MOVED: readonly number[] = MENUS.map((m) => m.n)

// --- the pins -------------------------------------------------------------------

/** The menus of the inventory that are gone, with why. 14, the tab header's
 *  conversation caret (CXF38 part 2, 2.1.3-beta.38): Pick a conversation is
 *  a choice inside the Restart warning, and the caret is no more. */
export const RETIRED: Record<number, string> = {
  3: 'a saved group\'s heading as sections drew it: its one entry moved the group to a section, and the panel has groups only (2.1.3-beta.44; its heading\'s own menu is 48)',
  14: 'the tab header\'s conversation caret: Pick a conversation is a choice in the Restart warning',
}

/** Rule 4: every mount of the part, by file: how many it draws, and the menus they are. */
export const MOUNTS: Record<string, { mounts: number; menus: number[]; what: string; again?: true }> = {
  'src/renderer/components/Sidebar.tsx': { mounts: 4, menus: [2, 5, 6, 9, 48], what: "a config row's (Saved and Quick Start), a group heading's (Running's and Saved's, one mount), the sidebar's own (its empty space, icon rail and top strip), and New" },
  'src/renderer/components/sidebar/QuickStartPanel.tsx': { mounts: 1, menus: [4], what: "the Quick Start heading's" },
  'src/renderer/components/sidebar/AskConductorDock.tsx': { mounts: 1, menus: [7], what: "a dock row's (Ask Conductor's, the tip's)" },
  'src/renderer/components/sidebar/LeftRunningSection.tsx': { mounts: 1, menus: [8], what: "a left-running card's" },
  'src/renderer/components/sidebar/SessionContextMenu.tsx': { mounts: 1, menus: [1], what: "a session row's" },
  'src/renderer/components/TabBar.tsx': { mounts: 2, menus: [10, 11, 43], what: "a session tab's own, More tabs, and a page tab's (the tab's mount, drawn with the page tab's entries: Pin tab while it is not pinned, then Close)" },
  'src/renderer/components/TabToast.tsx': { mounts: 1, menus: [12], what: "a tab notice's More menu" },
  'src/renderer/components/TerminalContextMenu.tsx': { mounts: 1, menus: [13], what: "the terminal's right-click menu, at the pointer on the terminal" },
  'src/renderer/components/strip/ModelEffortControls.tsx': { mounts: 2, menus: [15, 42], what: "the status strip's Model menu (its models, the older under More versions) and its Effort menu (the levels the model runs)" },
  'src/renderer/components/strip/ModeControl.tsx': { mounts: 1, menus: [47], what: "the status strip's mode menu (what the session may do)" },
  'src/renderer/components/ConductorServicesPanel.tsx': { mounts: 1, menus: [24, 25, 26], what: "the Services head's, a service row's and a machine card's, one at a time" },
  'src/renderer/components/sentinel/SentinelPanel.tsx': { mounts: 1, menus: [27], what: "the Sentinel head's" },
  'src/renderer/components/accounts/AccountsPage.tsx': { mounts: 2, menus: [28, 29], what: "an account card's right-click menu, and the account details' \"...\"" },
  'src/renderer/components/accounts/bar/MachinesRow.tsx': { mounts: 1, menus: [30], what: "an account's machines" },
  'src/renderer/components/MachinesPage.tsx': { mounts: 1, menus: [31], what: "another machine's bar head" },
  'src/renderer/components/machines/BarParts.tsx': { mounts: 3, menus: [32, 33, 34], what: "a machine's session row, its Accounts section and an account row" },
  'src/renderer/components/RemoteMachinesSection.tsx': { mounts: 1, menus: [35], what: 'Other machines' },
  'src/renderer/components/machines/AddMachinePanel.tsx': { mounts: 1, menus: [36], what: 'Fill from config' },
  'src/renderer/components/CanvasHistoryControl.tsx': { mounts: 1, menus: [37], what: "the Agent Canvas's History" },
  'src/renderer/components/CanvasQueuePopover.tsx': { mounts: 1, menus: [38], what: "the Agent Canvas's review queue" },
  'src/renderer/components/LaunchAckConfirm.tsx': { mounts: 1, menus: [39], what: "the launch notice's More menu" },
  'src/renderer/components/TipCard.tsx': { mounts: 1, menus: [40], what: "the tip card's \"...\"" },
  // The config editor draws the same three menus again, from the same rows and the same words (2.1.3-beta.39): `again`.
  'src/renderer/components/config-editor/ModelEffortFields.tsx': { mounts: 2, menus: [15, 42], again: true, what: "the config editor's Model and Effort menus: the status strip's two, drawn again beside the config's own model and effort (a pick is saved for the next start)" },
  'src/renderer/components/config-editor/AccountField.tsx': { mounts: 1, menus: [41], again: true, what: "the config editor's Account menu: the Start session dialog's menu, drawn again in the editor" },
  'src/renderer/components/AccountLaunchGate.tsx': { mounts: 1, menus: [41], what: "the Start session dialog's Account menu" },
  'src/renderer/components/ScreenshotButton.tsx': { mounts: 1, menus: [23], what: "Snap's Rectangle and Window…" },
  'src/renderer/components/GlobalLogsView.tsx': { mounts: 1, menus: [44], what: "the Logs page's More (Export all, Delete all)" },
  'src/renderer/components/logs/OpenConversation.tsx': { mounts: 1, menus: [45], what: "the open conversation's More (Rename, Open project folder, Open in Tokenomics, Delete, which is off while it is live)" },
  'src/renderer/components/logs/ConversationButtons.tsx': { mounts: 1, menus: [46], what: "the open conversation's Export (Markdown, JSON, Copy text)" },
  'src/renderer/components/CommandBar.tsx': { mounts: 7, menus: [16, 17, 18, 19, 20, 21, 22], what: "a command button's (its chip's, and its row's in a band's N more), a core tool's, the Partner tool's two places, a section label's, the bar's own, a band's, and the Add caret's" },
}

/** Rule 2: a trigger other than DotsButton that says it opens a menu: how many
 *  in its file, and the file that mounts the part it opens. */
export const TRIGGERS: Record<string, { count: number; mountedIn: string; what: string }> = {
  'src/renderer/components/Sidebar.tsx': { count: 1, mountedIn: 'src/renderer/components/Sidebar.tsx', what: 'New, a labelled button of the top strip' },
  'src/renderer/components/TabBar.tsx': { count: 1, mountedIn: 'src/renderer/components/TabBar.tsx', what: 'the More tabs count, which carries the worst state of the tabs it lists' },
  'src/renderer/components/strip/ModelEffortControls.tsx': { count: 2, mountedIn: 'src/renderer/components/strip/ModelEffortControls.tsx', what: 'the status strip\'s Model and Effort controls, which show the model and the level they open the menus of' },
  'src/renderer/components/strip/ModeControl.tsx': { count: 1, mountedIn: 'src/renderer/components/strip/ModeControl.tsx', what: "the status strip's mode pill, which shows the mode it opens the menu of" },
  'src/renderer/components/machines/AddMachinePanel.tsx': { count: 1, mountedIn: 'src/renderer/components/machines/AddMachinePanel.tsx', what: 'Fill from config, a labelled button' },
  'src/renderer/components/CanvasHistoryControl.tsx': { count: 1, mountedIn: 'src/renderer/components/CanvasHistoryControl.tsx', what: 'the version control, "plan v3 of 3"' },
  'src/renderer/components/AgentCanvasButton.tsx': { count: 1, mountedIn: 'src/renderer/components/CanvasQueuePopover.tsx', what: "the Canvas button's count, which opens the review queue" },
  'src/renderer/components/config-editor/ModelEffortFields.tsx': { count: 2, mountedIn: 'src/renderer/components/config-editor/ModelEffortFields.tsx', what: "the config editor's Model and Effort controls, labelled fields that show the model and the effort the config starts with" },
  'src/renderer/components/config-editor/AccountField.tsx': { count: 1, mountedIn: 'src/renderer/components/config-editor/AccountField.tsx', what: "the config editor's account control, a labelled field that draws the selected account" },
  'src/renderer/components/AccountLaunchGate.tsx': { count: 1, mountedIn: 'src/renderer/components/AccountLaunchGate.tsx', what: 'the account control, a labelled button that draws the selected account' },
  'src/renderer/components/ScreenshotButton.tsx': { count: 1, mountedIn: 'src/renderer/components/ScreenshotButton.tsx', what: 'the Snap button, a labelled tool of the bar that opens Rectangle and Window…' },
  'src/renderer/components/logs/ConversationButtons.tsx': { count: 1, mountedIn: 'src/renderer/components/logs/ConversationButtons.tsx', what: "Export, a labelled button of the open conversation's head that opens Markdown, JSON and Copy text" },
  'src/renderer/components/CommandBar.tsx': { count: 2, mountedIn: 'src/renderer/components/CommandBar.tsx', what: 'the Partner tool on a far tab, a labelled button that opens its two places; and the Add caret, "More ways to add", joined to Add' },
}

/** Rule 3: every onContextMenu, by file, at its count, and what it is. */
export const CONTEXT: Record<string, { count: number; what: string }> = {
  'src/renderer/components/ui/ItemMenu.tsx': { count: 1, what: 'the part itself: a right-click on an open menu is swallowed' },
  'src/renderer/components/services/ServicesParts.tsx': { count: 1, what: 'a service row opens its menu at the pointer (24, 25)' },
  'src/renderer/components/services/MachineCard.tsx': { count: 1, what: "a machine's card opens its menu at the pointer (26)" },
  'src/renderer/components/accounts/AccountCard.tsx': { count: 1, what: "an account card opens its menu at the pointer (28)" },
  'src/renderer/components/CanvasPauseShield.tsx': { count: 1, what: 'the canvas pause shield swallows a right-click on the paused canvas' },
  'src/renderer/components/CommandBar.tsx': { count: 7, what: "the command bar's menus open at the pointer: a band's (21), a section label's and its chip's (19), a command button's and its row's in N more (16), a core tool's (17), the bar's own (20)" },
  'src/renderer/components/CommandDialog.tsx': { count: 1, what: 'the command dialog keeps a right-click from reaching what is under it' },
  'src/renderer/components/Sidebar.tsx': { count: 7, what: "the sidebar's menus open at the pointer: its own (6), a config row's (2), a Saved group's (48), a Running group's (5), a session row's (1)" },
  'src/renderer/components/TabBar.tsx': { count: 2, what: "a session tab hands its right-click to its menu (10), a page tab to its menu (43)" },
  'src/renderer/components/command-bar/AnnounceBox.tsx': { count: 2, what: "Announce's compose box: a right-click on its backdrop is an inert dismiss, one inside it stays there" },
  'src/renderer/components/command-bar/ArgsPopover.tsx': { count: 2, what: "the arguments popover: a right-click on its backdrop is an inert dismiss, one inside it is swallowed" },
  'src/renderer/components/command-bar/BandOverflow.tsx': { count: 2, what: "a band's N more: a right-click on its backdrop is an inert dismiss; a row hands its right-click to its button's menu (16)" },
  'src/renderer/components/command-bar/NotesTool.tsx': { count: 1, what: "the notes popover: a right-click on its backdrop is an inert dismiss" },
  'src/renderer/components/command-bar/chips.tsx': { count: 3, what: "Announce swallows a right-click; a section label and a chip hand theirs to their menu (19, 16)" },
  'src/renderer/components/settings/CustomCommandsTab.tsx': { count: 1, what: "Settings' custom commands list: a right-click on a chip opens its editor, as a press does" },
  'src/renderer/components/sidebar/AskConductorDock.tsx': { count: 4, what: "the dock's two rows, collapsed and open, open their menu at the pointer (7)" },
  'src/renderer/components/sidebar/ConfigLoadFailedRailIndicator.tsx': { count: 1, what: "the sidebar rail's config notice: a right-click on its backdrop is an inert dismiss" },
  'src/renderer/components/sidebar/ConfigRow.tsx': { count: 1, what: "a config row hands its right-click to its entry row (2)" },
  'src/renderer/components/sidebar/EntryRow.tsx': { count: 1, what: "a config row opens its menu at the pointer (2)" },
  'src/renderer/components/sidebar/GroupHead.tsx': { count: 1, what: "a group heading hands its right-click, its name's too, to its menu (5, 48)" },
  'src/renderer/components/sidebar/GroupHeader.tsx': { count: 1, what: "a Saved group heading hands its right-click to its menu (48)" },
  'src/renderer/components/sidebar/QuickStartPanel.tsx': { count: 2, what: "the Quick Start heading (4) and its rows (2) open their menu at the pointer" },
  'src/renderer/components/sidebar/LeftRunningSection.tsx': { count: 1, what: "a left-running card opens its menu at the pointer (8)" },
  'src/renderer/components/sidebar/SessionGroupHeader.tsx': { count: 1, what: "a Running group heading hands its right-click to its menu (5)" },
  'src/renderer/components/sidebar/SessionRow.tsx': { count: 1, what: "a session row hands its right-click to its menu (1)" },
  'src/renderer/components/switch-account/SwitchMenu.tsx': { count: 1, what: 'the Switch account list keeps a right-click from reaching what is under it' },
  'src/renderer/components/tokenomics/SessionDetailDrawer.tsx': { count: 1, what: 'the tokenomics drawer keeps a right-click from reaching what is under it' },
}

/** Files that hold a menu's words without drawing it. */
export const WORD_FILES = ['src/renderer/lib/tab-toast-words.ts']
