// @vitest-environment jsdom
/**
 * WAIT42 PR 4 (#823): every reader of a service's state knows `not-answering`.
 *
 * The transcripts process can hang with nothing in its hands: it says nothing and is not dead. The supervisor names it
 * (log-supervisor-ask.test.ts); here is what each part that reads a row says of it, one word each, with one action:
 *  - the Services row: the pill `not answering`, the line `No answer since 09:41`, and Restart;
 *  - the title bar: `Services Not answering`, amber, news AT ONCE (it is not held for 10 s as a crash is);
 *  - the state log: `[services] logging: listening -> not-answering`, as any change;
 *  - after Restart every reader shows the one state `restarting`, and the row carries the edge line of the waiting part.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot, ServiceHealth, ServiceState } from '../../../src/shared/service-health'
import { createInitialHealth } from '../../../src/shared/service-health'
import { clockText, restartOf, serviceReason, serviceState } from '../../../src/renderer/components/services/servicesModel'
import { holdWrong, isServicesNews, isWrongRow, worstService } from '../../../src/renderer/lib/services-reading'
import { serviceStateChanges } from '../../../src/main/services/service-registry'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SINCE = new Date(2026, 11, 21, 9, 41, 12).getTime()
const row = (id: string, state: ServiceState, over: Partial<ServiceHealth> = {}): ServiceHealth =>
  ({ ...createInitialHealth(id, id === 'logging' ? 'Transcripts' : id, 'utility-process'), state, ...over })
const silent = (over: Partial<ServiceHealth> = {}): ServiceHealth => row('logging', 'not-answering', { pid: 4242, silentSince: SINCE, ...over })

describe('the Services row: the model', () => {
  it('the pill says not answering, and it needs you', () => {
    expect(serviceState(silent())).toEqual({ tone: 'needs', word: 'not answering' })
  })

  it('the line says since when, from the time of its last word', () => {
    expect(serviceReason(silent())).toBe(`No answer since ${clockText(SINCE)}`)
    expect(serviceReason(silent())).toMatch(/^No answer since \d\d:\d\d$/)
  })

  it('with no time it says nothing of its own (and never a last error of an earlier crash)', () => {
    expect(serviceReason(silent({ silentSince: null, lastError: { message: 'worker exited', ts: 1 } }))).toBeNull()
  })

  it('Restart is there, as on any process that is up', () => {
    expect(restartOf(silent())).toEqual({ enabled: true, why: null })
  })
})

describe('the title bar: Services Not answering', () => {
  const others = [row('hooks', 'listening'), row('tokenomics', 'listening')]

  it('says Not answering, amber, with its hover in the overlay\'s word', () => {
    expect(worstService([...others, silent()])).toEqual({ tone: 'amber', word: 'Not answering', tip: 'Services: not answering' })
  })

  it('is news at once: not held for 10 s, as a crash or a degrade is', () => {
    expect(isServicesNews(worstService([...others, silent()]))).toBe(true)
    expect(isWrongRow(silent())).toBe(false)
    expect(holdWrong([silent()])[0].state).toBe('not-answering')
  })

  it('ranks above degraded, restarting and starting, and below down', () => {
    expect(worstService([row('hooks', 'degraded'), silent()]).word).toBe('Not answering')
    expect(worstService([row('hooks', 'restarting'), silent()]).word).toBe('Not answering')
    expect(worstService([row('hooks', 'starting'), silent()]).word).toBe('Not answering')
    expect(worstService([row('hooks', 'crashed'), silent()]).word).toBe('Down')
  })

  it('is not hidden by Slow: a state of its own that is worse decides first', () => {
    expect(worstService([...others, silent()], true).word).toBe('Not answering')
  })

  it('a row that is listening again says nothing of it', () => {
    expect(worstService([...others, row('logging', 'listening')]).word).toBeNull()
  })
})

describe('the state log: one line, as for any change', () => {
  it('says listening -> not-answering, and not-answering -> restarting -> listening', () => {
    const a = serviceStateChanges(new Map(), [row('logging', 'listening')])
    const b = serviceStateChanges(a.next, [silent()])
    expect(b.lines).toEqual(['[services] logging: listening -> not-answering'])
    const c = serviceStateChanges(b.next, [row('logging', 'restarting')])
    expect(c.lines).toEqual(['[services] logging: not-answering -> restarting'])
    expect(serviceStateChanges(c.next, [row('logging', 'listening')]).lines).toEqual(['[services] logging: restarting -> listening'])
  })

  it('holds nothing but the id and the two words (never the time of the silence)', () => {
    const b = serviceStateChanges(serviceStateChanges(new Map(), [row('logging', 'listening')]).next, [silent()])
    expect(b.lines.join('\n')).not.toMatch(/\d\d:\d\d/)
  })
})

// ── The panel ───────────────────────────────────────────────────────────────

const restartMock = vi.fn().mockResolvedValue({ ok: true })
function mockApi(snap: DiagnosticsSnapshot): void {
  ;(globalThis as { window: { electronAPI?: unknown } }).window.electronAPI = {
    serviceHealth: { get: vi.fn().mockResolvedValue(snap), restart: restartMock, onUpdate: vi.fn().mockReturnValue(() => {}) },
  }
}
const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

async function renderPanel(): Promise<{ container: HTMLElement; unmount: () => void }> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  await act(async () => { root.render(React.createElement(ConductorServicesPanel, { onClose: () => {} })) })
  await act(async () => { await Promise.resolve() })
  return { container, unmount: () => { act(() => { root.unmount() }); container.remove() } }
}
const rowOf = (c: HTMLElement, id: string): HTMLElement => c.querySelector(`[data-service-id="${id}"]`) as HTMLElement

describe('the Services panel draws a silent row and a restarting one', () => {
  let unmount: () => void
  afterEach(() => { unmount?.(); vi.clearAllMocks() })

  it('a silent row: the pill, the line, and a Restart that restarts that row', async () => {
    mockApi({ capturedAt: 1, services: [row('hooks', 'listening'), silent()], log: [] })
    const r = await renderPanel()
    unmount = r.unmount
    const logging = rowOf(r.container, 'logging')
    expect(logging.querySelector('.svc-st')?.textContent).toBe('not answering')
    expect(logging.getAttribute('data-tone')).toBe('needs')
    expect(logging.querySelector('[data-reason]')?.textContent).toBe(`No answer since ${clockText(SINCE)}`)
    const restart = Array.from(logging.querySelectorAll('button.svc-act')).find((b) => b.textContent === 'Restart') as HTMLButtonElement
    expect(restart).toBeTruthy()
    await act(async () => { restart.click() })
    expect(restartMock).toHaveBeenCalledWith('logging')
    // a wait draws no line on a row that is not restarting
    expect(logging.querySelector('[data-testid="services-restart-wait"]')).toBeNull()
  })

  it('a row that is restarting carries the edge line of the waiting part, at once, with no word of its own', async () => {
    mockApi({ capturedAt: 1, services: [row('hooks', 'listening'), row('logging', 'restarting')], log: [] })
    const r = await renderPanel()
    unmount = r.unmount
    const logging = rowOf(r.container, 'logging')
    expect(logging.querySelector('.svc-st')?.textContent).toBe('restarting')
    const line = logging.querySelector('[data-testid="services-restart-wait"]') as HTMLElement
    expect(line).toBeTruthy()
    expect(line.getAttribute('data-wait-form')).toBe('edge')
    expect(line.querySelector('.wt-light')).not.toBeNull()
    expect(line.querySelector('output')).toBeNull()
    expect(rowOf(r.container, 'hooks').querySelector('[data-testid="services-restart-wait"]')).toBeNull()
  })

  it('no row draws the line in any other state', async () => {
    for (const state of ['listening', 'starting', 'degraded', 'crashed', 'stopped'] as ServiceState[]) {
      mockApi({ capturedAt: 1, services: [row('logging', state)], log: [] })
      const r = await renderPanel()
      expect(rowOf(r.container, 'logging').querySelector('[data-testid="services-restart-wait"]'), state).toBeNull()
      r.unmount()
    }
    unmount = () => {}
  })
})

// ── Every row that can be restarting (WAIT42 PR 4, kept on the owner's widening of #823: anything working at this layer
// shows that something is happening) ──────────────────────────────────────────────────────────────────────────────────

/** The main-side producers of the `restarting` state, file by file, with the row each one says it of. A file that starts to
 *  say `restarting` must be added here, so its row is read below. */
