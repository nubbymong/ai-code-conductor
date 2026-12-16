// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import LogEmptyState, { type LogEmptyReason } from '../../../../src/renderer/components/logs/LogEmptyState'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const render = async (el: React.ReactElement) => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(el) })
  return { container, cleanup: () => { act(() => { root.unmount() }); container.remove() } }
}

const cases: { reason: LogEmptyReason; match: RegExp }[] = [
  { reason: 'shell-only', match: /shell/i },
  { reason: 'ssh', match: /not read/i },
  { reason: 'logging-off', match: /indexing is off/i },
  { reason: 'no-transcript', match: /no conversation detected/i },
  { reason: 'select', match: /select a slot/i },
]

describe('LogEmptyState', () => {
  for (const { reason, match } of cases) {
    it(`renders honest copy for "${reason}"`, async () => {
      const { container, cleanup } = await render(<LogEmptyState reason={reason} />)
      const el = container.querySelector('[data-testid="log-empty-state"]') as HTMLElement
      expect(el).toBeTruthy()
      expect(el.getAttribute('data-reason')).toBe(reason)
      expect(container.textContent || '').toMatch(match)
      cleanup()
    })
  }

  it('shows the watched cwd for no-transcript', async () => {
    const { container, cleanup } = await render(<LogEmptyState reason="no-transcript" watchedCwd="C:/proj/app" />)
    expect(container.textContent).toMatch(/C:\/proj\/app/)
    cleanup()
  })

  // LG1 (2.1.3-beta.39): a session on another machine is a state, not a sentence:
  // the machine's own name over Not read, the words the Memory page already uses for
  // a machine it cannot read. The old explanation (SSH, the remote host, "can't
  // index") is gone, and no session is told its transcript is anywhere.
  const OLD_WORDS = /SSH sessions|remote host|can't index|no local transcript/i

  it('ssh names its machine over Not read, and keeps no sentence', async () => {
    const { container, cleanup } = await render(<LogEmptyState reason="ssh" machine="build-box" />)
    const el = container.querySelector('[data-testid="log-empty-state"]') as HTMLElement
    expect(el.getAttribute('data-reason')).toBe('ssh')
    expect(el.querySelector('h3')!.textContent).toBe('build-box')
    expect(el.querySelector('p')!.textContent).toBe('Not read')
    expect(container.textContent).not.toMatch(OLD_WORDS)
    cleanup()
  })

  it('ssh with no machine named still says Not read, and not the old sentence', async () => {
    const { container, cleanup } = await render(<LogEmptyState reason="ssh" />)
    expect(container.textContent).toMatch(/Not read/)
    expect(container.textContent).not.toMatch(OLD_WORDS)
    cleanup()
  })

  it('the machine is only for ssh: the other states do not name it', async () => {
    const { container, cleanup } = await render(<LogEmptyState reason="shell-only" machine="build-box" />)
    expect(container.textContent).not.toMatch(/build-box/)
    cleanup()
  })

  it('P3.12: no-transcript names the assistant whose transcript is watched for (Claude by default)', async () => {
    const a = await render(<LogEmptyState reason="no-transcript" watchedCwd="C:/proj/app" agentName="Codex" />)
    expect(a.container.textContent).toMatch(/Codex's transcript/)
    expect(a.container.textContent).not.toMatch(/Claude/)
    a.cleanup()
    const b = await render(<LogEmptyState reason="no-transcript" />)
    expect(b.container.textContent).toMatch(/Claude's transcript/)
    b.cleanup()
  })
})
