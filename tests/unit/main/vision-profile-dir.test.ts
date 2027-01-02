// Linux: the browser's profile folder in the system temp folder is this
// account's alone, or the browser gets one in the app's data folder.
import { describe, expect, it } from 'vitest'
import { ownProfileDir, type ProfileDirOps } from '../../../src/main/vision-profile-dir'

const DIR = '/tmp/chrome-debug-9222'
const ELSEWHERE = '/data/chrome-debug-9222'

/** A folder system: what stands at DIR, and each call made. */
function fake(at: null | { folder: boolean; uid: number }, opts: { lstatFails?: boolean; uid?: number | undefined } = {}) {
  const calls: string[] = []
  const ops: ProfileDirOps = {
    mkdir: async (dir, mode) => {
      calls.push(`mkdir ${dir} ${mode.toString(8)}`)
      if (dir === DIR && at) throw Object.assign(new Error('exists'), { code: 'EEXIST' })
      if (dir === DIR) at = { folder: true, uid: 1000 }
    },
    lstat: async () => {
      if (opts.lstatFails || !at) throw new Error('cannot be read')
      const now = at
      return { isDirectory: () => now.folder, uid: now.uid }
    },
    chmod: async (dir, mode) => { calls.push(`chmod ${dir} ${mode.toString(8)}`) },
    uid: () => ('uid' in opts ? opts.uid : 1000),
  }
  return { ops, calls }
}

describe('ownProfileDir', () => {
  it('makes the folder for this account alone', async () => {
    const f = fake(null)
    expect(await ownProfileDir(DIR, ELSEWHERE, f.ops)).toBe(DIR)
    expect(f.calls).toEqual([`mkdir ${DIR} 700`, `chmod ${DIR} 700`])
  })

  it('takes a folder of this account that is there, and sets its mode', async () => {
    const f = fake({ folder: true, uid: 1000 })
    expect(await ownProfileDir(DIR, ELSEWHERE, f.ops)).toBe(DIR)
    expect(f.calls.at(-1)).toBe(`chmod ${DIR} 700`)
  })

  for (const [what, at, opts] of [
    ['a link or a file at that name', { folder: false, uid: 1000 }, {}],
    ['a folder of another account', { folder: true, uid: 1001 }, {}],
    ['a folder that cannot be looked at', { folder: true, uid: 1000 }, { lstatFails: true }],
  ] as const) {
    it(`${what}: the folder of the same name elsewhere, made for this account, and the first one not touched`, async () => {
      const f = fake({ ...at }, opts)
      expect(await ownProfileDir(DIR, ELSEWHERE, f.ops)).toBe(ELSEWHERE)
      expect(f.calls).toEqual([`mkdir ${DIR} 700`, `mkdir ${ELSEWHERE} 700`, `chmod ${ELSEWHERE} 700`])
    })
  }

  it('where the system names no account number, a real folder is taken', async () => {
    const f = fake({ folder: true, uid: 0 }, { uid: undefined })
    expect(await ownProfileDir(DIR, ELSEWHERE, f.ops)).toBe(DIR)
  })

  it('refuses nothing when the other folder cannot be made either: it is still the answer', async () => {
    const f = fake({ folder: false, uid: 1000 })
    const mkdir = f.ops.mkdir
    f.ops.mkdir = async (dir, mode) => { if (dir === ELSEWHERE) throw new Error('no room'); return mkdir(dir, mode) }
    expect(await ownProfileDir(DIR, ELSEWHERE, f.ops)).toBe(ELSEWHERE)
  })
})
