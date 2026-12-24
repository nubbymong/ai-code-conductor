import React, { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react'

/**
 * The panes that open on a press, loaded when first opened (2.1.3-beta.43): the Agent Canvas, with the drawing library, and the browser.
 * The window's start file holds neither (tests/unit/architecture/start-loads-no-late-part.test.ts). While a pane loads it is a quiet box in
 * the stage colour. A pane whose file will not load says so in its own place, with nothing to press: the window keeps a failed import of its
 * file for its life, so only a restart loads it (tests/e2e/start-measure.spec.ts). Anything a pane throws while it draws goes on to the app's
 * error screen, as before.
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
  // One for every tab, so a pane loaded once shows at once from then on.
  const Pane = lazy(() => load().catch((error: unknown) => {
    console.error(`[late-pane] ${what} did not load:`, error)
    throw new PaneLoadError(String(error))
  }))
  const failed = (
    <div className="flex-1 flex items-center justify-center min-h-0 text-sm text-overlay1" style={{ background: 'var(--surface-stage)' }} data-testid="pane-load-failed">
      This part of the app could not be loaded. Restart the app to try again.
    </div>
  )
  return function LatePane(props: P) {
    return (
      <LoadBoundary failed={failed}>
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
