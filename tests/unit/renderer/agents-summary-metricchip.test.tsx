// @vitest-environment jsdom
/**
 * Cloud agents is retired in 2.1.3 and replaced in 2.2. Opening the Cloud
 * Agents page asks main for nothing: no list, no output, no start, and no
 * listener for an agent's progress. It has nothing to show but its message.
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

describe('opening the Cloud Agents page', () => {
  it('calls none of the cloud agent requests and sets up no listener', () => {
    act(() => { root.render(<CloudAgentsPage />) })
    const called = Object.entries(api).filter(([, f]) => (f.mock?.calls.length ?? 0) > 0).map(([name]) => name)
    expect(Object.keys(api).length).toBeGreaterThan(0)
    expect(called).toEqual([])
  })
})
