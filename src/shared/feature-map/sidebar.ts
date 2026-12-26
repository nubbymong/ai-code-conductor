// Layer: Left panel (2.1.3-beta.44, lane SIDE44). It starts with the lists' two chevrons, which stand where a scrollbar
// stood, and the new group's field; the panel's rows, cards and heads are mapped as their lanes reach them.
import type { MapFeature } from './types'

const R = 'src/renderer/'
const SIDEBAR_PARAGRAPH = 'The sidebar. Saved and Running are one switch'

export const SIDEBAR_FEATURES = [
  {
    id: 'sidebar.lists',
    name: 'Saved and Running lists',
    files: [R + 'components/sidebar/ListEdges.tsx', R + 'components/Sidebar.tsx', R + 'components/sidebar/LeftRunningSection.tsx', R + 'components/sidebar/SessionContextMenu.tsx', R + 'components/sidebar/sidebarMenus.tsx'],
    knowledge: [{ section: 'sessions', starts: SIDEBAR_PARAGRAPH, covers: 'while there is more above or below, a chevron shows at that edge' }],
    guide: ['saved-configs', 'first-config'],
    tour: [],
    elements: [
      { id: 'sidebar.lists.scroll-up', name: 'Scroll up', anchor: { testid: 'list-edge-up' }, kinds: ['action'], does: 'Moves the list up a page less a card; holding it goes on' },
      { id: 'sidebar.lists.scroll-down', name: 'Scroll down', anchor: { testid: 'list-edge-down' }, kinds: ['action'], does: 'Moves the list down a page less a card; holding it goes on' },
      { id: 'sidebar.lists.running', name: 'Running', anchor: { testid: 'running-list' }, kinds: ['status'], states: ['shown'], does: 'The sessions that are running, a card for each' },
      { id: 'sidebar.lists.new', name: 'New', anchor: { testid: 'new-button' }, kinds: ['action', 'hover'], does: 'Opens the New menu', hover: 'New', opens: 'sidebar.lists.new-menu' },
      {
        id: 'sidebar.lists.new-menu', name: 'New menu', anchor: { menu: 9, testid: 'new-menu' }, kinds: [],
        items: [
          { id: 'sidebar.lists.new-menu.config', name: 'Config…', anchor: { menu: 9, item: 'config', testid: 'new-menu-config' }, kinds: ['action'], does: 'Opens the window for a new config' },
          { id: 'sidebar.lists.new-menu.group', name: 'Group…', anchor: { menu: 9, item: 'group', testid: 'new-menu-group' }, kinds: ['action'], does: 'Names a new group of configs' },
        ],
      },
      { id: 'sidebar.lists.group-name', name: 'Group name', anchor: { testid: 'new-group-name' }, kinds: ['input'] },
      { id: 'sidebar.lists.group-ok', name: 'OK', anchor: { testid: 'new-group-ok' }, kinds: ['action'], does: 'Makes the group' },
      {
        id: 'sidebar.lists.session-menu', name: 'Session menu', anchor: { menu: 1, testid: 'session-ctx-menu' }, kinds: [],
        items: [
          { id: 'sidebar.lists.session-menu.rename', name: 'Rename…', anchor: { menu: 1, item: 'rename' }, kinds: ['action'], does: 'Renames the session in place' },
          { id: 'sidebar.lists.session-menu.pin', name: '[data]', anchor: { menu: 1, item: 'pin' }, kinds: ['action'], does: 'Pins or unpins the session\'s config' },
          { id: 'sidebar.lists.session-menu.watchdog', name: '[data]', anchor: { menu: 1, item: '*' }, kinds: ['action'], does: 'Turns one Watchdog check on or off for the session' },
          { id: 'sidebar.lists.session-menu.ungroup', name: 'Remove from group', anchor: { menu: 1, item: 'ungroup' }, kinds: ['action'], does: 'Takes the session out of its group' },
          { id: 'sidebar.lists.session-menu.artifacts', name: 'Open artifacts', anchor: { menu: 1, item: 'artifacts' }, kinds: ['action'], does: 'Opens the account\'s artifacts on claude.ai' },
          { id: 'sidebar.lists.session-menu.web', name: '[data]', anchor: { menu: 1, item: 'web' }, kinds: ['action'], does: 'Signs the account in to claude.ai' },
          { id: 'sidebar.lists.session-menu.code', name: '[data]', anchor: { menu: 1, item: 'code' }, kinds: ['action'], does: 'Runs the sign-in in the session\'s terminal' },
          { id: 'sidebar.lists.session-menu.chatgpt', name: '[data]', anchor: { menu: 1, item: 'chatgpt' }, kinds: ['action'], does: 'Signs the account in to chatgpt.com' },
          { id: 'sidebar.lists.session-menu.switch', name: 'Switch account', anchor: { menu: 1, item: 'switch' }, kinds: ['action'], does: 'Opens the Switch account list beside the card, or takes back a waiting switch', opens: 'status-strip.account.list' },
          { id: 'sidebar.lists.session-menu.restart', name: 'Restart', anchor: { menu: 1, item: 'restart' }, kinds: ['action'], does: 'Restarts the session, after the restart warning' },
          { id: 'sidebar.lists.session-menu.close', name: 'Close session', anchor: { menu: 1, item: 'close' }, kinds: ['action'], does: 'Closes the session, after the close question' },
        ],
      },
      {
        id: 'sidebar.lists.group-menu', name: 'Group menu', anchor: { menu: 48, testid: 'head-menu' }, kinds: [],
        items: [
          { id: 'sidebar.lists.group-menu.start-all', name: 'Start all', anchor: { menu: 48, item: 'start-all' }, kinds: ['action'], does: 'Starts the group\'s configs that are not running' },
          { id: 'sidebar.lists.group-menu.rename', name: 'Rename…', anchor: { menu: 48, item: 'rename' }, kinds: ['action'], does: 'Renames the group in place' },
          { id: 'sidebar.lists.group-menu.delete', name: 'Delete', anchor: { menu: 48, item: 'delete' }, kinds: ['action'], does: 'Deletes the group and keeps its configs' },
        ],
      },
    ],
  },
  {
    id: 'sidebar.ask',
    name: 'Ask Conductor box',
    files: [R + 'components/ask/AskBox.tsx', R + 'components/sidebar/AskConductorDock.tsx'],
    knowledge: [{ section: 'ask-conductor', starts: 'Ask Conductor answers your questions about the app', covers: 'a press opens a field under it, Enter asks, and the answer stands under the field' }],
    guide: ['ask'],
    tour: [],
    elements: [
      { id: 'sidebar.ask.card', name: 'Ask Conductor', anchor: { testid: 'sidebar-ask-card' }, kinds: ['action', 'context', 'hover'], does: 'Opens the field under the card, and closes it', hover: 'What a press does, or why it cannot' },
      { id: 'sidebar.ask.field', name: 'Ask a question', anchor: { testid: 'ask-input' }, kinds: ['input'] },
      { id: 'sidebar.ask.go', name: 'Ask', anchor: { testid: 'ask-go' }, kinds: ['action'], does: 'Asks what is typed; the answer stands under the field' },
      { id: 'sidebar.ask.cancel', name: 'Cancel', anchor: { testid: 'ask-cancel' }, kinds: ['action'], does: 'Stops the question being answered' },
      { id: 'sidebar.ask.try-question', name: 'Question to try', anchor: { testid: 'ask-question-*' }, kinds: ['action'], does: 'Asks that question' },
      { id: 'sidebar.ask.again', name: 'Try again', anchor: { testid: 'ask-again' }, kinds: ['action'], does: 'Asks the same question again' },
      { id: 'sidebar.ask.open-session', name: 'Open as session', anchor: { testid: 'ask-open-session' }, kinds: ['action'], does: 'Opens the Ask tab, a session that has read the guide' },
    ],
  },
  {
    id: 'sidebar.cards',
    name: 'Session cards',
    files: [R + 'components/sidebar/Badges.tsx', R + 'components/sidebar/SessionRow.tsx'],
    knowledge: [{ section: 'sessions', starts: SIDEBAR_PARAGRAPH, covers: 'A number beside that mark says how many agents, shells or watchers the session runs' }],
    guide: ['session-marks'],
    tour: [],
    elements: [
      {
        id: 'sidebar.cards.card', name: '[data]', anchor: { testid: 'session-card' }, kinds: ['action', 'hover', 'context', 'drag'],
        does: 'Shows its session; a right-click opens its menu', hover: 'Why its assistant is unavailable', opens: 'sidebar.lists.session-menu',
      },
      {
        id: 'sidebar.cards.state', name: '[data]', anchor: { testid: 'card-state-pill' }, kinds: ['status', 'hover'],
        states: ['working', 'sleeping', 'needs-you', 'idle', 'ended', 'error', 'disconnected', 'watchdog-retry', 'watchdog-gave-up', 'attaching'],
        says: { table: R + 'components/sidebar/Badges.tsx#CARD_STATE_SAY', keys: { 'working': 'working', 'sleeping': 'sleeping', 'needs-you': 'waiting', 'idle': 'idle', 'ended': 'ended', 'error': 'error', 'disconnected': 'disconnected', 'watchdog-retry': 'retry', 'watchdog-gave-up': 'gaveup', 'attaching': null } },
        does: 'Where the session runs and what it is doing', hover: 'Where it runs and its state',
      },
      { id: 'sidebar.cards.run-count', name: 'Running count', anchor: { testid: 'card-run-count' }, kinds: ['hover'], hover: 'What the session runs, by kind', explainedBy: { guide: ['dynamic-workflows'] } },
    ],
  },
  {
    id: 'sidebar.pages',
    name: 'Page buttons',
    files: [R + 'components/sidebar/SidebarNav.tsx'],
    knowledge: [],
    guide: ['transcripts', 'machines'],
    tour: [],
    elements: [
      { id: 'sidebar.pages.page', name: '[data]', anchor: { testid: 'nav-*' }, kinds: ['action'], does: 'Opens its page, such as Transcripts or Machines' },
    ],
  },
  {
    id: 'sidebar.toggle',
    name: 'Show or hide the left panel',
    files: [R + 'components/TitleBar.tsx'],
    knowledge: [],
    guide: [],
    tour: [],
    elements: [
      { id: 'sidebar.toggle.button', name: '[data]', anchor: { testid: 'sidebar-toggle' }, kinds: ['action', 'hover'], does: 'Shows or hides the left panel', hover: '[data]' },
    ],
  },
] as const satisfies readonly MapFeature[]
