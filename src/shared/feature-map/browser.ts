// Layer: Browser (2.1.3-beta.43, lane WEBS43): the built-in browser, in the place of a session's terminal. It starts
// with what the page's place offers when this computer's key store does not answer; the rest of the pane is still
// counted in NOT_YET.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const BROWSER_FEATURES = [
  {
    id: 'browser.page',
    name: 'Page',
    files: ['src/main/webview-manager.ts', 'src/main/browser-store/door.ts', R + 'components/WebviewPane.tsx', R + 'components/WebviewButton.tsx'],
    knowledge: [],
    guide: ['web-page'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "A web page in the session's place; its start page offers claude.ai under the session's account, and Claude Code can push a page to it." },
      { assistant: 'codex', kind: 'differs', what: "Its start page offers chatgpt.com under the session's Codex account instead of claude.ai; Codex can push a page to it too.", says: { words: 'not signed in. Sign in to chatgpt.com below, once', file: 'src/renderer/components/WebviewPane.tsx' } },
    ],
    elements: [
      {
        id: 'browser.page.store-retry', name: 'Try again', anchor: { testid: 'browser-store-retry' }, kinds: ['action'],
        does: "Asks this computer's key store once more, and opens the page when it answers", calls: ['BROWSER_STORE_ASK'],
      },
      {
        id: 'browser.page.start-again', name: 'Start again', anchor: { testid: 'browser-store-start-again' }, kinds: ['action'],
        does: 'Empties the one store of a page saved with another key store, or of one with no sign-in kept, and opens the page', calls: ['ACCOUNT_WEB_SIGN_OUT', 'CODEX_WEB_SIGN_OUT', 'WEBVIEW_FORGET', 'BROWSER_STORE_ASK'],
      },
      { id: 'browser.page.button', name: 'Browser', anchor: { testid: 'browser-toggle' }, kinds: ['action', 'hover'], does: "Puts a web page in the session's place", hover: 'What the button does' },
      { id: 'browser.page.address', name: 'Address', anchor: { testid: 'browser-start-address' }, kinds: ['input'] },
      { id: 'browser.page.bar', name: 'Address bar', anchor: { testid: 'browser-nav' }, kinds: ['status'], states: ['shown'] },
      { id: 'browser.page.view', name: 'Web page', anchor: { testid: 'browser-viewport' }, kinds: ['status'], states: ['shown'] },
      { id: 'browser.page.star', name: 'Favourite', anchor: { testid: 'browser-star' }, kinds: ['choice', 'hover'], states: ['chosen', 'not-chosen'], hover: 'Keeps this page' },
      { id: 'browser.page.favourites', name: 'Favourites', anchor: { testid: 'browser-favourites-toggle' }, kinds: ['action', 'hover'], does: 'Shows your favourites', hover: 'What it lists' },
      { id: 'browser.page.external', name: 'Open in browser', anchor: { testid: 'browser-open-external' }, kinds: ['action', 'hover'], does: 'Opens the page in your real browser', hover: 'What it does' },
      { id: 'browser.page.close', name: 'Close', anchor: { testid: 'browser-close' }, kinds: ['action', 'hover'], does: 'Puts the terminal back', hover: 'What it does' },
    ],
  },
  {
    id: 'browser.sketch',
    name: 'Freeze and sketch',
    files: [R + 'components/WebviewPane.tsx', R + 'components/ExcalidrawModal.tsx'],
    knowledge: [{ section: 'draw', starts: 'In a session you can swap the terminal for a browser pane', covers: 'freeze its page into an Excalidraw drawing to sketch over it' }],
    guide: ['excalidraw'],
    assistants: { none: 'You draw over a still of the page and copy it to the clipboard; nothing is sent to an assistant.' },
    elements: [
      { id: 'browser.sketch.freeze', name: 'Freeze', anchor: { testid: 'browser-freeze' }, kinds: ['action', 'hover'], does: 'Takes a picture of the page to draw on', hover: 'What Freeze does' },
      { id: 'browser.sketch.copy', name: 'Copy to clipboard', anchor: { testid: 'excalidraw-copy' }, kinds: ['action'], does: 'Copies the picture with your drawing' },
      { id: 'browser.sketch.close', name: 'Close', anchor: { testid: 'excalidraw-close' }, kinds: ['action'], does: 'Closes the drawing' },
    ],
  },
] as const satisfies readonly MapFeature[]
