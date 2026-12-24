// Layer: Browser (2.1.3-beta.43, lane WEBS43): the built-in browser, in the place of a session's terminal. It starts
// with what the page's place offers when this computer's key store does not answer; the rest of the pane is still
// counted in NOT_YET.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const BROWSER_FEATURES = [
  {
    id: 'browser.page',
    name: 'Page',
    files: ['src/main/webview-manager.ts', 'src/main/browser-store/door.ts', R + 'components/WebviewPane.tsx'],
    knowledge: [],
    guide: [],
    tour: [],
    elements: [
      {
        id: 'browser.page.store-retry', name: 'Try again', anchor: { testid: 'browser-store-retry' }, kinds: ['action'],
        does: "Asks this computer's key store once more, and opens the page when it answers", calls: ['BROWSER_STORE_ASK'],
      },
    ],
  },
] as const satisfies readonly MapFeature[]
