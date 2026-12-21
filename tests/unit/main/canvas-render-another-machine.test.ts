/**
 * 2.1.3-beta.42 (lane PARI42, PR 7, D20): canvas_render of a FILE from a session on another machine is refused with the way that works.
 *
 * The app reads `htmlPath` from this computer's folders only, confined to the roots registered for the session. A session on another
 * machine wrote its file on THAT machine, where the app cannot read it, so the call could only fail, in words about "registered
 * folders" that told the agent to write the page into a folder it had already written it in. And the tool's own text still said
 * "write a complete HTML document to a file INSIDE this session's project folder, then pass its absolute path as htmlPath", so the
 * agent was led to the call that fails. Now:
 *
 *  - the tool's own text, for a session on another machine, says first that this session sends the page itself as `html`, and
 *    never tells it to pass a path; the two parameters say the same;
 *  - a call that names `htmlPath` anyway (a model that did not read the text) is refused before anything is read, in words that
 *    name the way that works; the page sent as `html` renders as ever;
 *  - a built directory (uat) is refused the same way: the tool's own text says it is not available to such a session yet (D43), so a call
 *    that names one is refused before anything is rendered, in words that say the page goes as html;
 *  - for a session on this computer nothing changes: the text is byte for byte what it was, the file is read, the roots refusal is
 *    unchanged;
 *  - the answer to "is this session on another machine" is main's own record (fail closed: a lookup that throws counts as another
 *    machine, as the rest of the tool list does), never the model's word.
 *
 * Red before the change: the dependency did not exist, the text was one for both, and a path was handed to the reader.
 */
import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { registerCanvasTools, runCanvasRender, type CanvasToolDeps } from '../../../src/main/canvas-mcp-tool'
import { REMOTE_TOOLS } from '../../../src/main/remote-helper/remote-tools'
import type { CanvasState } from '../../../src/shared/canvas'

const STATE: CanvasState = { canvasId: 'canvas-abc', sessionId: 'sess-remote', activeVersionId: 'v1', versions: [{ id: 'v1', mode: 'design', createdAt: '2026-08-11T00:00:00Z', source: { mode: 'design', entry: 'index.html' } }] }

function deps(over: Partial<CanvasToolDeps> = {}): CanvasToolDeps & { read: ReturnType<typeof vi.fn>; render: ReturnType<typeof vi.fn> } {
  const read = vi.fn(() => Buffer.from('<html><body>ok</body></html>'))
  const render = vi.fn(() => ({ canvasId: 'canvas-abc', versionId: 'v2' }))
  return {
    getCanvasState: () => STATE,
    requestSnapshot: async () => { throw new Error('not here') },
    renderVersion: render as never,
    getReviewPayload: () => { throw new Error('unknown review') },
    readAttachment: () => { throw new Error('no attachments') },
    readDesignFile: read as never,
    markAddressed: () => ({ addressed: [], skipped: [], refused: [] }),
    closeByAgent: () => ({ closed: [], skipped: [], reviewClosed: false }),
    getReviewCounts: () => null,
    canvasRootsForSession: () => ({ project: '/home/dev/proj', worktree: null, worktreePending: false }),
    ...over,
    read, render,
  } as never
}

const PATH = '/home/dev/proj/mock.html'
const HTML = '<html><body>the page</body></html>'

