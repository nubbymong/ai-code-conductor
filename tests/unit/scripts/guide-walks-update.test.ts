/**
 * [host] The walk of the sessions that come back after an update (scripts/guide-walks): between the close and the new
 * start the recorder makes the data folder what the version before left (closed/coming-back.cjs), so the new start
 * shows the pages after an update; and the computer's own name, which the second of those pages fills in, is given as
 * the sample's in the main process (running/coming-back.cjs), so no recording shows the recording machine's name.
 *
 * Everything runs on folders of the test's own and on stand-ins of the app's main process; nothing is started.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { updateDue } from '../../../src/renderer/setup/update-due'
import { IPC } from '../../../src/shared/ipc-channels'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'lib', 'hooks.cjs'))
const hooks = req('./hooks.cjs') as { run: (kind: string, id: string, given: unknown) => Promise<void> }
const { closeAndStart } = req('./again.cjs') as {
  closeAndStart: (deps: Record<string, unknown>) => Promise<void>
}
const running = req('../running/coming-back.cjs') as ((given: { main: (body: string) => Promise<unknown> }) => Promise<void>) & {
  NAME: string
  sampleName: (ipcMain: unknown, name: string) => Promise<string>
  body: () => string
}

const folders: string[] = []
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

/** A data folder as the seed leaves it: this version's marks, and the computer named. */
function stage(): { RES: string } {
  const RES = mkdtempSync(join(tmpdir(), 'guide-walks-update-'))
  folders.push(RES)
  mkdirSync(join(RES, 'CONFIG'))
  const meta = { setupVersion: '9.9.9', lastSeenVersion: '9.9.9', lastRunVersion: '9.9.9', hasCreatedFirstConfig: true, updateFlow: { version: '9.9.9', page: 'done' } }
  writeFileSync(join(RES, 'CONFIG', 'app-meta.json'), JSON.stringify(meta))
  writeFileSync(join(RES, 'CONFIG', 'settings.json'), JSON.stringify({ localMachineName: 'workstation', theme: 'dark' }))
  return { RES }
}
const read = (s: { RES: string }, name: string) => JSON.parse(readFileSync(join(s.RES, 'CONFIG', `${name}.json`), 'utf8'))

describe('closing the app and starting it again', () => {
  it('does what a walk asks for while the app is closed, after it has ended and before the new start', async () => {
    const said: string[] = []
    await closeAndStart({
      act: { do: 'restart', target: { testid: 'close-dialog-save' } },
      visible: async () => false,
      press: async () => { said.push('press') },
      ended: async () => { said.push('ended') },
      closed: async () => { said.push('closed') },
      start: async () => { said.push('start') },
    })
    expect(said).toEqual(['press', 'press', 'ended', 'closed', 'start'])
  })

  it('has a hook of its own for it, and refuses a kind of hook there is not', async () => {
    await expect(hooks.run('closed', 'no-such-walk', {})).resolves.toBeUndefined()
    await expect(hooks.run('later', 'coming-back', {})).rejects.toThrow(/no hook is called later/)
  })
})

describe('the data folder the update walk starts from', () => {
  it('is what the version before left, so the new start shows the pages after an update', async () => {
    const s = stage()
    await hooks.run('closed', 'coming-back', { stage: s })
    const meta = read(s, 'app-meta')
    const due = updateDue({ meta, current: '2.1.3', releases: [{ version: '2.1.2' }], savedConfigs: 3 })
    expect(due).toMatchObject({ page: 'new', road: 'stable' })
    expect(meta.updateFlow).toBeUndefined()
  })

  it('has no name for this computer, so there is something left to set up', async () => {
    const s = stage()
    await hooks.run('closed', 'coming-back', { stage: s })
    expect(read(s, 'settings')).toEqual({ localMachineName: '', theme: 'dark' })
  })
})

describe('the name the second page fills in', () => {
  it('is the sample\'s own, as the rest of the guide shows it, not the recording machine\'s', async () => {
    const seeded = readFileSync(join(REPO, 'scripts', 'readme-shots', 'stage', 'seed.js'), 'utf8')
    expect(seeded).toContain(`localMachineName: '${running.NAME}'`)
    const table = new Map<string, (...a: unknown[]) => unknown>([[IPC.FIRST_SETUP_COMPUTER_NAME, () => 'a-real-machine']])
    expect(await running.sampleName({ _invokeHandlers: table }, running.NAME)).toBe('given')
    expect(await table.get(IPC.FIRST_SETUP_COMPUTER_NAME)!({})).toBe(running.NAME)
    expect(await running.sampleName({ _invokeHandlers: new Map() }, running.NAME)).toMatch(/no handler/)
  })

  it('is given in the app\'s main process, and a walk fails when it cannot be', async () => {
    const bodies: string[] = []
    await running({ main: async (body) => { bodies.push(body); return 'given' } })
    expect(bodies).toEqual([running.body()])
    expect(running.body()).toContain(IPC.FIRST_SETUP_COMPUTER_NAME)
    await expect(running({ main: async () => 'there is no handler' })).rejects.toThrow(/there is no handler/)
  })
})

// The recorder makes each walk's own context: what it runs while the app is up and while it is closed.
describe('what a walk’s hooks are given', () => {
  const rec = createRequire(join(REPO, 'scripts', 'guide-walks', 'record.cjs'))
  const stageRoot = rec('../readme-shots/stage/stage-root.js') as { resolveStage: (env: unknown) => unknown }

  it('is wired to the walk’s own hooks: for the app up, for the app closed and for the app stopped at the end', async () => {
    const { contextOf } = rec('./record.cjs') as {
      contextOf: (given: { id: string; walk: unknown; theme: string; terms: string[]; aside: string }) => { env: unknown; running: () => Promise<void>; closed: () => Promise<void>; after: () => Promise<void> }
    }
    const ran = vi.spyOn(hooks, 'run').mockResolvedValue(undefined)
    const stage = vi.spyOn(stageRoot, 'resolveStage').mockReturnValue({ RES: 'a folder' })
    try {
      const ctx = contextOf({ id: 'coming-back', walk: { steps: [] }, theme: 'light', terms: [], aside: 'aside' })
      ctx.env = { CCC_STAGE_ROOT: 'a root' }
      await ctx.running()
      await ctx.closed()
      await ctx.after()
      expect(ran.mock.calls.map(([kind, id]) => [kind, id])).toEqual([['running', 'coming-back'], ['closed', 'coming-back'], ['after', 'coming-back']])
      expect(ran.mock.calls[0][2]).toMatchObject({ id: 'coming-back', theme: 'light', env: ctx.env, main: expect.any(Function) })
      for (const n of [1, 2]) expect(ran.mock.calls[n][2]).toMatchObject({ id: 'coming-back', theme: 'light', env: ctx.env, stage: { RES: 'a folder' } })
    } finally {
      ran.mockRestore()
      stage.mockRestore()
    }
  })
})
