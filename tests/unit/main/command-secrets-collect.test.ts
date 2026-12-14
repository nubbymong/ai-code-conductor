/**
 * Which command secrets a shell spawn carries: built in MAIN from the commands
 * file as read from disk, trusting none of it.
 */
import { describe, it, expect, vi } from 'vitest'
import { collectCommandSecrets } from '../../../src/main/command-secrets'

const vault: Record<string, string> = {
  'aaa111_cmdsecret': 'tok-a',
  'bbb222_cmdsecret': 'tok-b',
  'ccc333_cmdsecret': 'tok-c',
  'ddd444_cmdsecret': 'tok-d',
}
const load = (k: string) => vault[k] ?? null

describe('collectCommandSecrets', () => {
  it('returns the values for secret-bearing commands visible to this config', () => {
    const out = collectCommandSecrets([
      { id: 'aaa111', hasSecretArg: true, scope: 'global' },
      { id: 'bbb222', hasSecretArg: true, scope: 'config', configId: 'cfg1' },
    ], 'cfg1', load)
    expect(out).toEqual({ aaa111: 'tok-a', bbb222: 'tok-b' })
  })

  it('skips a command scoped to ANOTHER config -- its secret does not belong in this shell', () => {
    const out = collectCommandSecrets([
      { id: 'bbb222', hasSecretArg: true, scope: 'config', configId: 'cfg-other' },
    ], 'cfg1', load)
    expect(out).toEqual({})
  })

  it('skips commands that do not say they have a secret, even if the vault has one', () => {
    const out = collectCommandSecrets([
      { id: 'aaa111', scope: 'global' },
      { id: 'ccc333', hasSecretArg: false, scope: 'global' },
      { id: 'ddd444', hasSecretArg: 'yes', scope: 'global' },
    ], 'cfg1', load)
    expect(out).toEqual({})
  })

  it('skips an id that could not become a variable name, before it reaches the vault', () => {
    const spy = vi.fn(load)
    const out = collectCommandSecrets([
      { id: 'a b', hasSecretArg: true, scope: 'global' },
      { id: 'a-b', hasSecretArg: true, scope: 'global' },
      { id: 42, hasSecretArg: true, scope: 'global' },
    ], 'cfg1', spy)
    expect(out).toEqual({})
    expect(spy).not.toHaveBeenCalled()
  })

  it('survives a commands file of any shape', () => {
    expect(collectCommandSecrets(undefined, 'cfg1', load)).toEqual({})
    expect(collectCommandSecrets('nope', 'cfg1', load)).toEqual({})
    expect(collectCommandSecrets({ not: 'an array' }, 'cfg1', load)).toEqual({})
    expect(collectCommandSecrets([null, 'x', 7, { id: 'aaa111', hasSecretArg: true, scope: 'global' }], 'cfg1', load))
      .toEqual({ aaa111: 'tok-a' })
  })

  it('omits a command whose value is missing from the vault', () => {
    const out = collectCommandSecrets([
      { id: 'zzz999', hasSecretArg: true, scope: 'global' },
    ], 'cfg1', load)
    expect(out).toEqual({})
  })

  it('with no configId, only GLOBAL commands are visible', () => {
    const out = collectCommandSecrets([
      { id: 'aaa111', hasSecretArg: true, scope: 'global' },
      { id: 'bbb222', hasSecretArg: true, scope: 'config', configId: 'cfg1' },
    ], undefined, load)
    expect(out).toEqual({ aaa111: 'tok-a' })
  })
})

describe('collectCommandSecrets: Selected configs (2.1.3-beta.38), by the one show rule', () => {
  // A button for cfg1 and cfg2, as the dialog stores it: configId its first.
  const listed = (over: Record<string, unknown> = {}) => ({ id: 'aaa111', hasSecretArg: true, scope: 'config', configId: 'cfg1', configIds: ['cfg1', 'cfg2'], ...over })

  it('its secret enters the shells of each config it lists, and of no other', () => {
    expect(collectCommandSecrets([listed()], 'cfg1', load)).toEqual({ aaa111: 'tok-a' })
    expect(collectCommandSecrets([listed()], 'cfg2', load)).toEqual({ aaa111: 'tok-a' })
    expect(collectCommandSecrets([listed()], 'cfg3', load)).toEqual({})
    expect(collectCommandSecrets([listed()], undefined, load)).toEqual({})
  })

  it('a list that does not start at configId is stale: configId decides, and the list gives nothing', () => {
    // An older build that does not know the list spreads the record on every
    // move and edit, so it can leave a list behind and set configId to the
    // user's new pick. The pick is read; the stale list is not.
    const stale = listed({ configIds: ['cfg2', 'cfg3'] })
    expect(collectCommandSecrets([stale], 'cfg1', load)).toEqual({ aaa111: 'tok-a' })
    expect(collectCommandSecrets([stale], 'cfg2', load)).toEqual({})
    expect(collectCommandSecrets([stale], 'cfg3', load)).toEqual({})
    // Dragged by that build from cfg1's band into cfg3's: cfg3 only.
    const moved = listed({ configId: 'cfg3' })
    expect(collectCommandSecrets([moved], 'cfg3', load)).toEqual({ aaa111: 'tok-a' })
    expect(collectCommandSecrets([moved], 'cfg1', load)).toEqual({})
    expect(collectCommandSecrets([moved], 'cfg2', load)).toEqual({})
  })

  it('a list with no configId gives nothing, to the configs it names included', () => {
    const noId = { id: 'aaa111', hasSecretArg: true, scope: 'config', configIds: ['cfg1', 'cfg2'] }
    expect(collectCommandSecrets([noId], 'cfg1', load)).toEqual({})
    expect(collectCommandSecrets([noId], 'cfg2', load)).toEqual({})
  })

  it('a list entry that is not a string names no config', () => {
    for (const entry of [42, ['cfg9'], { id: 'cfg9' }, null]) {
      const id = Array.isArray(entry) ? entry[0] : typeof entry === 'number' ? '42' : 'cfg9'
      expect(collectCommandSecrets([listed({ configIds: ['cfg1', entry] })], id as string, load), JSON.stringify(entry)).toEqual({})
    }
  })

  it('a list that is not an array is no list: configId decides, and the list names nothing', () => {
    for (const notAList of ['cfg9', { 0: 'cfg9', length: 1 }, 7, true]) {
      expect(collectCommandSecrets([listed({ configIds: notAList })], 'cfg9', load), JSON.stringify(notAList)).toEqual({})
      expect(collectCommandSecrets([listed({ configIds: notAList })], 'cfg1', load), JSON.stringify(notAList)).toEqual({ aaa111: 'tok-a' })
    }
  })

  it('only the first 256 entries are read', () => {
    const filler = Array.from({ length: 256 }, (_, i) => `cfgX${i}`)
    // configId is the first entry; `cfg9` is the 257th, then the 256th.
    expect(collectCommandSecrets([listed({ configIds: ['cfg1', ...filler.slice(1), 'cfg9'] })], 'cfg9', load)).toEqual({})
    expect(collectCommandSecrets([listed({ configIds: ['cfg1', ...filler.slice(2), 'cfg9'] })], 'cfg9', load)).toEqual({ aaa111: 'tok-a' })
  })
})
