// Layer: the tab strip (2.1.3-beta.42, lane FMAP; PR 1 maps this one layer to
// element level, to prove the shape before the rest are filled). As the one
// page tab of 2.1.3-beta.40 leaves it: the session tabs and their marks, the
// page tab, More tabs, and the keys that move along the strip. The tab notice
// is not the strip's (it renders from the status strip: the session area).
import type { MapFeature } from './types'

const R = 'src/renderer/'
const TAB_BAR = R + 'components/TabBar.tsx'
const CARD_SAY = R + 'components/sidebar/Badges.tsx#CARD_STATE_SAY'
const LINK_SAY = R + 'lib/tab-toast-words.ts#LINK_WORDS'
const TOAST_SAY = R + 'lib/tab-toast-words.ts#TOAST_WORDS'
/** The knowledge paragraph that says what the strip draws: the needs-you light, the alert mark, the count of tabs out of sight and the tab order. */
const SIDEBAR_PARAGRAPH = 'The sidebar. Saved and Running are one switch'

/** The four alert states a tab wears at its right end, and where the card's table says them. */
const ALERTS = ['error', 'disconnected', 'watchdog-retry', 'watchdog-gave-up'] as const
const ALERT_KEYS = { 'error': 'error', 'disconnected': 'disconnected', 'watchdog-retry': 'retry', 'watchdog-gave-up': 'gaveup' } as const

