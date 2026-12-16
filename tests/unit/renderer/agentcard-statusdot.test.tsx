// @vitest-environment jsdom
/**
 * Cloud agents is retired in 2.1.3 and replaced in 2.2. The Cloud Agents page
 * keeps its place on the rail and shows one message: no agent on the page, and
 * no control to start, stop, edit or create one. For a user who saved agents
 * (2.1.3-beta.39, nothing lost) it also shows one quiet entry, Earlier agents
 * with its count, which opens the read-only list (earlier-agents.test.tsx).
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

const WORDS = 'Cloud agents is being replaced in 2.2 with new features.'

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

const api = (window as any).electronAPI.cloudAgent as Record<string, { mockImplementation: (f: (...a: unknown[]) => unknown) => void }>
const mount = async () => {
  await act(async () => { root.render(<CloudAgentsPage />) })
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}

describe('the Cloud Agents page', () => {
  it('shows the one message, and nothing else', async () => {
    await mount()
    expect(container.textContent).toBe(WORDS)
  })

  it('has its own test id on the page, holding the line, so a control added anywhere on the page is seen', async () => {
    await mount()
    const page = container.querySelector('[data-testid="cloud-agents-page"]')
    expect(page).not.toBeNull()
    expect(page!.querySelector('[data-testid="cloud-agents-retired"]')!.textContent).toBe(WORDS)
    expect(page!.querySelectorAll('button, input, select, textarea, a').length).toBe(0)
  })

  it('has no control: nothing to press, type in, open or move to', async () => {
    await mount()
    const controls = container.querySelectorAll('button, input, select, textarea, a, [role="button"], [role="menu"], [role="menuitem"], [role="tab"], [tabindex], [contenteditable]')
    expect([...controls].map((el) => el.outerHTML)).toEqual([])
  })

  it('shows no agent, even one held in the store', async () => {
    useCloudAgentStore.setState({
      agents: [{ id: 'ca-1', name: 'Nightly tidy', description: 'Tidy the imports', projectPath: 'C:/dev/p', status: 'running', createdAt: 1, output: 'half way' }] as never,
    })
    await mount()
    expect(container.textContent).toBe(WORDS)
  })

  it('with saved agents: the message, and one entry under it, Earlier agents and its count, and no agent on the page', async () => {
    api.list.mockImplementation(() => Promise.resolve([
      { id: 'ca-1', name: 'Nightly tidy', prompt: 'Tidy the imports', status: 'stopped', at: 2, hasOutput: true },
      { id: 'ca-2', name: 'Docs', prompt: 'Write the docs', status: 'completed', at: 4, hasOutput: false },
    ]))
    try {
      await mount()
      const line = container.querySelector('[data-testid="cloud-agents-retired"]')!
      expect(line.textContent).toBe(WORDS)
      expect(line.querySelectorAll('button, a, input')).toHaveLength(0)
      const controls = [...container.querySelectorAll('button, input, select, textarea, a, [role="button"], [role="menu"], [role="menuitem"], [role="tab"], [tabindex], [contenteditable]')]
      expect(controls.map((el) => el.textContent)).toEqual(['Earlier agents2'])
      expect(container.textContent).toBe(WORDS + 'Earlier agents2')
      expect(container.textContent).not.toMatch(/Nightly tidy|Docs/)
    } finally {
      api.list.mockImplementation(() => Promise.resolve([]))
    }
  })
})
