// @vitest-environment jsdom
/**
 * P5.9 regression, as the Memory page v2 has it (2.1.3-beta.34, lane MB):
 * the page reads Claude Code's memory only (its rules files and its project
 * memory folders), and says nothing about Codex. Until 2.1.3-beta.33 the
 * page carried a note, while Codex was in use, on where Codex keeps its
 * memories (WP2 P2 and P4.4, docs/wp2/parity-checklist.md rows 54 and 55);
 * the v2 tree has no such note and no Codex section, with Codex in use or
 * not. The earlier claim that Codex keeps user rules in ~/.codex/rules/ must
 * not come back, and neither may "not shown here yet".
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: MemoryPage } = await import('../../../src/renderer/components/MemoryPage')
const { forgetMemoryReadings } = await import('../../../src/renderer/components/memory/useMemoryMap')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const READ = {
  sep: '/', globalPath: '/home/dev/.claude/CLAUDE.md', global: { lines: 2, bytes: 40 }, truncated: false, at: 1,
  projects: [{ key: '-home-dev-app', path: '/home/dev/app', name: 'app', gone: false, memoryDir: '/home/dev/.claude/projects/-home-dev-app/memory', notes: 1, inIndex: 1, noteBytes: 3, index: { lines: 1, bytes: 9 }, noteList: [{ name: 'a.md', bytes: 3, inIndex: true }] }],
}

describe('MemoryPage v2 -- no Codex coverage note (P5.9)', () => {
  let container: HTMLDivElement
  let root: Root
  const base = useSettingsStore.getState().settings

  beforeEach(() => {
    forgetMemoryReadings()
    ;(window as any).electronAPI = { memory: { map: async () => ({ ok: true, read: READ }) }, machines: { remote: {} } }
    useHostAccountsStore.setState({ machines: [], byDid: {}, load: async () => {} })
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

  for (const codexEnabled of [true, false]) {
    it(`with Codex ${codexEnabled ? 'in use' : 'not in use'}: Claude Code's memory, and no word of Codex`, async () => {
      useSettingsStore.setState({ settings: { ...base, codexEnabled } })
      await render()
      expect(container.querySelector('[data-testid="memory-project-here--home-dev-app"]')).not.toBeNull()
      expect(container.textContent).not.toMatch(/codex/i)
      expect(container.textContent).not.toContain('~/.codex/rules/')
      expect(container.textContent).not.toContain('not shown here yet')
      expect(container.querySelector('section[aria-label="Codex memories"]')).toBeNull()
    })
  }
})