export const TAB_STRIP_FEATURES = [
  {
    id: 'tab-strip.session-tab',
    name: 'Session tab',
    files: [TAB_BAR, R + 'components/CanvasDecisionNotices.tsx', R + 'stores/tabLinkStore.ts', 'src/shared/extra-args-marks.ts'],
    knowledge: [{ section: 'sessions', starts: SIDEBAR_PARAGRAPH, covers: 'a tab that needs you lights in its own colour, an alert wears its mark at the tab' }],
    guide: ['session-marks'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'The tab shows state, name and extra-argument marks. Claude Code takes the name at each start; /rename renames the tab, on machines too.' },
      { assistant: 'codex', kind: 'differs', what: 'Codex takes no name at its start, so its sessions keep the name the app gave the tab, on every machine; its tabs carry no extra-argument marks.', says: { words: 'Codex takes no name at its start', file: 'src/shared/app-knowledge.ts' } },
    ],
    elements: [
      {
        id: 'tab-strip.session-tab.tab', name: '[data]', anchor: { testid: 'session-tab' }, kinds: ['action', 'hover', 'context'], states: ['open', 'sleeping', 'ended'],
        // In front, it is lit; asleep or ended, its name and lamp step back (styles.css .tab[data-state]).
        says: { table: CARD_SAY, keys: { 'open': null, 'sleeping': 'sleeping', 'ended': 'ended' } },
        does: 'Shows its session, and steps back while it is asleep or ended; a double-click renames the tab', hover: '[data]', opens: 'tab-strip.session-tab.menu',
      },
      {
        id: 'tab-strip.session-tab.lamp', name: 'Lamp', anchor: { testid: 'tab-lamp' }, kinds: ['status'], states: ['attaching', 'restarting', 'disconnected'],
        says: { table: LINK_SAY, keys: { 'attaching': 'attaching', 'restarting': 'restarting', 'disconnected': 'off' } },
        does: "The tab's light; a ring while its session is not there yet",
      },
      {
        id: 'tab-strip.session-tab.alert-mark', name: 'Alert', anchor: { testid: 'tab-alert-mark' }, kinds: ['status', 'hover'], states: ALERTS,
        says: { table: CARD_SAY, keys: ALERT_KEYS }, does: 'Marks an error, a lost connection, or the Watchdog retrying or giving up', hover: CARD_SAY,
      },
      {
        id: 'tab-strip.session-tab.needs-you-mark', name: 'Needs you', anchor: { testid: 'tab-needs-you-mark' }, kinds: ['status', 'hover'], states: ['needs-you'],
        says: { table: TOAST_SAY, keys: { 'needs-you': 'needsYou' } }, does: 'Lit while the session or one of its notices waits for an answer', hover: TOAST_SAY + '.needsYou',
        // The notices a needs-you mark answers for are the toast paragraph's.
        explainedBy: { knowledge: [{ section: 'sessions', starts: "A tab's notices rise as a toast", covers: 'One that needs you, or Disconnected, stays with its action' }] },
      },
      {
        id: 'tab-strip.session-tab.canvas-queue-mark', name: 'Canvases waiting', anchor: { testid: 'tab-canvas-queue-mark' }, kinds: ['status', 'hover'], states: ['canvas-waiting'],
        does: "Lit while the session's canvas review queue is not empty", hover: '[data]',
      },
      {
        id: 'tab-strip.session-tab.canvas-decision-mark', name: 'Canvas decision', anchor: { testid: 'tab-canvas-decision-mark' }, kinds: ['status', 'hover'], states: ['decision-unsent', 'decision-failed'],
        does: "Lit while a canvas decision has not reached the session's agent", hover: '[data]',
      },
      {
        id: 'tab-strip.session-tab.extra-args-mark', name: 'Extra arguments', anchor: { testid: 'tab-extra-args-mark-*' }, kinds: ['status', 'hover'], states: ['channel', 'left-out'],
        when: { harness: ['claude'] }, does: 'Says what the extra arguments load, or why a start left them out', hover: '[data]',
      },
      {
        id: 'tab-strip.session-tab.close', name: 'Close', anchor: { testid: 'session-tab-close' }, kinds: ['action', 'hover', 'key'], keys: ['tab-strip.tab-keys.close-tab'],
        does: 'Closes the session, after the close question', hover: '[data]', calls: [R + 'stores/sshCloseStore.ts#requestCloseSession'],
      },
      {
        id: 'tab-strip.session-tab.rename', name: 'Session name', anchor: { testid: 'tab-rename' }, kinds: ['input'],
        does: 'Renames the tab in place: Enter saves, Escape cancels, blank clears', calls: [R + 'stores/sessionStore.ts#renameSession'],
      },
      {
        id: 'tab-strip.session-tab.menu', name: 'Tab menu', anchor: { menu: 10, testid: 'tab-menu' }, kinds: [],
        items: [
          { id: 'tab-strip.session-tab.menu.rename', name: 'Rename…', anchor: { menu: 10, item: 'rename' }, kinds: ['action'], does: 'Renames the tab in place', opens: 'tab-strip.session-tab.rename' },
          { id: 'tab-strip.session-tab.menu.close', name: 'Close session', anchor: { menu: 10, item: 'close' }, kinds: ['action'], does: 'Closes the session, after the close question', calls: [R + 'stores/sshCloseStore.ts#requestCloseSession'] },
        ],
      },
    ],
  },
  {
    id: 'tab-strip.page-tab',
    name: 'Page tab',
    files: [TAB_BAR, R + 'page-tabs.ts', R + 'page-tab-meta.tsx', R + 'components/PageFrame.tsx'],
    knowledge: [{ section: 'pages', starts: 'A page from the left rail opens in the page tab', covers: 'Right-click a page tab for its menu' }],
    guide: [],
    assistants: { none: 'A page tab holds a page of the app, not a session, so no assistant runs in it.' },
    elements: [
      {
        id: 'tab-strip.page-tab.tab', name: 'Page tab', anchor: { testid: 'page-tab' }, kinds: ['action', 'hover', 'context'], states: ['open', 'pinned'],
        does: 'Shows its page; a right-click opens its menu and chooses nothing', hover: '[data]', opens: 'tab-strip.page-tab.menu',
      },
      {
        id: 'tab-strip.page-tab.close', name: 'Close', anchor: { testid: 'page-tab-close' }, kinds: ['action', 'hover', 'key'], keys: ['tab-strip.tab-keys.close-tab'],
        does: 'Closes the page and goes back to your sessions', hover: '[data]',
      },
      {
        id: 'tab-strip.page-tab.menu', name: 'Page tab menu', anchor: { menu: 43, testid: 'page-tab-menu' }, kinds: [],
        items: [
          { id: 'tab-strip.page-tab.menu.pin', name: 'Pin tab', anchor: { menu: 43, item: 'pin' }, kinds: ['action'], states: ['not-pinned'], does: 'Keeps the page as a tab of its own, and frees the page tab' },
          { id: 'tab-strip.page-tab.menu.close', name: 'Close', anchor: { menu: 43, item: 'close' }, kinds: ['action'], does: 'Closes the page and goes back to your sessions' },
        ],
      },
      { id: 'tab-strip.page-tab.close-page', name: 'Close', anchor: { testid: 'page-close' }, kinds: ['action', 'hover'], does: "Closes the page's tab", hover: 'What it does' },
    ],
  },
  {
    id: 'tab-strip.more-tabs',
    name: 'More tabs',
    files: [TAB_BAR],
    knowledge: [{ section: 'sessions', starts: SIDEBAR_PARAGRAPH, covers: 'a button at its end counts the tabs out of sight, in the colour of the one that most needs you, and lists them' }],
    guide: [],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'A hidden Claude Code tab is listed with its state, Needs you included.' },
      { assistant: 'claude', kind: 'gap', what: 'A Claude Code card for a site its sandbox blocked does not light Needs you, so a hidden tab gives no sign of it in this list.', issue: 886 },
      { assistant: 'codex', kind: 'same', what: "A hidden tab of a Codex session is listed with its state, Needs you included once its account trusts the app's hooks." },
    ],
    elements: [
      {
        id: 'tab-strip.more-tabs.button', name: 'More tabs', anchor: { testid: 'tab-over' }, kinds: ['action', 'hover'],
        does: 'Lists the session tabs out of sight', hover: 'More tabs, and the worst state behind it', opens: 'tab-strip.more-tabs.menu',
      },
      {
        id: 'tab-strip.more-tabs.count', name: 'Count', anchor: { testid: 'tab-over-count' }, kinds: ['status'], states: ['error', 'watchdog-gave-up', 'disconnected', 'needs-you', 'watchdog-retry'],
        says: { table: CARD_SAY, keys: { 'error': 'error', 'watchdog-gave-up': 'gaveup', 'disconnected': 'disconnected', 'needs-you': 'waiting', 'watchdog-retry': 'retry' } },
        does: 'How many tabs are out of sight, with the worst state among them as its mark',
      },
      {
        id: 'tab-strip.more-tabs.menu', name: 'More tabs menu', anchor: { menu: 11, testid: 'tab-over-menu' }, kinds: [],
        items: [
          { id: 'tab-strip.more-tabs.menu.tab', name: '[data]', anchor: { menu: 11, item: '*' }, kinds: ['action'], does: 'Shows that tab, drawn as the strip draws it' },
        ],
      },
      {
        id: 'tab-strip.more-tabs.row-need', name: 'Needs you', anchor: { testid: 'tab-over-need' }, kinds: ['status', 'hover'], states: ['needs-you'],
        says: { table: TOAST_SAY, keys: { 'needs-you': 'needsYou' } }, does: "A row's needs-you mark, as its tab wears it", hover: TOAST_SAY + '.needsYou',
      },
      {
        id: 'tab-strip.more-tabs.row-alert', name: 'Alert', anchor: { testid: 'tab-over-alert' }, kinds: ['status', 'hover'], states: ALERTS,
        says: { table: CARD_SAY, keys: ALERT_KEYS }, does: "A row's alert mark, as its tab wears it", hover: CARD_SAY,
      },
    ],
  },
  {
    id: 'tab-strip.tab-keys',
    name: 'Tab keys',
    // SettingsPage.tsx: the keys are listed and changed there (Settings, Shortcuts).
    files: [R + 'hooks/useKeyboardShortcuts.ts', R + 'utils/shortcuts.ts', R + 'components/Sidebar.tsx', R + 'components/SettingsPage.tsx'],
    knowledge: [{ section: 'shortcuts', starts: 'Ctrl+T creates a new config.', covers: "Ctrl+Tab switches sessions and pages, in the strip's order" }],
    guide: ['tips'],
    assistants: { none: 'The keys move between tabs; they do not look at what runs in them.' },
    elements: [
      { id: 'tab-strip.tab-keys.next-tab', name: 'Next session', anchor: { shortcut: 'nextSession' }, kinds: ['key'], does: "Next tab: sessions and pages, in the strip's order" },
      { id: 'tab-strip.tab-keys.previous-tab', name: 'Previous session', anchor: { shortcut: 'prevSession' }, kinds: ['key'], does: "Previous tab, in the strip's order" },
      { id: 'tab-strip.tab-keys.jump-to-tab', name: 'Jump to tab', anchor: { chord: 'Ctrl+1-9', file: R + 'hooks/useKeyboardShortcuts.ts' }, kinds: ['key'], does: 'Shows the Nth tab, sessions then page tabs' },
      { id: 'tab-strip.tab-keys.close-tab', name: 'Close session', anchor: { shortcut: 'closeSession' }, kinds: ['key'], does: 'Closes the tab in front: a page goes back to your sessions, a session asks first' },
      { id: 'tab-strip.tab-keys.rename-session', name: 'Rename session', anchor: { shortcut: 'renameSession' }, kinds: ['key'], does: 'Renames the open session in place' },
    ],
  },
] as const satisfies readonly MapFeature[]
