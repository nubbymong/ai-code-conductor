import React, { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { WindowDragStrip, WINDOW_DRAG_STRIP_CLEARANCE } from './WindowControls'
import { dialogButtonStyle, WINDOW_CLOSE_Z } from './ui/Dialog'
import { laterTopmostOpen, useContainFocus } from '../onboarding/contain-focus'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'
import { GO_TO_SESSION_EVENT } from '../lib/goToSession'

/** What the page prints of an error: a stack begins with its message, so it stands alone when it holds it; both when
 *  it does not. */
function crashText(error: Error | null): string {
  const message = error?.message ?? ''
  const stack = error?.stack
  if (!stack) return message
  return stack.includes(message) ? stack : `${message}\n\n${stack}`
}

/** The page a crash draws. It fills the window, with the window's own buttons and a strip to drag it by: it stands in
 *  place of the title bar, as AppLoadingScreen's does. It is on the close layer, so the layers of a close (App.tsx, in the
 *  boundary after the app's) paint above it, and their own crash page paints above the app. The native panes, which main
 *  paints above all HTML, step aside for it as they do for a dialog.
 *
 *  It has the keyboard, as every surface that covers the window does: the focus is on Try to recover, Tab stays on the
 *  page, and saying it is modal keeps the terminals' focus and key chords and the browser pane's Escape off what may
 *  still run under it. A close question over it (later in the document) keeps its own keys and its focus. */
function CrashPage({ error, onRecover }: { error: Error | null; onRecover: () => void }) {
  useOccludesNativePanes()
  const titleId = useId()
  const pageRef = useRef<HTMLDivElement>(null)
  const recoverRef = useRef<HTMLButtonElement>(null)
  useContainFocus(pageRef, true, { topmost: true })
  // Before the autoFocus of a question that mounts in the same commit, which therefore wins; one already standing is
  // marked topmost by now, and is left the focus.
  useLayoutEffect(() => {
    if (pageRef.current && !laterTopmostOpen(pageRef.current)) recoverRef.current?.focus()
  }, [])
  // Go to tab (a row of a close question over this page) asks for a tab to be seen: the page tries to recover, as
  // its own button does. If the app fails again, it stands here again.
  useEffect(() => {
    window.addEventListener(GO_TO_SESSION_EVENT, onRecover)
    return () => window.removeEventListener(GO_TO_SESSION_EVENT, onRecover)
  }, [onRecover])
  return (
    <div
      ref={pageRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="crash-page"
      className={`fixed inset-0 ${WINDOW_CLOSE_Z} flex flex-col p-8`}
      style={{ paddingTop: WINDOW_DRAG_STRIP_CLEARANCE, background: 'var(--surface-base)', color: 'var(--text-primary)' }}
    >
      <WindowDragStrip />
      <h1 id={titleId} className="text-2xl font-bold text-[var(--status-danger)] mb-4">Something went wrong</h1>
      <p className="text-[var(--text-secondary)] mb-4">The app encountered an error. Your sessions are still running in the background.</p>
      <pre className="bg-[var(--surface-raised)] p-4 rounded text-sm text-[var(--status-danger)] overflow-auto flex-1 mb-4">
        {crashText(error)}
      </pre>
      <button
        ref={recoverRef}
        onClick={onRecover}
        className="px-4 py-2 rounded w-fit hover:opacity-80 focus-ring"
        style={dialogButtonStyle('primary')}
      >
        Try to recover
      </button>
    </div>
  )
}

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[ErrorBoundary] Renderer crash:', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return <CrashPage error={this.state.error} onRecover={() => this.setState({ hasError: false, error: null })} />
    }
    return this.props.children
  }
}
