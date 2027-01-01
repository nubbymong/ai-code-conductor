// What a tab whose conversation is nowhere is told, from the ONE answer its launch asked of this computer about the
// resume list's node (providers/claude/launch-command.ts resumeNotFoundWord, asked once in providers/claude/local-launch.ts):
//  - the list is what starts (asked for, and its node found): nothing, the list is the answer;
//  - it can start but this launch does not open it, or a slow check has not answered yet: the first word (Pick one);
//  - it cannot (no script, no node.exe, node at a path the line does not start, a PATH folder that did not answer): the second.
// And the builders (the PowerShell line, the direct start, the agent templates' program) take that answer instead of
// asking again, so the line, the program and the word cannot disagree. Pure: the lookup is mocked and counted, no PATH walked.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const looks = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  return { ...actual, findOnWindowsPath: vi.fn(() => { looks.n++; return null }) }
})
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const mod = await import('../../../src/main/providers/claude/launch-command')
const {
  resumeNotFoundWord, pickerNodeFor, buildClaudeLaunchCommand, claudeLaunchProgram,
  CLAUDE_RESUME_LIST_SKIPPED_NO_NODE, CLAUDE_RESUME_LIST_SKIPPED_NODE_PATH, CLAUDE_RESUME_LIST_SKIPPED_PATH_NOT_ANSWERING, CLAUDE_RESUME_LIST_SKIPPED_LOOKING,
} = mod
const { buildClaudeDirectLaunch } = await import('../../../src/main/providers/claude/direct-launch')
const { RESUME_NOT_FOUND_NOTE, RESUME_NOT_FOUND_NO_LIST_NOTE } = await import('../../../src/shared/resume-not-found')

const NODE = 'C:\\Program Files\\nodejs\\node.exe'
const PICKER = 'C:\\ccc\\scripts\\resume-picker.js'
const EXE = 'C:\\Users\\u\\.local\\bin\\claude.exe'
const found = { node: NODE, skipped: null }
const noNode = { node: null, skipped: CLAUDE_RESUME_LIST_SKIPPED_NO_NODE }
const bracketed = { node: null, skipped: CLAUDE_RESUME_LIST_SKIPPED_NODE_PATH }
const silent = { node: null, skipped: CLAUDE_RESUME_LIST_SKIPPED_PATH_NOT_ANSWERING }
const looking = { node: null, skipped: CLAUDE_RESUME_LIST_SKIPPED_LOOKING }
/** No script (or no list asked): the question is not asked at all. */
const nothing = { node: null, skipped: null }

beforeEach(() => { looks.n = 0; mod._resetPickerNodeFoundForTest() })

describe('the word for a conversation that is nowhere', () => {
  it.each([
    ['the list asked for and its node found: it is what starts, nothing is said', true, found, null],
    ['asked for, no node.exe', true, noNode, RESUME_NOT_FOUND_NO_LIST_NOTE],
    ['asked for, node at a path the line does not start', true, bracketed, RESUME_NOT_FOUND_NO_LIST_NOTE],
    ['asked for, a PATH folder that did not answer', true, silent, RESUME_NOT_FOUND_NO_LIST_NOTE],
    ['asked for, no script deployed', true, nothing, RESUME_NOT_FOUND_NO_LIST_NOTE],
    ['asked for, node still being looked for: a slow check counts as can start', true, looking, RESUME_NOT_FOUND_NOTE],
    ['not asked for, its node found: Pick one would open it', false, found, RESUME_NOT_FOUND_NOTE],
    ['not asked for, node still being looked for', false, looking, RESUME_NOT_FOUND_NOTE],
    ['not asked for, no node.exe', false, noNode, RESUME_NOT_FOUND_NO_LIST_NOTE],
    ['not asked for, node at a path the line does not start', false, bracketed, RESUME_NOT_FOUND_NO_LIST_NOTE],
    ['not asked for, a PATH folder that did not answer', false, silent, RESUME_NOT_FOUND_NO_LIST_NOTE],
    ['not asked for, no script deployed', false, nothing, RESUME_NOT_FOUND_NO_LIST_NOTE],
  ])('%s', (_name, asked, answer, word) => {
    expect(resumeNotFoundWord({ asked, answer })).toBe(word)
  })

  it('only the two fixed words ever come out', () => {
    for (const asked of [false, true]) for (const answer of [found, noNode, bracketed, silent, looking, nothing]) {
      expect([null, RESUME_NOT_FOUND_NOTE, RESUME_NOT_FOUND_NO_LIST_NOTE]).toContain(resumeNotFoundWord({ asked, answer }))
    }
  })
})

