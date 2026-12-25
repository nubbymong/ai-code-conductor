import React, { useEffect, useState, type ComponentType } from 'react'

/**
 * The panes that open on a press, loaded when first opened (2.1.3-beta.43): the Agent Canvas, with the drawing library, and the browser.
 * The window's start file holds neither (tests/unit/architecture/start-loads-no-late-part.test.ts).
 *
 * The pane asks for its own file and draws a quiet box in the stage colour until it has it. Not React.lazy with Suspense: React holds a
 * fallback on screen for 300 ms before it shows what replaces it, whatever the load took. A pane whose file will not load says so in its own
 * place, with nothing to press: the Chromium of this Electron keeps a failed import of the file for the window's life, so only a restart
 * loads it (tests/e2e/start-measure.spec.ts turns red on an Electron whose Chromium fetches it again). Anything a pane throws while it
 * draws goes on to the app's error screen, as before.
 */
export function latePane<P extends object>(what: string, load: () => Promise<{ default: ComponentType<P> }>): (props: P) => React.ReactElement {
  /** The pane, or null when its file did not load. */
  type Answer = { Pane: ComponentType<P> | null }
  // One for every tab: asked for once, and a pane loaded once shows at once from then on.
  let answer: Answer | null = null
  let asked: Promise<Answer> | null = null
  const ask = (): Promise<Answer> => (asked ??= load().then(
    (m) => (answer = { Pane: m.default }),
    (error: unknown) => {
      console.error(`[late-pane] ${what} did not load:`, error)
      return (answer = { Pane: null })
    },
  ))
  return function LatePane(props: P) {
    const [got, setGot] = useState(() => answer)
    useEffect(() => {
      if (got) return
      let here = true
      void ask().then((a) => { if (here) setGot(a) })
      return () => { here = false }
    }, [got])
    if (!got) return <div className="flex-1 min-h-0" style={{ background: 'var(--surface-stage)' }} data-testid="pane-loading" />
    if (!got.Pane) {
      return (
        <div className="flex-1 flex items-center justify-center min-h-0 text-sm text-overlay1" style={{ background: 'var(--surface-stage)' }} data-testid="pane-load-failed">
          This part of the app could not be loaded. Restart the app to try again.
        </div>
      )
    }
    return <got.Pane {...(props as React.JSX.IntrinsicAttributes & P)} />
  }
}

type CanvasProps = React.ComponentProps<typeof import('./AgentCanvasPane').default>
type BrowserProps = React.ComponentProps<typeof import('./WebviewPane').default>

export const LateAgentCanvasPane: (props: CanvasProps) => React.ReactElement = latePane<CanvasProps>('The Agent Canvas', () => import('./AgentCanvasPane'))
export const LateWebviewPane: (props: BrowserProps) => React.ReactElement = latePane<BrowserProps>('The browser', () => import('./WebviewPane'))
