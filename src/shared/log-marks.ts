// What the window and main both name for the app log's marks (#849, main's
// log-marks.ts).

/** Every page of the app, in the one order the page pane draws them (renderer page-tabs.ts PAGE_ORDER): the pages a
 *  "page opened" mark may name. */
export const APP_PAGES = ['cloud-agents', 'logs', 'settings', 'insights', 'tokenomics', 'machines', 'vision', 'memory', 'accounts', 'help'] as const

/** What the window sends on log:mark: a text paste with its size in KB, the canvas opened or closed (1), a page's id. */
export type WindowMarkKind = 'paste' | 'canvas' | 'canvas closed' | 'page'