describe('the one answer is the one the line, the direct start and the program are built from', () => {
  const ASK = { useResumePicker: true, pickerScript: PICKER, platform: 'win32' as const }

  it('pickerNodeFor hands a given answer back as it is, and asks nothing', () => {
    expect(pickerNodeFor({ ...ASK, pickerAnswer: found })).toEqual(found)
    expect(pickerNodeFor({ ...ASK, pickerAnswer: looking })).toEqual(looking)
    expect(looks.n).toBe(0)
  })

  it('a launch that does not ask for the list, has no script or resumes exactly has no answer to give, whatever it is handed', () => {
    expect(pickerNodeFor({ ...ASK, useResumePicker: false, pickerAnswer: found })).toEqual(nothing)
    expect(pickerNodeFor({ ...ASK, pickerScript: null, pickerAnswer: found })).toEqual(nothing)
    expect(pickerNodeFor({ ...ASK, resumeUuid: '5a5a5a5a-1111-4111-8111-111111111111', pickerAnswer: found })).toEqual(nothing)
  })

  it('without one it asks, as before', () => {
    expect(pickerNodeFor({ ...ASK }).node).toBeNull()
    expect(looks.n).toBe(1)
  })

  const BASE = { platform: 'win32' as const, cwd: 'C:\\work', claudeBin: EXE, extraFlags: '', agentsFlag: '', useResumePicker: true, pickerScript: PICKER as string | null }

  it('the PowerShell line starts the list by the node it was given, and asks nothing', () => {
    const line = buildClaudeLaunchCommand({ ...BASE, pickerAnswer: found })
    expect(line).toContain(`& '${NODE}'`)
    expect(line).toContain('resume-picker.js')
    expect(looks.n).toBe(0)
  })

  it('the PowerShell line is the plain one for an answer without a node, and asks nothing', () => {
    const line = buildClaudeLaunchCommand({ ...BASE, pickerAnswer: looking })
    expect(line).not.toContain('resume-picker.js')
    expect(looks.n).toBe(0)
  })

  it('the direct start runs the list under the node it was given, and asks nothing', () => {
    const d = buildClaudeDirectLaunch({ claudeBin: EXE, extraFlags: '', agents: null, useResumePicker: true, pickerScript: PICKER, pickerAnswer: found })
    expect(d.file).toBe(NODE)
    expect(d.args[0]).toBe(PICKER)
    expect(looks.n).toBe(0)
  })

  it('the direct start is plain Claude Code for an answer without a node, and asks nothing', () => {
    const d = buildClaudeDirectLaunch({ claudeBin: EXE, extraFlags: '', agents: null, useResumePicker: true, pickerScript: PICKER, pickerAnswer: noNode })
    expect(d.file).toBe(EXE)
    expect(looks.n).toBe(0)
  })

  it('the agent templates\' program follows the answer too', () => {
    expect(claudeLaunchProgram({ claudeBin: EXE, ...ASK, pickerAnswer: found })).toBe('node')
    expect(claudeLaunchProgram({ claudeBin: EXE, ...ASK, pickerAnswer: noNode })).toBe(EXE)
    expect(looks.n).toBe(0)
  })
})
