import React from 'react'
import { CLOUD_AGENTS_RETIRED } from '../../shared/cloud-agents-retired'
import EarlierAgents from './EarlierAgents'

/**
 * Cloud agents is retired in 2.1.3 and replaced in 2.2 with new features. The
 * page keeps its place on the rail and says so, in one line: it has no control
 * to start, stop, edit or create an agent. The saved agents stay on disk as
 * they are, for 2.2.
 *
 * Under the line, and only for a user who saved agents, one quiet entry:
 * Earlier agents (2.1.3-beta.39, nothing lost). It lists them, read-only, and
 * lets their prompt and output be copied. The page asks main for that list and
 * nothing else.
 */
export default function CloudAgentsPage() {
  return (
    <div
      className="flex-1 min-h-0 h-full flex flex-col items-center justify-center gap-3 p-8"
      style={{ background: 'var(--surface-stage)' }}
      data-testid="cloud-agents-page"
    >
      <p className="text-sm text-center" style={{ color: 'var(--text-secondary)' }} data-testid="cloud-agents-retired">{CLOUD_AGENTS_RETIRED}</p>
      <EarlierAgents />
    </div>
  )
}
