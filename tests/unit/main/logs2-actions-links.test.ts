// HOST QUARANTINE: plants a real file symlink (off Windows) and a real directory link in a temp folder, for an export and for Open project folder. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * LOGS40: the cases of the Logs page's actions that need a REAL link. An export to a file that is a link goes to the
 * file it leads to, and the link stays one; on macOS a folder reached by a link is judged by its real name. Everything
 * else about both is in logs2-actions.test.ts, which plants nothing and runs anywhere.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { lstatSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { IPC } from '../../../src/shared/ipc-channels'

const ui = vi.hoisted(() => ({
  dialog: { showSaveDialog: vi.fn(), showOpenDialog: vi.fn() },
  shell: { openPath: vi.fn(async () => ''), showItemInFolder: vi.fn() },
  clipboard: { writeText: vi.fn() },
}))
vi.mock('electron', () => ui)
// The app's own data folder, where an export on macOS is made first: one of this test's own.
const own = vi.hoisted(() => ({ dir: '' }))
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => own.dir }))

import { registerLogs2Actions } from '../../../src/main/ipc/logs2-actions'

const TS = new Date(2026, 11, 14, 9, 0, 0).getTime()
const handlers = new Map<string, (...a: any[]) => any>()
let dir: string
let cwd: string
const query = async (kind: string): Promise<unknown[]> => {
  if (kind === 'conversation-place') {
    return [{ conversationId: 1, title: 'Add a login form', provider: 'claude', projectCwd: cwd, machineId: null, live: false, firstTs: TS, lastTs: TS, summary: null, firstPrompt: null, configId: null, files: [] }]
  }
  if (kind === 'read-messages') return [{ runId: 1, idx: 0, ts: TS, role: 'user', kind: 'message', content: 'prompt', toolName: null, toolMeta: null, provider: 'claude' }]
  return []
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'logs2-actions-links-'))
  cwd = dir
  own.dir = mkdtempSync(join(tmpdir(), 'logs2-actions-links-data-'))
  handlers.clear()
  ui.shell.openPath.mockClear()
  ui.shell.showItemInFolder.mockClear()
  registerLogs2Actions((ch, fn) => { handlers.set(ch, fn as (...a: any[]) => any) }, query as any, () => null as any, () => true)
})
afterEach(() => { for (const d of [dir, own.dir]) rmSync(d, { recursive: true, force: true }) })

describe('the Logs page\'s actions on a real link', () => {
  it.skipIf(process.platform === 'win32')('an export to a file that is a link replaces the file it leads to, and the link stays a link', async () => {
    const there = join(dir, 'there')
    mkdirSync(there)
    writeFileSync(join(there, 'real.md'), 'OLD TEXT')
    symlinkSync(join(there, 'real.md'), join(dir, 'link.md'))
    ui.dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: join(dir, 'link.md') })
    expect(await handlers.get(IPC.LOGS2_EXPORT)!({}, { conversationId: 1, format: 'markdown' })).toEqual({ written: 1 })
    expect(readFileSync(join(there, 'real.md'), 'utf8').startsWith('# Add a login form')).toBe(true)
    expect(lstatSync(join(dir, 'link.md')).isSymbolicLink()).toBe(true)
    expect(readdirSync(there)).toEqual(['real.md'])
    expect(readdirSync(dir).sort()).toEqual(['link.md', 'there'])
  })

  it.runIf(process.platform === 'darwin')('on macOS a folder reached by a link under another name is shown in Finder, not opened', async () => {
    mkdirSync(join(dir, 'Thing.app'))
    symlinkSync(join(dir, 'Thing.app'), join(dir, 'innocent'))
    cwd = join(dir, 'innocent')
    expect(await handlers.get(IPC.LOGS2_OPEN_PROJECT_FOLDER)!({}, { conversationId: 1 })).toEqual({ opened: true })
    expect(ui.shell.openPath).not.toHaveBeenCalled()
    expect(ui.shell.showItemInFolder).toHaveBeenCalledTimes(1)
  })
})
