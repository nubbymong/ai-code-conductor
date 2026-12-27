// @vitest-environment jsdom
/**
 * Cloud agents is retired in 2.1.3 and replaced in a later version. Opening the page that
 * keeps its view id (the Orchestration preview from 2.1.3-beta.39) asks main for
 * the saved agents once (Earlier agents, nothing lost) and for nothing else: no
 * output, no start, no stop, and no listener for an agent's progress. An output
 * is asked for only when a row of the Earlier agents dialog is opened.
 *
 * (This file held the agent summary's usage cell check, U6.3, until the
 * summary went with the page. Its name stays: the WP1.33 baseline test
 * inventory lists it.)
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: CloudAgentsPage } = await import('../../../src/renderer/components/CloudAgentsPage')

const api = (window as any).electronAPI.cloudAgent as Record<string, { mock?: { calls: unknown[] }; mockClear?: () => void }>
let container: HTMLDivElement
let root: Root

beforeEach(() => {
  for (const f of Object.values(api)) f.mockClear?.()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('opening the page that was Cloud Agents', () => {
  it('asks for the saved list once and calls no other cloud agent request, and sets up no listener', async () => {
    await act(async () => { root.render(<CloudAgentsPage />) })
    // The pane is a lazy chunk: wait for it, and for what it asks.
    for (let i = 0; i < 100 && !container.querySelector('.nc'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
    for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
    expect(container.querySelector('.nc')).not.toBeNull()
    const called = Object.entries(api).filter(([, f]) => (f.mock?.calls.length ?? 0) > 0).map(([name]) => name)
    expect(Object.keys(api).length).toBeGreaterThan(0)
    expect(called).toEqual(['list'])
    expect(api.list.mock?.calls).toEqual([[]])
  })
})