const RESTARTING_PRODUCERS: Record<string, string> = {
  'src/main/services/service-supervisor.ts': 'hooks', // the hooks gateway, started again after its process ended
  'src/main/logging/log-supervisor.ts': 'logging', // Transcripts, after its process ended or a press of Restart
  'src/main/tokenomics/tk-supervisor.ts': 'tokenomics', // Tokenomics, after its process ended
  'src/main/services/service-registry.ts': 'mcp', // the MCP server, while its Relaunch starts it again inside the app
}

describe('every row that can be restarting carries the moving edge, under its own word', () => {
  let unmount: () => void
  afterEach(() => { unmount?.(); vi.clearAllMocks() })

  it('the producers of the state are the four named here, and no other file of main says it', async () => {
    const { readFileSync, readdirSync } = await import('node:fs')
    const { join } = await import('node:path')
    const found: string[] = []
    const walk = (dir: string): void => {
      for (const e of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`
        if (e.isDirectory()) walk(rel)
        else if (/\.(ts|tsx)$/.test(e.name) && /'restarting'/.test(readFileSync(join(process.cwd(), rel), 'utf8'))) found.push(rel)
      }
    }
    walk('src/main')
    expect(found.sort()).toEqual(Object.keys(RESTARTING_PRODUCERS).sort())
  })

  it('each such row: the pill says restarting, the edge is the waiting part\'s line alone, and no other row has one', async () => {
    const { mcpServerRow } = await import('../../../src/main/services/service-registry')
    const rows = Object.values(RESTARTING_PRODUCERS).map((id) =>
      id === 'mcp' ? mcpServerRow({ running: false, port: 0, relaunching: true }) : row(id, 'restarting'))
    expect(rows.map((r) => [r.id, r.state])).toEqual(Object.values(RESTARTING_PRODUCERS).map((id) => [id, 'restarting']))
    for (const r of rows) {
      // the word is the row's state, the same for each: its process is being started again (the MCP server's Relaunch
      // says Relaunching as the press's own word; the row's state under it is restarting)
      expect(serviceState(r), r.id).toEqual({ tone: 'busy', word: 'restarting' })
      mockApi({ capturedAt: 1, services: [r, row('watchdog', 'listening')], log: [] })
      const p = await renderPanel()
      const el = rowOf(p.container, r.id)
      expect(el.querySelector('.svc-st')?.textContent, r.id).toBe('restarting')
      const line = el.querySelector('[data-testid="services-restart-wait"]') as HTMLElement
      expect(line, r.id).toBeTruthy()
      expect(line.getAttribute('data-wait-form'), r.id).toBe('edge')
      expect(line.querySelector('.wt-light'), r.id).not.toBeNull()
      expect(line.querySelector('output'), `${r.id}: the pill is the word, the line has none of its own`).toBeNull()
      expect(rowOf(p.container, 'watchdog').querySelector('[data-testid="services-restart-wait"]')).toBeNull()
      p.unmount()
    }
    unmount = () => {}
  })
})

// ── Every reader of ServiceState lists every state (plan PR 4 step 4) ────────────────────────────────────────────────

describe('each reader of ServiceState is exhaustive, so typecheck finds a reader a new state would miss', () => {
  const read = async (file: string): Promise<string> => (await import('node:fs')).readFileSync((await import('node:path')).join(process.cwd(), file), 'utf8').replace(/\r\n/g, '\n')
  const states = async (): Promise<string[]> => {
    const src = await read('src/shared/service-health.ts')
    const decl = /export type ServiceState =([^]*?)\n(?!\s*\|)/.exec(src)![1]
    return [...decl.matchAll(/'([a-z-]+)'/g)].map((m) => m[1])
  }
  /** The switch over `s.state` in the named function: its case labels, and whether its default ends in a never check. */
  const switchOf = (src: string, fn: string): { cases: string[]; neverChecked: boolean } => {
    const start = src.indexOf(`export function ${fn}(`)
    expect(start, fn).toBeGreaterThan(-1)
    const from = src.indexOf('switch (s.state) {', start)
    const end = src.indexOf('\n}\n', from)
    const body = src.slice(from, end)
    const deflt = body.slice(body.indexOf('default:'))
    return { cases: [...body.matchAll(/case '([a-z-]+)':/g)].map((m) => m[1]), neverChecked: /:\s*never\s*=\s*s\.state/.test(deflt) }
  }

  it('the Services pill (servicesModel.ts serviceState) and the title bar (services-reading.ts worstService)', async () => {
    const all = (await states()).sort()
    expect(all).toContain('not-answering')
    for (const [file, fn] of [['src/renderer/components/services/servicesModel.ts', 'serviceState'], ['src/renderer/lib/services-reading.ts', 'worstService']] as const) {
      const sw = switchOf(await read(file), fn)
      expect([...new Set(sw.cases)].sort(), `${fn}: a case for every state`).toEqual(all)
      expect(sw.neverChecked, `${fn}: its default ends in a never check`).toBe(true)
    }
  })
})
