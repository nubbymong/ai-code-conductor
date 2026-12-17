// 2.1.3-beta.40 (lane STAT40, PR 1): app.log says each time a service changes state, one
// line, so a report that Services was "Starting" or "Degraded" can be read back later:
//   [services] <id>: <from> -> <to>
// One line per service that changed since the last push, none for a push in which nothing
// changed, and the first snapshot says each service once. The line holds the service's id
// and the two state words and nothing else: never the row's reason, its host, a path or
// a port.
import { describe, it, expect } from 'vitest'
import type { ServiceHealth } from '../../../src/shared/service-health'
import { createInitialHealth } from '../../../src/shared/service-health'
import { createServiceStateLog, serviceStateChanges } from '../../../src/main/services/service-registry'
import indexSource from '../../../src/main/index.ts?raw'

const row = (id: ServiceHealth['id'], state: ServiceHealth['state'], over: Partial<ServiceHealth> = {}): ServiceHealth => ({ ...createInitialHealth(id, id, 'utility-process'), state, ...over })

describe('serviceStateChanges', () => {
  it('the first snapshot says each service once, from unknown', () => {
    const { lines, next } = serviceStateChanges(new Map(), [row('hooks', 'listening'), row('mcp', 'starting')])
    expect(lines).toEqual(['[services] hooks: unknown -> listening', '[services] mcp: unknown -> starting'])
    expect([...next]).toEqual([['hooks', 'listening'], ['mcp', 'starting']])
  })

  it('a push in which nothing changed says nothing', () => {
    const first = serviceStateChanges(new Map(), [row('hooks', 'listening'), row('mcp', 'starting')])
    const again = serviceStateChanges(first.next, [row('hooks', 'listening'), row('mcp', 'starting')])
    expect(again.lines).toEqual([])
  })

  it('one line for the service that changed, in the order of the rows', () => {
    const first = serviceStateChanges(new Map(), [row('hooks', 'listening'), row('mcp', 'starting'), row('logging', 'listening')])
    const next = serviceStateChanges(first.next, [row('hooks', 'listening'), row('mcp', 'degraded'), row('logging', 'crashed')])
    expect(next.lines).toEqual(['[services] mcp: starting -> degraded', '[services] logging: listening -> crashed'])
  })

  it('a service that changes and changes back says both', () => {
    let at = serviceStateChanges(new Map(), [row('mcp', 'listening')])
    at = serviceStateChanges(at.next, [row('mcp', 'restarting')])
    expect(at.lines).toEqual(['[services] mcp: listening -> restarting'])
    at = serviceStateChanges(at.next, [row('mcp', 'listening')])
    expect(at.lines).toEqual(['[services] mcp: restarting -> listening'])
  })

  it('holds the id and two state words only: no reason, host, path or port', () => {
    const secret = row('mcp', 'degraded', { lastError: 'ENOENT F:\\Users\\someone\\secret.json', port: 54321, host: 'in-process-fallback' } as Partial<ServiceHealth>)
    const { lines } = serviceStateChanges(new Map([['mcp', 'listening']]), [secret])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^\[services\] [a-z-]+: [a-z]+ -> [a-z]+$/)
    for (const word of ['ENOENT', 'someone', 'secret', '54321', 'fallback']) expect(lines[0]).not.toContain(word)
  })

  it('does not change the map it is given, and skips a row it cannot read', () => {
    const before = new Map([['hooks', 'listening']])
    const { next } = serviceStateChanges(before, [row('hooks', 'degraded'), null as never, { id: 5, state: 'x' } as never, { id: 'mcp' } as never])
    expect([...before]).toEqual([['hooks', 'listening']])
    expect([...next]).toEqual([['hooks', 'degraded']])
  })
})

describe('createServiceStateLog: the one that is kept between pushes', () => {
  it('says the first push once, says nothing for the same push again, and says a change once', () => {
    const said: string[] = []
    const note = createServiceStateLog((l) => said.push(l))
    note([row('hooks', 'listening'), row('mcp', 'listening')])
    expect(said).toHaveLength(2)
    note([row('hooks', 'listening'), row('mcp', 'listening')])
    note([row('hooks', 'listening'), row('mcp', 'listening')])
    expect(said).toHaveLength(2)
    note([row('hooks', 'listening'), row('mcp', 'degraded')])
    expect(said).toHaveLength(3)
    expect(said[2]).toBe('[services] mcp: listening -> degraded')
  })

  it('a writer that throws does not stop the push, and the change is not said twice', () => {
    let calls = 0
    const note = createServiceStateLog(() => { calls++; throw new Error('disk full') })
    expect(() => note([row('hooks', 'listening')])).not.toThrow()
    expect(() => note([row('hooks', 'listening')])).not.toThrow()
    expect(calls).toBe(1)
  })
})

describe('main logs the changes from the one push', () => {
  const flat = (s: string) => s.replace(/\s+/g, ' ')
  it('pushDiagnostics reads the registry once, logs its states, then sends that same snapshot', () => {
    const src = flat(indexSource)
    const at = src.indexOf('const pushDiagnostics = ')
    expect(at).toBeGreaterThan(-1)
    const body = src.slice(at, at + 400)
    expect(body).toContain('const snap = serviceRegistry.snapshot()')
    expect(body).toContain('logServiceStates(snap.services)')
    expect(body).toContain('emitToWindow(IPC.SERVICE_HEALTH_UPDATE, snap)')
    expect(src.split('createServiceStateLog(').length - 1).toBe(1)
  })

  it('a supervisor\'s own push goes through that same push, so there is one place that logs', () => {
    expect(flat(indexSource)).toContain('channel === IPC.SERVICE_HEALTH_UPDATE ? pushDiagnostics() : emitToWindow(channel, payload)')
  })
})
