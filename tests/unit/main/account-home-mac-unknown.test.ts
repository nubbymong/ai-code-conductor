// @vitest-environment node
//
// A start on macOS in a home whose account cannot be worked out is refused, in these words, before anything is composed.
// Beside account-home-record.test.ts, whose records hold what else a start gives. The same start composes when the
// derivation answers, so nothing else refuses it. No program runs; made-up folders only.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import os from 'node:os'
import path from 'node:path'

const h = vi.hoisted(() => ({ fault: false }))
vi.mock('../../../src/main/profile-id', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/profile-id')>()
  return {
    ...real,
    profileIdFromHome: (home: string | null | undefined) => {
      if (h.fault) throw new Error('made-up fault')
      return real.profileIdFromHome(home)
    },
  }
})
vi.mock('node:child_process', async (importOriginal) => {
  const none = (): never => { throw new Error('no program runs in this test') }
  return { ...(await importOriginal<typeof import('node:child_process')>()), execFile: none, execFileSync: none, spawn: none, spawnSync: none }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const none = (): string => path.join(os.tmpdir(), 'account-home-mac-unknown-resources')
  return { getResourcesDirectory: none, getDataDirectory: none, registerSetupHandlers: () => {} }
})
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
beforeAll(() => { Object.defineProperty(process, 'platform', { ...realPlatform, value: 'darwin' }) })
afterAll(() => { Object.defineProperty(process, 'platform', realPlatform) })

describe('a start on macOS in a home whose account cannot be worked out', () => {
  // Mutation to prove this can fail: read an id that cannot be derived as no account (the catch sets it to null).
  it('is refused, and nothing is composed', async () => {
    const { withProfileHome } = await import('../../../src/main/providers/claude/account-home')
    const { composeProviders } = await import('../../../src/main/providers/compose')
    composeProviders()
    const home = path.join(os.tmpdir(), 'account-home-mac-unknown', 'profile-made-up-1')
    const start = () => withProfileHome({ PATH: 'made-up-bin' }, home, { launchId: 's-made-up', probe: false })

    expect(start().USERPROFILE).toBe(home)

    h.fault = true
    let said = ''
    try { start() } catch (e) { said = (e as Error).message }
    expect(said).toBe('[profiles] refusing a managed Claude launch: This app could not tell which Claude account is your normal sign-in on this Mac, so it did not start. Check the Accounts page, then try again.')
  })
})
