// 2.1.3-beta.34 (lane NS): the local status line bridge forwards Claude
// Code's own name for the session (`session_name`: the name set with --name
// or /rename) as `sessionName`, its first 128 characters, so a /rename in a
// local session (node-pty or through the session helper on this computer)
// renames the tab. The expression is read out of the script as DEPLOYED (it
// is written from a template literal, so what runs is what is tested) and
// evaluated on its own: the rest of the bridge reads the account's sign-in
// and may call the usage API, which a unit test must not. The approach is
// that of the October session-name pill branch (PR 656).
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, realpathSync } from 'fs'
import { tmpdir } from 'os'
import { join, basename, dirname } from 'path'

const h = vi.hoisted(() => ({ home: '' }))
vi.mock('os', async (importOriginal) => ({ ...(await importOriginal<typeof import('os')>()), homedir: () => h.home }))
vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: () => {}, logError: () => {}, logWarn: () => {} }))

const { deployClaudeStatuslineScript } = await import('../../../../src/main/providers/claude/statusline')
const { __markScriptFoldersCheckedForTests } = await import('../../../../src/main/script-folders')

let root = ''
let sessionNameOf: (data: unknown) => unknown

beforeAll(async () => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ccc-sl-name-')))
  h.home = join(root, 'home')
  // As the start does before the deploys: the scripts folder there, and passed by the check.
  mkdirSync(join(root, 'res', 'scripts'), { recursive: true, mode: 0o700 })
  __markScriptFoldersCheckedForTests(join(root, 'res'))
  await deployClaudeStatuslineScript(join(root, 'res'))
  const script = readFileSync(join(root, 'res', 'scripts', 'claude-multi-statusline.js'), 'utf8')
  const m = script.match(/sessionName: (typeof data\.session_name === 'string'[\s\S]*?: undefined),\s*timestamp:/)
  expect(m, 'the sessionName expression in the deployed script').not.toBeNull()
  sessionNameOf = new Function('data', `return (${m![1]})`) as (data: unknown) => unknown
})
afterAll(() => {
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (basename(root).startsWith('ccc-sl-name-') && dirname(root) === realpathSync.native(tmpdir())) rmSync(root, { recursive: true, force: true })
})

describe('the local bridge: session_name', () => {
  // Mutation to prove this can fail: drop sessionName from the bridge's status object.
  it('forwards the name as it is', () => {
    for (const name of ['fix the login bug', "Zoë's \"big\" fix & $(id)", '中文 🚀']) expect(sessionNameOf({ session_name: name })).toBe(name)
  })

  // Review finding 9c (fixer round): 200 characters of an astral name are
  // 400 UTF-16 units, past the watcher's 256 (STATUS_STRING_MAX), which then
  // dropped the whole name. Mutation to prove this can fail: cut at 200.
  it('its first 128 characters, never half a surrogate pair, so inside the watcher\'s 256 units', () => {
    expect(sessionNameOf({ session_name: 'x'.repeat(500) })).toHaveLength(128)
    const astral = sessionNameOf({ session_name: '🚀'.repeat(300) }) as string
    expect(Array.from(astral)).toHaveLength(128)
    expect(astral.length).toBeLessThanOrEqual(256)
  })

  it('absent, empty or not a string: no name', () => {
    expect(sessionNameOf({})).toBeUndefined()
    expect(sessionNameOf({ session_name: '' })).toBeUndefined()
    expect(sessionNameOf({ session_name: 42 })).toBeUndefined()
  })
})
