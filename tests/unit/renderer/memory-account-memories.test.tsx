// @vitest-environment jsdom
// WP2 PR 4, P4.4 (row 55), as the Memory page v2 has it (2.1.3-beta.34, lane
// MB): the v2 tree is Claude Code's memory only, so each Codex account's own
// memories are not on the page (the approved mockup v2 has no such section;
// they return with a later beta's design). With Codex in use the page still
// lists no account memories and asks main for none: it reads through
// memory:map alone, never memory:scan, which carries the accounts' listing.
// A Codex account's memory file stays without Delete until its VM check
// (ACCOUNT_MEMORY_DELETE_SHOWN), and the page's own Delete is offered only
// on a Claude Code note of This computer.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: MemoryPage } = await import('../../../src/renderer/components/MemoryPage')
const { forgetMemoryReadings } = await import('../../../src/renderer/components/memory/useMemoryMap')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { ACCOUNT_MEMORY_DELETE_SHOWN } = await import('../../../src/shared/account-memories')

const READ = {
  sep: '\\', globalPath: 'C:\\Users\\dev\\.claude\\CLAUDE.md', global: null, truncated: false, at: 1,
  projects: [{ key: 'C--work-proj', path: 'C:\\work\\proj', name: 'proj', gone: false, memoryDir: 'C:\\Users\\dev\\.claude\\projects\\C--work-proj\\memory', notes: 1, inIndex: 0, noteBytes: 3, noteList: [{ name: 'note.md', bytes: 3, inIndex: false }] }],
}

describe('MemoryPage v2: no Codex account memories', () => {
  let container: HTMLDivElement
  let root: Root
  let scan: ReturnType<typeof vi.fn>
  const base = useSettingsStore.getState().settings

  beforeEach(() => {
    forgetMemoryReadings()
    scan = vi.fn(async () => ({ projects: [], memories: [], accountMemories: [], totalSize: 0, scannedAt: 1 }))
    ;(window as any).electronAPI = { memory: { map: async () => ({ ok: true, read: READ }), scan, delete: vi.fn(async () => {}) }, machines: { remote: {} } }
    useHostAccountsStore.setState({ machines: [], byDid: {}, load: async () => {} })
    useSettingsStore.setState({ settings: { ...base, codexEnabled: true } })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    delete (window as any).electronAPI
    useSettingsStore.setState({ settings: base })
  })
  const render = async () => {
    await act(async () => { root.render(React.createElement(MemoryPage)) })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  }

  it('with Codex in use: no account memories section, and memory:scan is never asked', async () => {
    await render()
    expect(container.querySelector('section[aria-label="Codex memories"]')).toBeNull()
    expect(container.querySelector('[data-account-memories]')).toBeNull()
    expect(scan).not.toHaveBeenCalled()
  })

  it('Delete is offered on a Claude Code note of This computer; a Codex account file keeps none', async () => {
    expect(ACCOUNT_MEMORY_DELETE_SHOWN).toBe(false)
    await render()
    expect(container.querySelector('[data-testid="memory-project-here-C--work-proj-note-0-delete"]')).not.toBeNull()
  })
})
