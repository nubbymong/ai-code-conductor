/**
 * 2.1.3-beta.42 (CDXR42 PR 2): the spawn door keeps the machine a restored tab's conversation was learned on (the resume target's
 * `did`), and takes only a machine id of the app's own shape. Without it in the schema the field would be dropped in silence, and a
 * config that now names another machine would have the id put on its launch line.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: () => {}, on: () => {}, removeHandler: () => {} }, app: { getPath: () => '', on: () => {} }, BrowserWindow: class {} }))

const { spawnOptionsSchema } = await import('../../../src/main/ipc/pty-handlers')

const RESUME = { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: '/home/dev/work' }
const DID = '0123456789abcdef0123456789abcdef'

describe('spawnOptionsSchema.resume', () => {
  it('keeps the machine the conversation was learned on', () => {
    expect((spawnOptionsSchema.parse({ resume: { ...RESUME, did: DID } }) as { resume?: unknown }).resume).toEqual({ ...RESUME, did: DID })
  })

  it('takes a target that names none, as before', () => {
    expect((spawnOptionsSchema.parse({ resume: RESUME }) as { resume?: unknown }).resume).toEqual(RESUME)
  })

  it.each(['rocky', '', DID.slice(1), DID.toUpperCase(), `${DID} x`, 7])('refuses a machine id of another shape (%s)', (did) => {
    expect(spawnOptionsSchema.safeParse({ resume: { ...RESUME, did } }).success).toBe(false)
  })
})
