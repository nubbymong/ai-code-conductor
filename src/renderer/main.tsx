// FIRST: set window.EXCALIDRAW_ASSET_PATH before @excalidraw/excalidraw can
// evaluate and bake its font URLs. The library loads with the canvas pane, when a
// canvas is first opened (components/latePanes.tsx); set here, the path is there
// whatever loads it. See the module for why it can't live in this file's body.
import './excalidraw-asset-path'
// WP1: the renderer composition root registers the concrete provider
// descriptors at module load. Must stay above `import App` (same reason as
// the excalidraw path above): App's import graph may look descriptors up.
import './providers/compose-at-load'
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { installCanvasFontTrim } from './components/terminal/canvasFontTrim'
import './styles.css'
import { installLongTaskSummary } from './lib/long-task-summary'

// #313: every 2D canvas in this window gets its `font` value with the CSS
// whitespace at its ends removed, before anything renders. The bundled
// Chromium drops a value with a leading space, and the WebGL terminal's glyph
// atlas sends one (see the module). Installed here, once, so all canvases
// behave the same from the start, not only after a GPU terminal has opened.
installCanvasFontTrim()

// Renderer-wide backstop for unhandled promise rejections. IPC read surfaces
// (tokenomics / logs handlers) reject by design on worker crash / restart-backoff
// / query timeout; a store path that forgets to catch would otherwise raise a
// silent unhandled rejection. This SURFACES it to the console: it does not
// swallow it (the rejection still logs), so a stuck loading state stays
// diagnosable. Store-level try/catch remains the primary fix.
window.addEventListener('unhandledrejection', (e) => {
  console.error('[renderer] unhandled promise rejection:', e.reason)
})

// Renderer event-loop jank detector. A self-rescheduling 250ms timer measures
// how late each tick lands vs its scheduled interval; a gap above 4x (~1s) means
// the renderer's main thread was blocked (a freeze). Kept inline rather than
// importing src/main/jank-detector.ts, which pulls in debug-logger (a main-only
// module). The warning lands in the renderer console.
const JANK_INTERVAL_MS = 250
const JANK_STALL_FACTOR = 4
let jankLast = performance.now()
const jankTick = () => {
  const t = performance.now()
  const gap = t - jankLast
  if (gap > JANK_INTERVAL_MS * JANK_STALL_FACTOR) {
    console.warn('[jank] renderer stalled ' + Math.round(gap) + 'ms')
  }
  jankLast = t
  setTimeout(jankTick, JANK_INTERVAL_MS)
}
setTimeout(jankTick, JANK_INTERVAL_MS)

// 2.1.3-beta.34 (freeze tracking): the window's long tasks, summed per minute
// in memory, for the freeze record main writes (lib/long-task-summary.ts).
installLongTaskSummary()

const root = createRoot(document.getElementById('root')!)
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
