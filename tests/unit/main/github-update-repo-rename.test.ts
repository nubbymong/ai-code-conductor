// HOST QUARANTINE: starts real processes (reg.exe reads the app's registry key). [CI] [VM] only -- never run on the owner's machine.
// Pre-emptive repo-rename soft-switch (adoptRenamedRepoIfLive), 2.1.3-beta.36:
//   - an existing override naming the next name (a prior adopt) wins and
//     nothing is probed; an override naming an older name of the project no
//     longer stops the probe; any other override is ignored
//   - renamed repo LIVE (GitHub answers it with this repository's id)
//     -> adopt + persist + use it this session
//   - renamed repo 404/error -> stay on the older override, or the current
//     name (PREVIOUS_REPO) when there is none (fail-safe)
// Deps are injected so this needs no network or registry.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  adoptRenamedRepoIfLive,
  activeRepo,
  RENAMED_REPO,
  PREVIOUS_REPO,
  _resetActiveRepoForTest,
  type AdoptRenamedDeps,
} from '../../../src/main/github-update'

const ORIGINAL_REPO = 'nubbymong/claude-command-center'
/** Where the updater stays with no override while the renamed repo is not live. */
const DEFAULT_REPO = PREVIOUS_REPO

function deps(over: Partial<AdoptRenamedDeps> = {}): AdoptRenamedDeps & { writes: string[] } {
  const writes: string[] = []
  return {
    readOverride: over.readOverride ?? (() => null),
    writeOverride: over.writeOverride ?? ((s) => { writes.push(s); return true }),
    probe: over.probe ?? (async () => false),
    writes,
  }
}

beforeEach(() => _resetActiveRepoForTest())

describe('adoptRenamedRepoIfLive', () => {
  it('adopts + persists the renamed repo once it is live, and uses it this session', async () => {
    const d = deps({ probe: async (slug) => slug === RENAMED_REPO })
    const got = await adoptRenamedRepoIfLive(d)
    expect(got).toBe(RENAMED_REPO)
    expect(d.writes).toEqual([RENAMED_REPO])   // persisted
    expect(activeRepo()).toBe(RENAMED_REPO)     // in effect immediately, no restart
  })

  it('stays on the current repo while the renamed repo 404s (not renamed yet)', async () => {
    const d = deps({ probe: async () => false })
    const got = await adoptRenamedRepoIfLive(d)
    expect(got).toBe(DEFAULT_REPO)
    expect(d.writes).toEqual([])                // nothing persisted
    expect(activeRepo()).toBe(DEFAULT_REPO)
  })

  it('stays on the current repo when the probe throws (network error / timeout)', async () => {
    const d = deps({ probe: async () => { throw new Error('ENOTFOUND') } })
    const got = await adoptRenamedRepoIfLive(d)
    expect(got).toBe(DEFAULT_REPO)
    expect(d.writes).toEqual([])
  })

  it('respects an existing override of the renamed repo and never re-probes', async () => {
    const probe = vi.fn(async () => true)
    const d = deps({ readOverride: () => RENAMED_REPO, probe })
    const got = await adoptRenamedRepoIfLive(d)
    expect(got).toBe(RENAMED_REPO)
    expect(probe).not.toHaveBeenCalled()
    expect(activeRepo()).toBe(RENAMED_REPO)
  })

  it.each([ORIGINAL_REPO, PREVIOUS_REPO])('an override of the older name %s is kept while the renamed repo is not live, and probed past once it is', async (value) => {
    const notLive = deps({ readOverride: () => value, probe: async () => false })
    expect(await adoptRenamedRepoIfLive(notLive)).toBe(value)
    expect(notLive.writes).toEqual([])
    expect(activeRepo()).toBe(value)
    _resetActiveRepoForTest()
    const live = deps({ readOverride: () => value, probe: async (slug) => slug === RENAMED_REPO })
    expect(await adoptRenamedRepoIfLive(live)).toBe(RENAMED_REPO)
    expect(live.writes).toEqual([RENAMED_REPO])
  })

  it('ignores an override naming any other repository and probes as if none were set', async () => {
    const probe = vi.fn(async () => true)
    const d = deps({ readOverride: () => 'someorg/custom-fork', probe })
    const got = await adoptRenamedRepoIfLive(d)
    expect(got).toBe(RENAMED_REPO)
    expect(probe).toHaveBeenCalledWith(RENAMED_REPO)
    expect(d.writes).toEqual([RENAMED_REPO])
    expect(activeRepo()).toBe(RENAMED_REPO)
  })

  it('ignores a malformed override and still adopts the renamed repo when live', async () => {
    const d = deps({ readOverride: () => 'not a valid slug!!', probe: async () => true })
    const got = await adoptRenamedRepoIfLive(d)
    expect(got).toBe(RENAMED_REPO)
  })

  it('uses this session even if persisting the override fails', async () => {
    const d = deps({ probe: async () => true, writeOverride: () => false })
    const got = await adoptRenamedRepoIfLive(d)
    expect(got).toBe(RENAMED_REPO)
    expect(activeRepo()).toBe(RENAMED_REPO)
  })

  it('the renamed target is a well-formed same-owner slug (nubbymong/ai-dev-conductor)', () => {
    expect(RENAMED_REPO).toBe('nubbymong/ai-dev-conductor')
    expect(PREVIOUS_REPO).toBe('nubbymong/ai-code-conductor')
    expect(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(RENAMED_REPO)).toBe(true)
  })
})
