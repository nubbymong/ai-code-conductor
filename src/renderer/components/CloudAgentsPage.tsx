import React from 'react'
import { CLOUD_AGENTS_RETIRED } from '../../shared/cloud-agents-retired'

/**
 * Cloud agents is retired in 2.1.3 and replaced in 2.2 with new features. The
 * page keeps its place on the rail and says so, in one line, and nothing else:
 * it lists no agent and has no control to start, stop, edit or create one, and
 * it asks main for nothing. The saved agents stay on disk as they are, for 2.2.
 */
export default function CloudAgentsPage() {
  return (
    <div
      data-testid="cloud-agents-retired"
      className="flex-1 min-h-0 h-full flex items-center justify-center p-8"
      style={{ background: 'var(--surface-stage)' }}
    >
      <p className="text-sm text-center" style={{ color: 'var(--text-secondary)' }}>{CLOUD_AGENTS_RETIRED}</p>
    </div>
  )
}
