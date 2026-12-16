/**
 * [host] TK1 (2.1.3-beta.39): the performance harness reads a page opening.
 *
 * `node cdp-sample.cjs page <view> <selector> <out.json>` clicks the rail's
 * button for a page, waits for one part of the page to be on screen, and
 * reads the renderer's metrics and the Services rows before and after, so a
 * run on the VM can say what opening the Tokenomics page costs and what the
 * app does while it is closed. These cases drive the function with a stand-in
 * CDP session: nothing is started or connected to, and nothing is written.
 *
 * LG1 (2.1.3-beta.39): `--press <selector>` presses another element than the rail's
 * button, so a session's Logs pane can be timed from its Logs button (the view is
 * then the one the part is in, sessions).
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'cdp-sample.cjs'))
type Rec = Record<string, any>
const Cs = req('./cdp-sample.cjs') as {
  pageOpen: (view: string, selector: string, o: { timeoutSec?: number; press?: string }, p: number, ops: { open: () => Promise<unknown> }) => Promise<Rec>
}

/** A stand-in CDP session on the page: what is sent to it, and what an evaluation answers. */
function session(answer: (expression: string) => unknown) {
  const sent: Array<{ method: string; params: Rec }> = []
  let closed = false
  const cdp = {
    send: async (method: string, params: Rec = {}) => {
      if (closed) throw new Error('CDP: connection closed')
      sent.push({ method, params })
      if (method === 'Runtime.evaluate') return { result: { value: answer(String(params.expression)) } }
      if (method === 'Performance.getMetrics') return { metrics: [{ name: 'TaskDuration', value: sent.length }] }
      return {}
    },
    close: () => { closed = true; sent.push({ method: 'close', params: {} }) },
  }
  return { cdp, sent }
}
const evaluations = (s: { sent: Array<{ method: string; params: Rec }> }): string[] => s.sent.filter((m) => m.method === 'Runtime.evaluate').map((m) => String(m.params.expression))

