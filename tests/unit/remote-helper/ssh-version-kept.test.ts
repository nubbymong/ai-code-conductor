/**
 * 2.1.3-beta.39 (lane LEG39, PR 5): the local ssh's version is read once and
 * kept for the run (src/main/remote-helper/ssh-exec.ts keptSshVersion), except
 * one the app cannot sign in with by itself, an ssh older than 8.4 (Update ssh
 * on its tab, mended by pressing Check): that one is read again at the next
 * ask, so the user who updated ssh does not have to restart the app. A version
 * that was not read (null, or a read that failed) is read again too. Where the
 * older askpass rule signs in with such an ssh (macOS and Linux) it is no
 * problem, and is kept like any other: no `ssh -V` before every ssh the app
 * starts (fix round).
 */
import { describe, it, expect } from 'vitest'
import { keptSshVersion } from '../../../src/main/remote-helper/ssh-exec'

type V = [number, number] | null
const reads = (...answers: Array<V | Error>) => {
  let n = 0
  const read = async (): Promise<V> => {
    const a = answers[Math.min(n++, answers.length - 1)]
    if (a instanceof Error) throw a
    return a
  }
  return { read, count: () => n }
}
/** Lets the kept read settle: its clean-up runs after the read's own promise. */
const settled = () => new Promise<void>((r) => setImmediate(r))

describe('the local ssh\'s version, kept for the run', () => {
  it('a version the app signs in with is read once, and the same answer comes back', async () => {
    for (const v of [[8, 4], [9, 5], [10, 2]] as Array<[number, number]>) {
      const { read, count } = reads(v)
      const kept = keptSshVersion(read)
      expect(await kept(), String(v)).toEqual(v)
      await settled()
      expect(await kept(), String(v)).toEqual(v)
      expect(count(), String(v)).toBe(1)
    }
  })

  it('an ssh older than 8.4 is read again at the next ask, so an updated ssh is seen by the next Check', async () => {
    const { read, count } = reads([8, 1], [9, 5])
    const kept = keptSshVersion(read)
    expect(await kept()).toEqual([8, 1])
    await settled()
    expect(await kept()).toEqual([9, 5])
    await settled()
    expect(await kept()).toEqual([9, 5])
    expect(count()).toBe(2)
  })

  it('an ssh older than 8.4 is kept like any other where the older rule signs in with it (macOS and Linux), and a version not read is still read again', async () => {
    const { read, count } = reads([8, 2], [9, 5])
    const kept = keptSshVersion(read, () => true)
    expect(await kept()).toEqual([8, 2])
    await settled()
    expect(await kept()).toEqual([8, 2])
    expect(count()).toBe(1)
    const unread = reads(null, [8, 2])
    const again = keptSshVersion(unread.read, () => true)
    expect(await again()).toBeNull()
    await settled()
    expect(await again()).toEqual([8, 2])
    expect(unread.count()).toBe(2)
  })

  it('the rule is asked when the version is read, not when the runner is made', async () => {
    let rule = false
    const { read, count } = reads([8, 1], [8, 1], [8, 1])
    const kept = keptSshVersion(read, () => rule)
    expect(await kept()).toEqual([8, 1])
    await settled()
    expect(await kept()).toEqual([8, 1])
    expect(count()).toBe(2)
    rule = true
    await settled()
    expect(await kept()).toEqual([8, 1])
    await settled()
    expect(await kept()).toEqual([8, 1])
    expect(count()).toBe(3)
  })

  it('a version not read (null, or a read that failed) is read again', async () => {
    const { read, count } = reads(null, new Error('ssh not found'), [9, 5])
    const kept = keptSshVersion(read)
    expect(await kept()).toBeNull()
    await settled()
    await expect(kept()).rejects.toThrow('ssh not found')
    await settled()
    expect(await kept()).toEqual([9, 5])
    await settled()
    expect(await kept()).toEqual([9, 5])
    expect(count()).toBe(3)
  })

  it('two asks at once share one read', async () => {
    const { read, count } = reads([8, 1])
    const kept = keptSshVersion(read)
    const [a, b] = await Promise.all([kept(), kept()])
    expect(a).toEqual([8, 1])
    expect(b).toEqual([8, 1])
    expect(count()).toBe(1)
  })
})
