import React, { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react'

/**
 * The panes that open on a press, loaded when first opened (2.1.3-beta.43): the Agent Canvas, with the drawing library, and the browser.
 * The window's start file holds neither (tests/unit/architecture/start-loads-no-late-part.test.ts). While a pane loads it is a quiet box in
 * the stage colour. A pane whose file will not load says so in its own place and offers Retry once; anything a pane throws while it draws
 * goes on to the app's error screen, as before.
 */

/** A pane's file did not load: not the same as a pane that threw while it drew. */
class PaneLoadError extends Error {}

class LoadBoundary extends Component<{ failed: ReactNode; children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null }
  static getDerivedStateFromError(error: unknown) {
    return { error }
  }
  render() {
    const { error } = this.state
    if (error === null) return this.props.children
    if (!(error instanceof PaneLoadError)) throw error
    return this.props.failed
  }
}

export function latePane<P extends object>(what: string, load: () => Promise<{ default: ComponentType<P> }>): (props: P) => React.ReactElement {
  const fetch = () => lazy(() => load().catch((error: unknown) => {
    console.error(`[late-pane] ${what} did not load:`, error)
    throw new PaneLoadError(String(error))
  }))
  // One for every tab, so a pane loaded once shows at once from then on.
  let current = fetch()
  return function LatePane(props: P) {
    // This tab's own, so another tab's Retry never remounts a pane that is showing.
    const [Pane, setPane] = useState(() => current)
    const [retried, setRetried] = useState(false)
    const retry = () => {
      if (current === Pane) current = fetch()
      setPane(() => current)
      setRetried(true)
    }
    const failed = (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 min-h-0 text-sm text-overlay1" style={{ background: 'var(--surface-stage)' }} data-testid="pane-load-failed">
        <span>{retried ? `${what} still could not be loaded. Restart the app to try again.` : `${what} could not be loaded.`}</span>
        {!retried && (
          <button type="button" data-testid="pane-load-retry" onClick={retry} className="px-3 h-7 text-xs rounded border bg-surface0/60 border-surface1/80 hover:bg-surface1 text-text">Retry</button>
        )}
      </div>
    )
    return (
      <LoadBoundary key={retried ? 'again' : 'first'} failed={failed}>
        <Suspense fallback={<div className="flex-1 min-h-0" style={{ background: 'var(--surface-stage)' }} data-testid="pane-loading" />}>
          <Pane {...(props as React.JSX.IntrinsicAttributes & P)} />
        </Suspense>
      </LoadBoundary>
    )
  }
}

type CanvasProps = React.ComponentProps<typeof import('./AgentCanvasPane').default>
type BrowserProps = React.ComponentProps<typeof import('./WebviewPane').default>

export const LateAgentCanvasPane: (props: CanvasProps) => React.ReactElement = latePane<CanvasProps>('The Agent Canvas', () => import('./AgentCanvasPane'))
export const LateWebviewPane: (props: BrowserProps) => React.ReactElement = latePane<BrowserProps>('The browser', () => import('./WebviewPane'))
