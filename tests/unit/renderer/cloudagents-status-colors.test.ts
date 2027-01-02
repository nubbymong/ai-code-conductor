// @vitest-environment jsdom
/**
 * Cloud agents is retired in 2.1.3 and replaced in a later version: no agent's status is
 * shown anywhere. The page draws the same whatever the saved agents' states,
 * and the saved list is not even loaded: it stays on disk, as it was, for that version
 * to take over, so nothing counts an agent a quit left running as running.
 *
 * (This file held the status colour checks, U6.1, until the agent list went
 * with the page. Its name stays: the WP1.33 baseline test inventory lists it.)
 */
import { describe, it, expect, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const { default: CloudAgentsPage } = await import('../../../src/renderer/components/CloudAgentsPage')
const { useCloudAgentStore } = await import('../../../src/renderer/stores/cloudAgentStore')

const STATUSES = ['pending', 'running', 'completed', 'failed', 'cancelled'] as const
const agents = STATUSES.map((status, i) => ({ id: `ca-${i}`, name: `Agent ${status}`, description: 'D', projectPath: 'C:/dev/p', status, createdAt: i, output: '' }))
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

/** What the page shows once its pane has loaded (a lazy chunk), as text: its markup carries ids that differ per draw. */
const page = async () => {
  const box = document.createElement('div')
  document.body.appendChild(box)
  const root = createRoot(box)
  await act(async () => { root.render(createElement(CloudAgentsPage)) })
  for (let i = 0; i < 100 && !box.querySelector('.nc'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  const shown = { text: box.textContent ?? '' }
  act(() => { root.unmount() })
  box.remove()
  return shown
}

afterEach(() => { useCloudAgentStore.setState({ agents: [], selectedAgentId: null, error: null }) })

describe('no agent status is shown', () => {
  it('the page is the same with saved agents of every state as with none, and shows none of them', async () => {
    const empty = await page()
    expect(empty.text).toContain('Advanced Orchestration Preview')
    useCloudAgentStore.setState({ agents: agents as never })
    const held = await page()
    expect(held.text).toBe(empty.text)
    expect(held.text).not.toMatch(/Agent (pending|running|completed|failed|cancelled)/)
  })

  // A source read, as the Agent Library's retirement (#443) left its keys:
  // the boot hydration names no cloudAgents section, so the app's store
  // starts empty and the rail counts no agent running.
  it('the saved list is not loaded into the app at start', () => {
    const hydration = readFileSync(resolve(__dirname, '../../../src/renderer/utils/configHydration.ts'), 'utf8')
    expect(hydration).toMatch(/export function hydrateStores\(/)
    expect(hydration.split('\n').filter((line) => /configData\.cloudAgents|useCloudAgentStore/.test(line))).toEqual([])
  })

  // Main sends no agent's status or output any more, so the app no longer
  // listens for one at start, and the sidebar no longer counts agents running
  // for the rail: both read a store nothing fills.
  it('nothing at start listens for an agent, and the sidebar counts none', () => {
    const read = (p: string) => readFileSync(resolve(__dirname, '../../../src/renderer', p), 'utf8')
    const app = read('App.tsx')
    expect(read('components/PageHost.tsx')).toMatch(/<CloudAgentsPage onClose=\{closeThis\} \/>/)
    expect(app.split('\n').filter((line) => /setupCloudAgentListener|cloudAgentStore/.test(line))).toEqual([])
    const sidebar = read('components/Sidebar.tsx')
    expect(sidebar).toMatch(/<SidebarNav/)
    expect(sidebar.split('\n').filter((line) => /cloudAgentStore|useCloudAgentStore|cloudAgentRunning/.test(line))).toEqual([])
  })
})
