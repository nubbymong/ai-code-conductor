// beta.32 lane L3, review round 1: the resume list on a direct
// start runs on a node.exe in a folder holding [ or ]. The PowerShell line
// refuses such a path (spawn-claude-command.ts PICKER_NODE_UNSTARTABLE_RE): its
// `&` reads [ and ] as a wildcard pattern. A direct start names the program
// to the PTY by its path, no PowerShell reads it, so there is nothing to
// refuse and the resume list stays. This file runs the REAL pickerNodeFor and
// builder (claude-direct-launch.test.ts mocks the lookup); only the walk of
// PATH for node.exe is mocked, and no process starts.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  return { ...actual, findOnWindowsPath: vi.fn(() => ((globalThis as any).__nodeExe as string | undefined) ?? null) }
})
const logged: string[] = []
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { logged.push(String(m)) }, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

const mod = await import('../../../src/main/providers/claude/launch-line')
const { buildClaudeDirectLaunch } = await import('../../../src/main/providers/claude/direct-launch')

const PICKER = 'C:\\ccc\\scripts\\resume-picker.js'
const CLAUDE = 'C:\\Users\\u\\.local\\bin\\claude.exe'
const EXTRA = '--model opus'
const BRACKETED = ['C:\\nvm\\v[1]\\node.exe', 'C:\\tools\\node]\\node.exe', 'C:\\a[b\\node.exe']
const ASK = { useResumePicker: true, pickerScript: PICKER, platform: 'win32' } as const

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
function nodeAt(p: string | null): void {
  if (p) (globalThis as any).__nodeExe = p
  else delete (globalThis as any).__nodeExe
  ;(mod as any)._resetPickerNodeFoundForTest()
}

beforeEach(() => {
  logged.length = 0
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  vi.stubEnv('PATH', 'C:\\Windows\\System32;C:\\Program Files\\nodejs')
  nodeAt(null)
})
afterEach(() => {
  Object.defineProperty(process, 'platform', realPlatform)
  vi.unstubAllEnvs()
  nodeAt(null)
})

describe('a node.exe in a folder holding [ or ] (#556)', () => {
  it.each(BRACKETED)('%s: pickerNodeFor gives it to a direct start, and not to the PowerShell line', (p) => {
    nodeAt(p)
    expect(mod.pickerNodeFor({ ...ASK, direct: true })).toEqual({ node: p, skipped: null })
    nodeAt(p)
    expect(mod.pickerNodeFor({ ...ASK })).toEqual({ node: null, skipped: mod.CLAUDE_RESUME_LIST_SKIPPED_NODE_PATH })
    nodeAt(p)
    expect(mod.pickerNodeFor({ ...ASK, direct: false })).toEqual({ node: null, skipped: mod.CLAUDE_RESUME_LIST_SKIPPED_NODE_PATH })
  })

  it.each(BRACKETED)('%s: the direct start runs the resume list on it, with no word in the log, and the PowerShell line for the same start still leaves it out', (p) => {
    nodeAt(p)
    const d = buildClaudeDirectLaunch({ claudeBin: CLAUDE, extraFlags: '', userArgs: EXTRA, agents: null, useResumePicker: true, pickerScript: PICKER })
    expect(d.file).toBe(p)
    expect(d.args).toEqual([PICKER, '--model', 'opus'])
    expect(d.env).toEqual({ [mod.CLAUDE_BIN_ENV]: CLAUDE })
    expect(logged.filter((l) => l.includes('resume list'))).toEqual([])
    // The same start through PowerShell (npm's launcher, the switch): the node.exe is not on the line, and the log says why.
    nodeAt(p)
    const line = mod.buildClaudeLaunchCommand({ platform: 'win32', cwd: 'C:\\work', claudeBin: CLAUDE, extraFlags: ` ${EXTRA}`, agentsFlag: '', useResumePicker: true, pickerScript: PICKER })
    expect(line).not.toContain(p)
    expect(logged).toContain(`[spawn-claude] ${mod.CLAUDE_RESUME_LIST_SKIPPED_NODE_PATH}`)
  })

  it('a node.exe without them is started by both, as before', () => {
    nodeAt('C:\\nvm\\v1\\node.exe')
    expect(mod.pickerNodeFor({ ...ASK, direct: true })).toEqual({ node: 'C:\\nvm\\v1\\node.exe', skipped: null })
    nodeAt('C:\\nvm\\v1\\node.exe')
    expect(mod.pickerNodeFor({ ...ASK })).toEqual({ node: 'C:\\nvm\\v1\\node.exe', skipped: null })
  })

  it('no node.exe at all: both leave the resume list out, for the reason they gave before', () => {
    expect(mod.pickerNodeFor({ ...ASK, direct: true })).toEqual({ node: null, skipped: mod.CLAUDE_RESUME_LIST_SKIPPED_NO_NODE })
    expect(mod.pickerNodeFor({ ...ASK })).toEqual({ node: null, skipped: mod.CLAUDE_RESUME_LIST_SKIPPED_NO_NODE })
  })
})
