/**
 * memory-recent-sessions-ipc.test.ts
 *
 * memory:recentSessions (Task 4, Memory Page Rebuild) fed the old Memory
 * dashboard's sessions rail, and memory:writeFrontmatter its reading drawer.
 * 2.1.3-beta.34 (lane MB, review round 1): the Memory page v2 replaced that
 * dashboard and calls neither, so neither is registered or exposed any more
 * (one channel that wrote files less). The log supervisor's own
 * recent-sessions query stays the logs worker's.
 *
 * Mirrors the sentinel-handlers.test.ts idiom: vi.mock('electron') captures
 * ipcMain.handle registrations; vi.mock the logging-service (logging off).
 *
 * Also covers logs2:conversationForSession registration as a channel-registration check (the Memory deep link).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Capture ipcMain.handle calls for inspection
const handleCalls: Array<[string, Function]> = []
const ipcMainHandleMock = vi.fn((channel: string, fn: Function) => {
  handleCalls.push([channel, fn])
})

vi.mock('electron', () => ({
  ipcMain: { handle: ipcMainHandleMock },
  shell: { openPath: vi.fn(), showItemInFolder: vi.fn() },
}))

// Logging off: no supervisor (registerLogs2Handlers subscribes to one).
vi.mock('../../src/main/logging/logging-service', () => ({
  getLogSupervisor: vi.fn(() => null),
}))

// Helper: fresh import of memory-handlers + logs2-handlers after resetModules
async function importHandlers() {
  const memMod = await import('../../src/main/ipc/memory-handlers')
  const logs2Mod = await import('../../src/main/ipc/logs2-handlers')
  return { registerMemoryHandlers: memMod.registerMemoryHandlers, registerLogs2Handlers: logs2Mod.registerLogs2Handlers }
}

const GONE = ['memory:recentSessions', 'memory:writeFrontmatter']

describe('memory:recentSessions and memory:writeFrontmatter are gone', () => {
  beforeEach(() => {
    handleCalls.length = 0
    vi.resetModules()
  })

  it('neither is registered; the memory channels the page uses are, and logs2:conversationForSession still is', async () => {
    const { registerMemoryHandlers, registerLogs2Handlers } = await importHandlers()
    registerMemoryHandlers()
    // registerLogs2Handlers needs a getWindow fn
    registerLogs2Handlers(() => null, () => false)
    const registered = handleCalls.map(([c]) => c)
    for (const ch of GONE) expect(registered, ch).not.toContain(ch)
    for (const ch of ['memory:map', 'memory:open', 'memory:reveal', 'memory:delete']) expect(registered, ch).toContain(ch)
    expect(registered).toContain('logs2:conversationForSession')
  })

  it('no channel constant, preload entry, renderer type or store action names either', () => {
    // A Windows checkout has CRLF line ends, and `.` stops at a \r, so a line
    // comment is stripped only once the line ends are LF.
    const read = (f: string) => readFileSync(resolve(__dirname, '../..', f), 'utf8').replace(/\r\n/g, '\n')
    for (const f of ['src/shared/ipc-channels.ts', 'src/preload/index.ts', 'src/renderer/types/electron.d.ts', 'src/main/ipc/memory-handlers.ts', 'src/renderer/stores/memoryStore.ts']) {
      const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n')
      for (const name of [...GONE, 'MEMORY_RECENT_SESSIONS', 'MEMORY_WRITE_FRONTMATTER', 'recentSessions', 'writeFrontmatter']) expect(code, `${f}: ${name}`).not.toContain(name)
    }
  })
})
