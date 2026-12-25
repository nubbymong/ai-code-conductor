/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D47): a tab on a machine whose start attaches to a session kept for it (the app was updated or
 * restarted, or the link was down) is given back its holder's tool streams on that start's first connection. Its CLI listed the
 * app's tools from the run before, so each stream of that connection is served with `toolsChanged`, as a local take-over's are
 * (session-helper/manager.ts toolRoute): the CLI is told its list may have changed and reads this run's. Only when the provider
 * package says its CLI lists its tools again on being told (ProviderRemoteLaunch.listsToolsAgain: asked of the package, never of
 * a name), only on the first connection of an attach, and never for a launch. The rule is one pure function (tool-links.ts
 * toolsChangedOn) that the local route and this one both ask.
 */
import { EventEmitter } from 'events'
import { describe, it, expect } from 'vitest'
import { RemoteSignals, type RemoteSignalDeps, type RemoteSignalsOptions } from '../../../src/main/remote-helper/signals'
import { toolsChangedOn, type HelperToolLink } from '../../../src/main/session-helper/tool-links'
import { setKeptScreenDoor } from '../../../src/main/question-watch'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import type { HolderConnection } from '../../../src/main/session-helper/connection'
import type { ProviderRemoteLaunch } from '../../../src/main/providers/types'

type ServeOpts = { toolsChanged?: boolean } | undefined
const NONE = { statusKeep: [], hookKeep: [] }

/** A connection that only opens streams: what wireToolStreams listens to. */
class FakeConn extends EventEmitter {
  closed: number[] = []
  sendMcp(): 'sent' { return 'sent' }
  closeMcp(stream: number): void { this.closed.push(stream) }
  open(stream: number): void { this.emit('mcpOpen', stream) }
}

function signalsFor(via: ProviderRemoteLaunch, kind: 'launch' | 'attach' | null) {
  const served: Array<{ id: string; provider: string; opts: ServeOpts }> = []
  const deps: RemoteSignalDeps = {
    toolsServed: () => true,
    status: () => {},
    event: () => {},
    serve: (id: string, provider: string, _link: HelperToolLink, opts?: ServeOpts) => { served.push({ id, provider, opts }); return true },
    ended: () => {},
    started: () => {},
  } as RemoteSignalDeps
  const o: RemoteSignalsOptions = { appPtyId: 'tab-1', provider: 'claude', via, launch: NONE, tools: true, machineId: 'd'.repeat(32), deps, log: () => {} }
  const signals = new RemoteSignals(o)
  if (kind) signals.started(kind)
  /** The next connection of the tab with `streams` tool streams opened on it, and what each was served with. */
  const connect = (streams: number): ServeOpts[] => {
    const before = served.length
    const conn = new FakeConn()
    signals.connected(conn as unknown as HolderConnection)
    for (let s = 1; s <= streams; s++) conn.open(s)
    return served.slice(before).map((x) => x.opts)
  }
  return { connect }
}

describe('D47: the streams a start that attached is given back', () => {
  it('the pure rule: a run given a session back, on its first connection, whose CLI lists again', () => {
    expect(typeof toolsChangedOn).toBe('function')
    expect(toolsChangedOn({ givenBack: true, again: false, listsAgain: true })).toBe(true)
    for (const o of [{ givenBack: false, again: false, listsAgain: true }, { givenBack: true, again: true, listsAgain: true }, { givenBack: true, again: false, listsAgain: false }, { givenBack: true, again: false, listsAgain: undefined }]) {
      expect(toolsChangedOn(o), JSON.stringify(o)).toBe(false)
    }
  })

  it('Claude Code\'s package says its CLI lists its tools again; the second assistant\'s says nothing', () => {
    expect(claudeRemoteLaunch.listsToolsAgain).toBe(true)
    expect(codexRemoteLaunch.listsToolsAgain).toBeFalsy()
  })

  it('every stream of an attach\'s first connection is served with toolsChanged; a later connection of the same start is not', () => {
    const t = signalsFor(claudeRemoteLaunch, 'attach')
    expect(t.connect(2)).toEqual([{ toolsChanged: true }, { toolsChanged: true }])
    expect(t.connect(1)).toEqual([undefined])
  })

  it('a start that launched its session serves none with it, and neither does a start not told its kind', () => {
    expect(signalsFor(claudeRemoteLaunch, 'launch').connect(2)).toEqual([undefined, undefined])
    expect(signalsFor(claudeRemoteLaunch, null).connect(1)).toEqual([undefined])
  })

  it('a package that does not say its CLI lists again is never told: an attach serves none with it', () => {
    expect(signalsFor(codexRemoteLaunch, 'attach').connect(2)).toEqual([undefined, undefined])
  })
})

// #871: an attach reaches a session this run did not start, so its screen is asked to be read for a question; a launch starts its own.
describe('the screen of a session a start attached to', () => {
  it.each([['Claude Code', claudeRemoteLaunch], ['Codex', codexRemoteLaunch]] as const)('%s: asked for on an attach, with or without a machine id, never for a launch', (_name, via) => {
    const asked: string[] = []
    setKeptScreenDoor((id) => { asked.push(id) })
    try {
      signalsFor(via, 'launch')
      expect(asked).toEqual([])
      signalsFor(via, 'attach')
      expect(asked).toEqual(['tab-1'])
      const none = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => true, ended: () => {} } as unknown as RemoteSignalDeps
      new RemoteSignals({ appPtyId: 'tab-2', provider: 'claude', via, launch: NONE, tools: false, deps: none, log: () => {} }).started('attach')
      expect(asked).toEqual(['tab-1', 'tab-2'])
    } finally {
      setKeptScreenDoor(null)
    }
  })
})
