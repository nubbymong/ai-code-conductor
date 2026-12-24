import React from 'react'
import { WindowDragStrip, WINDOW_DRAG_STRIP_CLEARANCE } from './WindowControls'
import { WINDOW_CLOSE_Z } from './ui/Dialog'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'

/** The page a crash draws. It fills the window, with the window's own buttons and a strip to drag it by: it stands in
 *  place of the title bar, as AppLoadingScreen's does. It is on the close layer, so the layers of a close (App.tsx, in the
 *  boundary after the app's) paint above it, and their own crash page paints above the app. The native panes, which main
 *  paints above all HTML, step aside for it as they do for a dialog. */
function CrashPage({ error, onRecover }: { error: Error | null; onRecover: () => void }) {
  useOccludesNativePanes()
  return (
    <div className={`fixed inset-0 ${WINDOW_CLOSE_Z} flex flex-col bg-base text-text p-8`} style={{ paddingTop: WINDOW_DRAG_STRIP_CLEARANCE }}>
      <WindowDragStrip />
      <h1 className="text-2xl font-bold text-red mb-4">Something went wrong</h1>
      <p className="text-subtext1 mb-4">The app encountered an error. Your sessions are still running in the background.</p>
      <pre className="bg-surface0 p-4 rounded text-sm text-red overflow-auto flex-1 mb-4">
        {error?.message}
        {'\n\n'}
        {error?.stack}
      </pre>
      <button
        onClick={onRecover}
        className="px-4 py-2 bg-blue text-crust rounded hover:bg-blue/80 w-fit"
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
