// @vitest-environment jsdom
/**
 * The Orchestration preview page when its pane fails (2.1.3-beta.39). The pane
 * is decoration: mock data, nothing the user needs. A throw while it draws, or a
 * chunk that will not load (React.lazy keeps a rejected import), must not reach
 * the app's own error screen and replace the whole window. The page holds the
 * failure in a small boundary of its own and draws a state in place of the
 * pane: the page's title, Earlier agents (nothing lost) and Close, and two words.
 */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const PANE = '../../../src/renderer/components/orchestration-preview/OrchestrationPreview'
const api = (window as any).electronAPI.cloudAgent as Record<string, { mockImplementation: (f: (...a: unknown[]) => unknown) => void }>
const SAVED = [{ id: 'ca-1', name: 'Nightly tidy', prompt: 'Tidy the imports', status: 'stopped', at: 2, hasOutput: false }]

let container: HTMLDivElement
let root: Root
let closed: ReturnType<typeof vi.fn>
const q = (selector: string) => container.querySelector<HTMLElement>(selector)
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)) }) }

/** The page, drawn over a pane that fails in the way `how` says. */
async function drawWith(how: 'throws while it draws' | 'will not load', ...extra: Array<Partial<{ onClose: () => void }>>) {
  vi.resetModules()
  if (how === 'throws while it draws') {
    vi.doMock(PANE, () => ({ OrchestrationPreview: () => { throw new Error('the pane failed') } }))
  } else {
    vi.doMock(PANE, () => { throw new Error('the chunk would not load') })
  }
  const { default: CloudAgentsPage } = await import('../../../src/renderer/components/CloudAgentsPage')
  await act(async () => { root.render(<CloudAgentsPage {...{ onClose: closed, ...Object.assign({}, ...extra) }} />) })
  await flush()
}

beforeEach(() => {
  closed = vi.fn()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  // React reports an error a boundary caught; the case is about what the page does with it.
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.list.mockImplementation(() => Promise.resolve(SAVED))
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.restoreAllMocks()
  vi.doUnmock(PANE)
  vi.resetModules()
  api.list.mockImplementation(() => Promise.resolve([]))
})

describe.each(['throws while it draws', 'will not load'] as const)('a pane that %s', (how) => {
  it('leaves the page standing: a state in the stage, and no error screen of the app\'s', async () => {
    await drawWith(how)
    expect(q('[data-testid="cloud-agents-page"]')).not.toBeNull()
    expect(q('[data-testid="orchestration-preview-unavailable"]')!.textContent).toBe('Preview unavailable')
    expect(q('.nc')).toBeNull()
    expect(container.textContent).not.toMatch(/something went wrong/i)
  })

  it('keeps Close working, and says so by its own name and hover', async () => {
    await drawWith(how)
    const close = q('[aria-label="Close"]')!
    expect(close.getAttribute('title')).toBe('Close (back to sessions)')
    await act(async () => { close.click() })
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('keeps Earlier agents reachable for a user who saved agents: nothing lost with the pane', async () => {
    await drawWith(how)
    const open = q('[data-testid="earlier-agents-open"]')
    expect(open).not.toBeNull()
    expect(q('[data-testid="earlier-agents-count"]')!.textContent).toBe('1')
    await act(async () => { open!.click() })
    await flush()
    expect(document.body.querySelector('[data-testid="earlier-agents-dialog"]')).not.toBeNull()
  })

  it('has no Close when nothing is handed to close it, as every page', async () => {
    await drawWith(how, { onClose: undefined })
    expect(q('[aria-label="Close"]')).toBeNull()
    expect(q('[data-testid="orchestration-preview-unavailable"]')).not.toBeNull()
  })
})
