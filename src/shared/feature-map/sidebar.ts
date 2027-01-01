// Layer: Left panel (2.1.3-beta.44, lane SIDE44). It starts with the lists' two chevrons, which stand where a scrollbar
// stood, and the new group's field; the panel's rows, cards and heads are mapped as their lanes reach them.
import type { MapFeature } from './types'

const R = 'src/renderer/'
const SIDEBAR_PARAGRAPH = 'The sidebar. Saved and Running are one switch'

export const SIDEBAR_FEATURES = [
  {
    id: 'sidebar.lists',
    name: 'Saved and Running lists',
    files: [R + 'components/sidebar/ListEdges.tsx', R + 'components/Sidebar.tsx', R + 'components/sidebar/LeftRunningSection.tsx', R + 'components/sidebar/SessionContextMenu.tsx', R + 'components/sidebar/sidebarMenus.tsx', R + 'components/sidebar/EntryRow.tsx', R + 'components/sidebar/GroupHeader.tsx', R + 'components/sidebar/GroupBlock.tsx', R + 'components/sidebar/GroupHead.tsx', R + 'components/sidebar/MultiSpawnControl.tsx', R + 'components/sidebar/MultiSpawnPopover.tsx', R + 'components/sidebar/QuickStartPanel.tsx', R + 'components/sidebar/SidebarSearch.tsx', R + 'components/ColourMigrationNotice.tsx', R + 'components/ConfigHydrationNotice.tsx', R + 'components/ConfigLoadFailedNotice.tsx', R + 'components/sidebar/ConfigLoadFailedRailIndicator.tsx'],
    knowledge: [{ section: 'sessions', starts: SIDEBAR_PARAGRAPH, covers: 'while there is more above or below, a chevron shows at that edge' }],
    guide: ['saved-configs', 'first-config'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "Lists saved configs and sessions; a Claude Code row's menu has claude.ai, artifacts and sign-in items, and Watchdog switches where it is watched." },
      { assistant: 'codex', kind: 'differs', what: "A Codex row's menu offers Sign in to chatgpt.com where Claude Code has claude.ai, and its safeguard watchdog reads Not available.", says: { words: 'Sign in to chatgpt.com', file: 'src/renderer/components/sidebar/SessionContextMenu.tsx' } },
    ],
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
          { id: 'sidebar.lists.session-menu.watchdog', name: '[data]', anchor: { menu: 1, item: '*' }, kinds: ['action'], does: 'Turns one Watchdog check on or off for the session', explainedBy: { knowledge: [{ section: 'session-watchdog', starts: 'The Session Watchdog is an opt-in helper', covers: 'right-click the session and use the Watchdog auto-retry block' }] } },
          { id: 'sidebar.lists.session-menu.ungroup', name: 'Remove from group', anchor: { menu: 1, item: 'ungroup' }, kinds: ['action'], does: 'Takes the session out of its group' },
          { id: 'sidebar.lists.session-menu.artifacts', name: 'Open artifacts', anchor: { menu: 1, item: 'artifacts' }, kinds: ['action'], does: 'Opens the account\'s artifacts on claude.ai' },
          { id: 'sidebar.lists.session-menu.web', name: '[data]', anchor: { menu: 1, item: 'web' }, kinds: ['action'], does: 'Signs the account in to claude.ai' },
          { id: 'sidebar.lists.session-menu.code', name: '[data]', anchor: { menu: 1, item: 'code' }, kinds: ['action'], does: 'Runs the sign-in in the session\'s terminal' },
          { id: 'sidebar.lists.session-menu.chatgpt', name: '[data]', anchor: { menu: 1, item: 'chatgpt' }, kinds: ['action'], does: 'Signs the account in to chatgpt.com' },
          { id: 'sidebar.lists.session-menu.switch-now', name: 'Switch now', anchor: { menu: 1, item: 'switch-now' }, kinds: ['action'], does: 'Runs the waiting switch at once' },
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
      { id: 'sidebar.lists.saved-tab', name: 'Saved', anchor: { testid: 'panel-tab-saved' }, kinds: ['action'], does: 'Lists your saved configs' },
      { id: 'sidebar.lists.running-tab', name: 'Running', anchor: { testid: 'panel-tab-running' }, kinds: ['action'], does: 'Lists the sessions that are open' },
      { id: 'sidebar.lists.saved-list', name: 'Saved list', anchor: { testid: 'saved-list' }, kinds: ['status'], states: ['shown'] },
      { id: 'sidebar.lists.config-row', name: '[data]', anchor: { testid: 'config-row' }, kinds: ['action', 'context'], does: 'Starts the config, or opens its session' },
      { id: 'sidebar.lists.config-menu', name: 'Config menu', anchor: { testid: 'config-menu' }, kinds: ['status'], states: ['open'] },
      { id: 'sidebar.lists.config-start', name: 'Start', anchor: { testid: 'ctx-start' }, kinds: ['action'], does: 'Starts the config' },
      { id: 'sidebar.lists.config-edit', name: 'Edit', anchor: { testid: 'ctx-edit' }, kinds: ['action'], does: 'Opens the config window on it' },
      { id: 'sidebar.lists.group-header', name: '[data]', anchor: { testid: 'group-header-*' }, kinds: ['action'], does: 'Opens or closes the group, or starts it all' },
    ],
  },
  {
    id: 'sidebar.ask',
    name: 'Ask Conductor box',
    files: [R + 'components/ask/AskBox.tsx', R + 'components/sidebar/AskConductorDock.tsx', R + 'components/HideDockFeatureDialog.tsx'],
    knowledge: [{ section: 'ask-conductor', starts: 'Ask Conductor answers your questions about the app', covers: 'a press opens a field under it, Enter asks, and the answer stands under the field' }],
    guide: ['ask'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "Ask Conductor answers from the app's guide on the assistant you choose, here Claude Code on its reviewer account." },
      { assistant: 'codex', kind: 'differs', what: "Its help session has no band of live figures and no /machines or /accounts. A question also carries its account folder's AGENTS.md, and before 0.179.0 the list of that folder's skills.", says: { words: 'Ask Conductor on Codex, starts without them', file: 'src/shared/app-knowledge.ts' } },
    ],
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
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'A card shows state, Needs you, context, model and effort, and how many agents, shells or watchers run.' },
      { assistant: 'claude', kind: 'gap', what: 'An idle card says working for about a minute after a start.', issue: 961 },
      { assistant: 'codex', kind: 'differs', what: "Needs you lights for its approvals and finished turns only once its account trusts the app's hooks, and its count holds background terminals.", says: { words: 'the attention mark does not light up when Codex asks for approval', file: 'src/shared/app-knowledge.ts' } },
      { assistant: 'codex', kind: 'gap', what: 'A Codex card reads idle while a sub-agent it started is still working.', issue: 901 },
    ],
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
    assistants: { none: 'The page buttons open pages of the app and do not depend on a session.' },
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
    assistants: { none: 'Hiding the sidebar is about the window only.' },
    elements: [
      { id: 'sidebar.toggle.button', name: '[data]', anchor: { testid: 'sidebar-toggle' }, kinds: ['action', 'hover'], does: 'Shows or hides the left panel', hover: '[data]' },
    ],
  },
  {
    id: 'sidebar.tips',
    name: 'Tips',
    files: [R + 'components/sidebar/AskConductorDock.tsx', R + 'components/TipCard.tsx'],
    knowledge: [],
    guide: ['tips'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'A tip about Claude Code carries its mark; tips are not held back by which assistant a session runs.' },
      { assistant: 'codex', kind: 'same', what: 'A tip about Codex carries its mark; tips are not held back by which assistant a session runs.' },
    ],
    elements: [
      { id: 'sidebar.tips.pill', name: '[data]', anchor: { testid: 'sidebar-tip-pill' }, kinds: ['action', 'hover', 'context'], does: 'Opens the tip', hover: 'The tip whole' },
      { id: 'sidebar.tips.next', name: 'Next tip', anchor: { testid: 'sidebar-tip-next' }, kinds: ['action', 'hover'], does: 'Shows the next tip', hover: 'What the arrow does' },
      { id: 'sidebar.tips.card', name: 'Tip card', anchor: { testid: 'tip-card' }, kinds: ['status'], states: ['shown'] },
      { id: 'sidebar.tips.do', name: '[data]', anchor: { testid: 'tip-card-primary' }, kinds: ['action', 'hover'], does: 'Goes where the tip points', hover: 'Where it goes' },
    ],
  },
] as const satisfies readonly MapFeature[]
