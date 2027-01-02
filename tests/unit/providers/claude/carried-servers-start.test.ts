// A local Claude Code start on an account asks for what goes along with an account
// change (carried-servers.ts) before its program starts, with the tab, the
// harness, the account and the folder the program runs in. The start itself is
// cut at that question: nothing is spawned or written.
import { describe, it, expect, vi } from 'vitest'

const h = vi.hoisted(() => ({ asked: [] as unknown[][], stop: new Error('cut at the carry') }))
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] }, app: { getPath: () => process.env.TEMP ?? '/tmp' } }))
vi.mock('../../../../src/main/config-manager', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../src/main/config-manager')>()), readConfig: () => null }))
vi.mock('../../../../src/main/providers/claude/carried-servers', () => ({
  carryServersAtStart: (...args: unknown[]) => { h.asked.push(args); throw h.stop },
}))

import { startClaudeLocalLaunch } from '../../../../src/main/providers/claude/local-launch'

describe('a local start on an account', () => {
  it('asks for what goes along before its program starts', () => {
    const spawnAgentPty = vi.fn()
    const folder = process.cwd()
    const request = {
      win: {}, sessionId: 'tab-start-1', id: 'claude', provider: { id: 'claude' }, resolvedCwd: folder, cols: 80, rows: 24,
      options: { cwd: folder },
      prepared: {
        spawnCmd: 'shell', spawnArgs: [], finalSpawnEnv: {}, resolvedProfileId: 'profile-carry0002-bbbbbb', designatedWorktree: null,
        askCeiling: undefined, recordUnverifiedDirectory: () => {}, started: () => {}, resolveProgram: () => ({ cmd: 'claude-program' }),
        getResumePickerPath: () => null, assertGatedDirectory: () => {}, askGitEnvironment: (e: unknown) => e,
      },
    }
    const core = { spawnAgentPty, resumeTargetTaken: () => undefined, askLaunchFolderHolds: () => true, noteAgentRunFolder: () => {} }
    expect(() => startClaudeLocalLaunch(request as never, core as never)).toThrow(h.stop)
    expect(h.asked.map((a) => a.slice(0, 4))).toEqual([['tab-start-1', 'claude', 'profile-carry0002-bbbbbb', folder]])
    expect(spawnAgentPty).not.toHaveBeenCalled()
  })
})
