// 2.1.3-beta.40 (OPT40 PR 8, lane HOOK40 PR 1; review finding on promise P8): the pure parts of the CI case's hand-over check. The helper's hook mode
// hands the session's canvas decisions over by printing one JSON object, and Claude Code adds what a UserPromptSubmit hook prints to the
// conversation; a decision counts as handed only when the hook mode says it printed it. The program form (a program and its arguments, no shell)
// is a new route to that print, so the real CLI is run once with a program that prints the same object and the stand-in model is asked whether
// the text reached it (hook-handover-lib.ts; claude-cli-conformance.test.ts). Nothing here starts a CLI or a process: the stand-in model is served
// on a loopback port of this process, and its request is made by this process.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import http from 'node:http'
import { HANDOVER_MARKER, handOverLine, handOverProblems } from './hook-handover-lib'

type Stand = { listen(): Promise<number>; close(): Promise<void> }
const standIn = createRequire(path.join(__dirname, 'x.cjs'))('../../helper/probes/p20-model-stand-in.cjs') as {
  createModelStandIn(o: { onEvent: (e: Record<string, unknown>) => void; watch?: string[] }): Stand
  seenIn: (text: string, watch: unknown) => string[]
}

const request = (port: number, body: unknown): Promise<void> => new Promise((resolve, reject) => {
  const text = JSON.stringify(body)
  const req = http.request({ host: '127.0.0.1', port, path: '/v1/messages', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, (res) => { res.resume(); res.on('end', () => resolve()) })
  req.on('error', reject)
  req.end(text)
})

describe('the line the program prints for a prompt', () => {
  it('is the object the helper prints for a UserPromptSubmit offer: one JSON object, the text as added context, and a line end', () => {
    const line = handOverLine('two decisions waiting')
    expect(line.endsWith('\n')).toBe(true)
    expect(line.slice(0, -1).includes('\n')).toBe(false)
    expect(JSON.parse(line)).toEqual({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'two decisions waiting' } })
  })

  it('keeps the marker whole through the JSON text', () => {
    expect(handOverLine(HANDOVER_MARKER)).toContain(HANDOVER_MARKER)
    expect(/^[A-Za-z0-9-]+$/.test(HANDOVER_MARKER)).toBe(true)
  })
})

describe('what the stand-in model says it saw', () => {
  it('names the watched strings a request body holds, and none for a body that holds none, an empty watch, or a watch that is no list', () => {
    expect(standIn.seenIn('a b marker-1 c', ['marker-1', 'marker-2'])).toEqual(['marker-1'])
    expect(standIn.seenIn('nothing', ['marker-1'])).toEqual([])
    expect(standIn.seenIn('marker-1', [])).toEqual([])
    expect(standIn.seenIn('marker-1', undefined)).toEqual([])
    expect(standIn.seenIn('marker-1', [''])).toEqual([])
    expect(standIn.seenIn('marker-1', [7, null])).toEqual([])
  })

  it('puts it on each request event of its own server when it was given a watch, and adds nothing when it was not', async () => {
    for (const [watch, body, want] of [
      [[HANDOVER_MARKER], { model: 'm', messages: [{ role: 'user', content: `hello ${HANDOVER_MARKER}` }] }, [HANDOVER_MARKER]],
      [[HANDOVER_MARKER], { model: 'm', messages: [{ role: 'user', content: 'hello' }] }, []],
      [undefined, { model: 'm', messages: [{ role: 'user', content: `hello ${HANDOVER_MARKER}` }] }, undefined],
    ] as Array<[string[] | undefined, Record<string, unknown>, string[] | undefined]>) {
      const events: Array<Record<string, unknown>> = []
      const s = standIn.createModelStandIn({ onEvent: (e) => events.push(e), ...(watch ? { watch } : {}) })
      const port = await s.listen()
      try {
        await request(port, body)
      } finally { await s.close() }
      const asked = events.filter((e) => e.ev === 'request')
      expect(asked).toHaveLength(1)
      expect(asked[0].seen).toEqual(want)
      expect('seen' in asked[0]).toBe(want !== undefined)
    }
  })
})

describe('what the CI case judges: did the printed context reach the model', () => {
  const asked = (seen?: string[]): Record<string, unknown> => ({ ev: 'request', id: 1, api: 'anthropic', kind: 'tool', tools: 3, ...(seen ? { seen } : {}) })

  it('has no problem when some request the model got held the marker', () => {
    expect(handOverProblems([asked([]), asked([HANDOVER_MARKER]), { ev: 'tool-call-sent' }], HANDOVER_MARKER)).toEqual([])
  })

  it('names the problem when the model got requests and none held it: the CLI did not hand the program\'s standard output over', () => {
    const p = handOverProblems([asked([]), asked()], HANDOVER_MARKER)
    expect(p).toHaveLength(1)
    expect(p[0]).toContain(HANDOVER_MARKER)
    expect(p[0]).toContain('2 requests')
    expect(p[0]).toContain('did not hand')
  })

  it('names the problem when the model got no request at all', () => {
    expect(handOverProblems([], HANDOVER_MARKER)).toHaveLength(1)
    expect(handOverProblems([{ ev: 'tool-call-sent' }], HANDOVER_MARKER)[0]).toContain('no request')
  })

  it('does not take another marker, a count, or a text that only looks like the marker for it', () => {
    expect(handOverProblems([asked(['p8-handover-other'])], HANDOVER_MARKER)).toHaveLength(1)
    expect(handOverProblems([{ ev: 'request', seen: HANDOVER_MARKER }], HANDOVER_MARKER)).toHaveLength(1)
  })
})