describe('D20: a file render from a session on another machine', () => {
  for (const mode of ['design', 'plan'] as const) {
    it(`${mode}: htmlPath is refused before anything is read, and the refusal says to send the page as html`, async () => {
      const d = deps({ onAnotherMachine: () => true })
      const out = await runCanvasRender({ mode, htmlPath: PATH, title: 'A screen' }, 'sess-remote', d)
      expect(out.isError).toBe(true)
      expect(out.text).toContain('`html`')
      expect(out.text).toContain('another machine')
      expect(out.text).toContain('`htmlPath`')
      // The words about registered folders told it to write the file where it already was: they are not said.
      expect(out.text).not.toMatch(/outside|registered|project folder|scratch|temp directory/i)
      expect(out.text).not.toContain(PATH)
      expect(d.read).not.toHaveBeenCalled()
      expect(d.render).not.toHaveBeenCalled()
    })

    it(`${mode}: the page sent as html renders as for any session`, async () => {
      const d = deps({ onAnotherMachine: () => true })
      const out = await runCanvasRender({ mode, html: HTML, title: 'A screen' }, 'sess-remote', d)
      expect(out.isError).toBe(false)
      expect(d.render).toHaveBeenCalledTimes(1)
      expect(d.read).not.toHaveBeenCalled()
    })
  }

  it('a call that names both is refused for the path, not asked to choose', async () => {
    const d = deps({ onAnotherMachine: () => true })
    const out = await runCanvasRender({ mode: 'design', htmlPath: PATH, html: HTML }, 'sess-remote', d)
    expect(out.isError).toBe(true)
    expect(out.text).toContain('another machine')
    expect(d.render).not.toHaveBeenCalled()
  })

  // The tool's own text for such a session says that a built directory (uat) is not available to it yet (D43), so the call is refused in
  // the same words rather than reaching the roots check.
  it('uat: a built directory is refused before anything is rendered, and the refusal says the page goes as html', async () => {
    const d = deps({ onAnotherMachine: () => true })
    const out = await runCanvasRender({ mode: 'uat', distRoot: '/home/dev/proj/dist', title: 'A build' }, 'sess-remote', d)
    expect(out.isError).toBe(true)
    expect(out.text).toContain('another machine')
    expect(out.text).toContain('`uat`')
    expect(out.text).toContain('`html`')
    expect(out.text).not.toContain('/home/dev/proj/dist')
    expect(d.render).not.toHaveBeenCalled()
    // A record that cannot be read counts as another machine, as for a path.
    const broken = deps({ onAnotherMachine: () => { throw new Error('no record') } })
    const refused = await runCanvasRender({ mode: 'uat', distRoot: '/home/dev/proj/dist' }, 'sess-bound', broken)
    expect(refused.isError).toBe(true)
    expect(refused.text).toContain('another machine')
    expect(broken.render).not.toHaveBeenCalled()
  })

  it('uat: a session on this computer is not refused for where it runs', async () => {
    for (const onAnotherMachine of [undefined, () => false]) {
      const d = deps({ ...(onAnotherMachine ? { onAnotherMachine } : {}) })
      const out = await runCanvasRender({ mode: 'uat', distRoot: '/home/dev/proj/dist', title: 'A build' }, 'sess-local', d)
      expect(out.text).not.toContain('another machine')
      expect(d.render).toHaveBeenCalledTimes(1)
    }
  })

  it('the question is asked of main\'s record with the bound session, and a record that cannot be read counts as another machine', async () => {
    const asked: string[] = []
    const d = deps({ onAnotherMachine: (sid) => { asked.push(sid); return false } })
    await runCanvasRender({ mode: 'design', htmlPath: PATH }, 'sess-bound', d)
    expect(asked).toEqual(['sess-bound'])
    const broken = deps({ onAnotherMachine: () => { throw new Error('no record') } })
    const out = await runCanvasRender({ mode: 'design', htmlPath: PATH }, 'sess-bound', broken)
    expect(out.isError).toBe(true)
    expect(out.text).toContain('another machine')
    expect(broken.read).not.toHaveBeenCalled()
  })

  it('a session on this computer: the file is read and rendered, and a refusal is the roots refusal, unchanged', async () => {
    for (const onAnotherMachine of [undefined, () => false]) {
      const d = deps({ ...(onAnotherMachine ? { onAnotherMachine } : {}) })
      const out = await runCanvasRender({ mode: 'design', htmlPath: PATH, title: 'A screen' }, 'sess-local', d)
      expect(out.isError).toBe(false)
      expect(d.read).toHaveBeenCalledWith(PATH, 'sess-local')
      const outside = deps({ ...(onAnotherMachine ? { onAnotherMachine } : {}), readDesignFile: () => { throw new Error('not inside a registered canvas root') } })
      const refused = await runCanvasRender({ mode: 'design', htmlPath: '/elsewhere/x.html' }, 'sess-local', outside)
      expect(refused.isError).toBe(true)
      expect(refused.text).toContain('outside the folders this session can read from')
      expect(refused.text).not.toContain('another machine')
    }
  })
})