describe('opening a page, read over CDP', () => {
  const opened = (s: ReturnType<typeof session>) => ({ open: async () => s.cdp })

  it('reads the metrics, opens the page once, reads again, and closes its session', async () => {
    const s = session((e) => (e.includes('nav-tokenomics') ? { found: true, ms: 412.5 } : { services: [], pty: null, terminals: 0 }))
    const r = await Cs.pageOpen('tokenomics', '[data-testid="tk-rescan"]', { timeoutSec: 5 }, 0, opened(s))
    expect(r).toMatchObject({ kind: 'page-open', view: 'tokenomics', selector: '[data-testid="tk-rescan"]', found: true, ms: 412.5 })
    expect(r.start.metrics).toBeDefined()
    expect(r.end.metrics).toBeDefined()
    const methods = s.sent.map((m) => m.method)
    expect(methods[0]).toBe('Performance.enable')
    expect(methods.filter((m) => m === 'Performance.getMetrics')).toHaveLength(2)
    expect(methods.at(-1)).toBe('close')
    // The page is clicked open once: one evaluation carries the click.
    expect(evaluations(s).filter((e) => e.includes('.click()') && e.includes('nav-tokenomics'))).toHaveLength(1)
  })

  it('takes the selector as data: it is quoted into the page, never joined into its code', async () => {
    const s = session(() => ({ found: false, ms: 5000 }))
    const odd = '[data-x="a\\"); window.__x = 1; (\\""]'
    await Cs.pageOpen('tokenomics', odd, { timeoutSec: 1 }, 0, opened(s))
    const click = evaluations(s).find((e) => e.includes('.click()'))!
    expect(click).toContain(JSON.stringify(odd))
  })

  it('says the part never came up when it did not, and still reads the end', async () => {
    const s = session((e) => (e.includes('.click()') ? { found: false, ms: 5000 } : null))
    const r = await Cs.pageOpen('tokenomics', '#nope', { timeoutSec: 1 }, 0, opened(s))
    expect(r.found).toBe(false)
    expect(r.ms).toBe(5000)
    expect(s.sent.filter((m) => m.method === 'Performance.getMetrics')).toHaveLength(2)
  })

  it('refuses a view that is not a plain page name, and an empty selector, before any session opens', async () => {
    let opens = 0
    const ops = { open: async () => { opens++; return session(() => null).cdp } }
    for (const view of ['', 'Tokenomics', 'a b', '../x', 'a"]; alert(1); ["', 'x'.repeat(40), 'tokenomics\n']) {
      await expect(Cs.pageOpen(view, '#a', {}, 0, ops), JSON.stringify(view)).rejects.toThrow(/view/)
    }
    await expect(Cs.pageOpen('tokenomics', '', {}, 0, ops)).rejects.toThrow(/selector/)
    await expect(Cs.pageOpen('tokenomics', 's'.repeat(300), {}, 0, ops)).rejects.toThrow(/selector/)
    expect(opens).toBe(0)
  })

  describe('--press: what is clicked (LG1)', () => {
    const LOGS_BUTTON = "[data-testid='logs-toggle']"
    const clicks = (s: ReturnType<typeof session>) => evaluations(s).filter((e) => e.includes('.click()'))

    it('is the rail button of the page when nothing else is named', async () => {
      const s = session(() => ({ found: true, ms: 3 }))
      const r = await Cs.pageOpen('logs', "[data-testid='log-slot']", {}, 0, opened(s))
      expect(clicks(s)).toHaveLength(1)
      expect(clicks(s)[0]).toContain(JSON.stringify('[data-tour="nav-logs"]'))
      expect(r.press).toBe('[data-tour="nav-logs"]')
    })

    it('is the element named, clicked once, instead of the rail button', async () => {
      const s = session(() => ({ found: true, ms: 40 }))
      const r = await Cs.pageOpen('sessions', "[data-testid='chat-transcript']", { press: LOGS_BUTTON }, 0, opened(s))
      expect(clicks(s)).toHaveLength(1)
      expect(clicks(s)[0]).toContain(JSON.stringify(LOGS_BUTTON))
      expect(clicks(s)[0]).not.toContain('nav-sessions')
      expect(r).toMatchObject({ kind: 'page-open', view: 'sessions', press: LOGS_BUTTON, found: true, ms: 40 })
    })

    it('is quoted into the page as data, like the selector', async () => {
      const s = session(() => ({ found: false, ms: 1 }))
      const odd = '[data-x="a\\"); window.__x = 1; (\\""]'
      await Cs.pageOpen('sessions', '#a', { press: odd }, 0, opened(s))
      expect(clicks(s)[0]).toContain(JSON.stringify(odd))
    })

    it('is refused when it is not 1 to 200 characters of text, before any session opens', async () => {
      let opens = 0
      const ops = { open: async () => { opens++; return session(() => null).cdp } }
      for (const press of ['', 'p'.repeat(201), 42 as unknown as string, {} as unknown as string]) {
        await expect(Cs.pageOpen('sessions', '#a', { press }, 0, ops), JSON.stringify(press)).rejects.toThrow(/press/)
      }
      expect(opens).toBe(0)
    })
  })

  it('touches no emulation and no focus: it reads and clicks as a person would', async () => {
    const s = session(() => ({ found: true, ms: 1 }))
    await Cs.pageOpen('tokenomics', '#a', {}, 0, opened(s))
    expect(s.sent.filter((m) => m.method.startsWith('Emulation.'))).toEqual([])
  })

  it('closes its session when the page cannot be read', async () => {
    const s = session(() => { throw new Error('page: boom') })
    await expect(Cs.pageOpen('tokenomics', '#a', {}, 0, opened(s))).rejects.toThrow('boom')
    expect(s.sent.at(-1)!.method).toBe('close')
  })
})

describe('the command is written down', () => {
  const cdp = readFileSync(join(PERF, 'cdp-sample.cjs'), 'utf8')
  const readme = readFileSync(join(PERF, 'README.md'), 'utf8')

  it('is in the header, the usage line and the command table of the harness', () => {
    expect(cdp).toMatch(/node cdp-sample\.cjs page <view> <selector> <out\.json>/)
    expect(cdp).toMatch(/page: async \(\) =>/)
    expect(cdp).toMatch(/usage: node cdp-sample\.cjs [^']*page <view> <selector> <out>/)
  })

  it('is in the README, with how to read what the app does while a page is closed', () => {
    expect(readme).toMatch(/cdp-sample\.cjs page <view> <selector> <out\.json>/)
    expect(readme).toMatch(/closed page/i)
  })

  it('--press is in the header, the usage line, the argument parsing and the README (LG1)', () => {
    expect(cdp).toMatch(/page <view> <selector> <out\.json>\s+\[--press <selector>\]/)
    expect(cdp).toMatch(/usage: node cdp-sample\.cjs [^']*page <view> <selector> <out> \[--press <selector>\]/)
    expect(cdp).toMatch(/argv\.indexOf\('--press'\)/)
    expect(readme).toMatch(/--press <selector>/)
    expect(readme).toMatch(/logs-toggle/)
    expect(readme).toMatch(/log-slot/)
  })
})
