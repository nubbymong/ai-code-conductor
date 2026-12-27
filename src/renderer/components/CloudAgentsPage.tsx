import React, { Component, lazy, Suspense, type ReactNode } from 'react'
import EarlierAgents from './EarlierAgents'
import PageFrame from './PageFrame'

/**
 * The Orchestration preview (2.1.3-beta.39). Cloud agents is retired in 2.1.3
 * and replaced in a later version; until then this page, which keeps its view id
 * (cloud-agents) and its file so no saved page tab moves, is the owner's
 * clickable preview of an orchestrated project: eight chapters of mock data,
 * drawn in WebGL (SVG when the browser gives none). It starts nothing, sends
 * nothing and reads nothing but the saved agents' list for Earlier agents.
 *
 * The pane is loaded with React.lazy from its named export, so three, the pane
 * and its stylesheet are one chunk that the app fetches when this page is first
 * shown, and the page itself stays small. While it loads the page is an empty
 * box in the stage colour (no text, no spinner). The pane's header carries
 * the page's two actions: Earlier agents (2.1.3-beta.39, nothing lost), with its
 * count and only for a user who saved agents, and Close, which goes back to the
 * sessions as the other pages' Close does.
 *
 * The pane is decoration, so its failure stays on this page: a throw while it
 * draws, or a chunk that will not load (React.lazy keeps a rejected import), is
 * held by a boundary of the page's own, which draws a state in its place with
 * the same two actions, and not by the app's, whose error screen replaces the
 * window.
 */
const OrchestrationPreview = lazy(() =>
  import('./orchestration-preview/OrchestrationPreview').then((m) => ({ default: m.OrchestrationPreview })),
)

/** Holds a failure of the pane, so the app's error screen never replaces the window for a preview. */
class PaneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export default function CloudAgentsPage({ onClose }: { onClose?: () => void }) {
  const unavailable = (
    <PageFrame title="Orchestration preview" actions={<EarlierAgents />} onClose={onClose}>
      <div className="h-full flex items-center justify-center text-[12px]" style={{ color: 'var(--text-muted)' }} data-testid="orchestration-preview-unavailable">Preview unavailable</div>
    </PageFrame>
  )
  return (
    <div className="flex-1 min-h-0 h-full flex flex-col" style={{ background: 'var(--surface-stage)' }} data-testid="cloud-agents-page">
      <PaneBoundary fallback={unavailable}>
        <Suspense fallback={<div className="flex-1 min-h-0" style={{ background: 'var(--surface-stage)' }} data-testid="orchestration-preview-fallback" />}>
          <OrchestrationPreview
            actions={
              <>
                <EarlierAgents />
                {onClose && (
                  <button type="button" onClick={onClose} aria-label="Close" title="Close (back to sessions)" data-testid="orchestration-preview-close">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                )}
              </>
            }
          />
        </Suspense>
      </PaneBoundary>
    </div>
  )
}
