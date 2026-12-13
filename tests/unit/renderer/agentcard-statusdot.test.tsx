// @vitest-environment jsdom
/**
 * Cloud agents is retired in 2.1.3 and replaced in 2.2. The Cloud Agents page
 * keeps its place on the rail and shows one message, and nothing else: no
 * agent, and no control to start, stop, edit or create one.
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

const mount = () => act(() => { root.render(<CloudAgentsPage />) })

describe('the Cloud Agents page', () => {
  it('shows the one message, and nothing else', () => {
    mount()
    expect(container.textContent).toBe(WORDS)
  })

  it('has no control: nothing to press, type in, open or move to', () => {
    mount()
    const controls = container.querySelectorAll('button, input, select, textarea, a, [role="button"], [role="menu"], [role="menuitem"], [role="tab"], [tabindex], [contenteditable]')
    expect([...controls].map((el) => el.outerHTML)).toEqual([])
  })

  it('shows no agent, even one held in the store', () => {
    useCloudAgentStore.setState({
      agents: [{ id: 'ca-1', name: 'Nightly tidy', description: 'Tidy the imports', projectPath: 'C:/dev/p', status: 'running', createdAt: 1, output: 'half way' }] as never,
    })
    mount()
    expect(container.textContent).toBe(WORDS)
  })
})
