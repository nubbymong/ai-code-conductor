// @vitest-environment jsdom
/**
 * Cloud agents is retired in 2.1.3 and replaced in a later version. The page that keeps its
 * view id (cloud-agents) is, from 2.1.3-beta.39, the Orchestration preview: a
 * pane of mock data that starts, stops, edits and creates nothing. It shows no
 * agent, not even one held in the store, and no control on it reaches a cloud
 * agent write. For a user who saved agents (nothing lost) its header also
 * holds one quiet entry, Earlier agents with its count, which opens the
 * read-only list (earlier-agents.test.tsx).
 *
 * (This file held the agent card's status dot check, U6.2, until the card went
 * with the page's agent list. Its name stays: the WP1.33 baseline test
 * inventory lists it.)
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: CloudAgentsPage } = await import('../../../src/renderer/components/CloudAgentsPage')
const { useCloudAgentStore } = await import('../../../src/renderer/stores/cloudAgentStore')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  useCloudAgentStore.setState({ agents: [], selectedAgentId: null, error: null })
})

const api = (window as any).electronAPI.cloudAgent as Record<string, { mockImplementation: (f: (...a: unknown[]) => unknown) => void; mock?: { calls: unknown[] }; mockClear?: () => void }>
const WRITES = ['dispatch', 'cancel', 'remove', 'retry', 'clearCompleted'] as const
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
const mount = async () => {
  await act(async () => { root.render(<CloudAgentsPage onClose={() => {}} />) })
  for (let i = 0; i < 100 && !container.querySelector('.nc'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
  await flush()
}

describe('the page under the view id cloud-agents', () => {
  it('shows the preview, and the retirement words are not on it', async () => {
    await mount()
    expect(container.querySelector('.nc h1')!.textContent).toBe('Advanced Orchestration Preview')
    expect(container.textContent).not.toMatch(/being replaced/)
  })

  it('has its own test id on the page, so the page is found by it', async () => {
    await mount()
    const page = container.querySelector('[data-testid="cloud-agents-page"]')
    expect(page).not.toBeNull()
    expect(page!.querySelector('.nc')).not.toBeNull()
  })

  it('shows no agent, even one held in the store', async () => {
    useCloudAgentStore.setState({
      agents: [{ id: 'ca-1', name: 'Nightly tidy', description: 'Tidy the imports', projectPath: 'C:/dev/p', status: 'running', createdAt: 1, output: 'half way' }] as never,
    })
    await mount()
    expect(container.textContent).not.toMatch(/Nightly tidy|Tidy the imports|half way/)
  })

  it('no control on it reaches a cloud agent write: pressing every button of every chapter calls none', async () => {
    for (const f of Object.values(api)) f.mockClear?.()
    await mount()
    const press = async () => {
      for (const b of [...container.querySelectorAll<HTMLButtonElement>('button')]) {
        if (!b.disabled && b.isConnected) await act(async () => { b.click() })
      }
    }
    for (let chapter = 0; chapter < 8; chapter++) {
      await press()
      const next = container.querySelector<HTMLButtonElement>('.nc-next')!
      await act(async () => { next.click() })
    }
    await flush()
    for (const name of WRITES) expect(api[name].mock?.calls ?? [], name).toEqual([])
  })

  it('with saved agents: the header holds one entry, Earlier agents and its count, and no agent is on the page', async () => {
    api.list.mockImplementation(() => Promise.resolve([
      { id: 'ca-1', name: 'Nightly tidy', prompt: 'Tidy the imports', status: 'stopped', at: 2, hasOutput: true },
      { id: 'ca-2', name: 'Docs', prompt: 'Write the docs', status: 'completed', at: 4, hasOutput: false },
    ]))
    try {
      await mount()
      const entries = [...container.querySelectorAll('.nc-bar [data-testid="earlier-agents-open"]')]
      expect(entries.map((el) => el.textContent)).toEqual(['Earlier agents2'])
      expect(container.textContent).not.toMatch(/Nightly tidy|Docs/)
    } finally {
      api.list.mockImplementation(() => Promise.resolve([]))
    }
  })
})