interface Registered { description: string; shape: Record<string, { description?: string }>; handler: (a: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }> }

function register(onAnotherMachine: CanvasToolDeps['onAnotherMachine'], bound: string | null = 'sess-remote'): { tools: Record<string, Registered>; d: ReturnType<typeof deps> } {
  const tools: Record<string, Registered> = {}
  const server = { tool: (name: string, description: string, shape: Registered['shape'], handler: Registered['handler']) => { tools[name] = { description, shape, handler } } }
  const d = deps(onAnotherMachine ? { onAnotherMachine } : {})
  registerCanvasTools(server, z, () => bound, d)
  return { tools, d }
}

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')

describe('D20: the tool\'s own text', () => {
  it('for a session on another machine it says first to send the page as html, and never tells it to pass a path', () => {
    const { tools } = register(() => true)
    const t = tools.canvas_render
    expect(t.description.startsWith('This session runs on another machine')).toBe(true)
    expect(t.description.slice(0, 260)).toContain('`html`')
    expect(t.description).not.toMatch(/INSIDE this session|then pass its absolute path|Every mode reads only from this session/)
    expect(t.description).toContain('canvas_snapshot')
    expect(t.description).toContain('ready: true')
    // The two parameters say the same.
    const dHtmlPath = (t.shape.htmlPath as { description?: string }).description ?? ''
    const dHtml = (t.shape.html as { description?: string }).description ?? ''
    expect(dHtmlPath).toMatch(/refused/i)
    expect(dHtmlPath).toContain('html')
    expect(dHtml).not.toMatch(/prefer htmlPath|fallback/i)
    expect(dHtml).toContain('complete HTML document')
  })

  it('for a session on this computer it is byte for byte what it was', () => {
    for (const onAnotherMachine of [undefined, () => false] as const) {
      const { tools } = register(onAnotherMachine)
      const t = tools.canvas_render
      expect(t.description).toHaveLength(1348)
      expect(sha(t.description)).toBe('92aca4e87c9f58a848d22daa4b18a1bdd7dda1ef801db71bb9dc47e0ff04cfa0')
      expect(sha((t.shape.htmlPath as { description?: string }).description ?? '')).toBe('0ff3581683f15c35f5e881cb9900e1e2298d70b95890d064a4c3be69a2ea576d')
      expect(sha((t.shape.html as { description?: string }).description ?? '')).toBe('8ae1ee511ddb2700680ada4ccd1cb8f27ce3a820bd8f761ed68a7d54b8fb2a58')
    }
  })

  it('a connection with no bound session gets the text for this computer, and the call is refused for want of a session', async () => {
    const { tools } = register(() => true, null)
    expect(sha(tools.canvas_render.description)).toBe('92aca4e87c9f58a848d22daa4b18a1bdd7dda1ef801db71bb9dc47e0ff04cfa0')
    const reply = await tools.canvas_render.handler({ mode: 'design', htmlPath: PATH })
    expect(reply.isError).toBe(true)
    expect(reply.content[0].text).toContain('no bound Conductor session')
  })

  it('the registered tool refuses a path from the bound session on another machine, and renders html', async () => {
    const { tools, d } = register(() => true)
    const refused = await tools.canvas_render.handler({ mode: 'design', htmlPath: PATH, cccSessionId: 'sess-someone-else' })
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toContain('`html`')
    expect(d.read).not.toHaveBeenCalled()
    const ok = await tools.canvas_render.handler({ mode: 'design', html: HTML, title: 'A screen' })
    expect(ok.isError).toBeFalsy()
    expect(d.render).toHaveBeenCalledTimes(1)
  })

  it('the list of tools served to a session on another machine says the same: html, and htmlPath refused', () => {
    const row = REMOTE_TOOLS.find((r) => r.name === 'canvas_render')
    expect(row?.servedToRemote).toBe(true)
    expect(row?.args).toMatch(/\bhtml\b/)
    expect(row?.args).toMatch(/htmlPath/)
    expect(row?.args).toMatch(/refused/i)
    expect(row?.args).not.toMatch(/htmlPath inside the bound session/)
  })
})
