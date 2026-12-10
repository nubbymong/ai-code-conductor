// tests/unit/providers/claude/ssh-shim-session-name.test.ts
//
// 2.1.3-beta.34 (lane NS, review finding 3): a /rename in a Claude Code
// session on the usual SSH path renames its tab, as on every other kind of
// tab. The tab's name is handed over at each start (--name); Claude Code
// reports the session's name on its status line (`session_name`) and the
// conversation's id (`session_id`); the two remote status line shims, POSIX
// (SSH_STATUSLINE_SHIM) and Windows (SSH_STATUSLINE_SHIM_WINDOWS), forward
// them as `sessionName` and `conversationId`, by both deliveries (the tunnel
// POST and the legacy OSC sentinel). The status then goes through the same
// ingest every status takes, to the renderer's name pickup.
//
// This runs each shim's REAL source, taken from the setup script that writes
// it to the remote host (the exact bytes the host runs), with `fs`, `http`,
// `https`, `os` and `child_process` replaced by scripted stand-ins, as the
// sibling ssh-shim-account-delivery.test.ts does. Nothing is dialled and no
// live SSH matrix runs (planning #320 lists ssh-shim.ts for its later pass).
import { describe, it, expect, vi, afterAll } from 'vitest'
import { EventEmitter } from 'events'
import * as nodePath from 'path'
import {
  SHIM_NAME_FIELDS_JS, SSH_STATUSLINE_SHIM, SSH_STATUSLINE_SHIM_WINDOWS,
  generateRemoteSetupScript, generateWindowsRemoteSetupScript,
} from '../../../../src/main/providers/claude/ssh-shim'
import { ingestStatusPayload } from '../../../../src/main/conductor-mcp-server'
import { dispatchSSHStatuslineUpdate, startStatuslineWatcher } from '../../../../src/main/statusline-watcher'

// The watcher the contract block starts makes <resources>/status: a temp
// folder of its own here, removed after. Everything else of the module is real.
const h = vi.hoisted(() => ({
  dir: (() => {
    const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path')
    return fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-shim-name-')) as string
  })(),
}))
vi.mock('../../../../src/main/ipc/setup-handlers', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getResourcesDirectory: () => h.dir,
}))
afterAll(() => { try { require('node:fs').rmSync(h.dir, { recursive: true, force: true }) } catch { /* best effort */ } })

const NONCE = 'namenonce123abc'
const TAB = 'sid-ssh'
const STATUS_URL = 'http://127.0.0.1:19333/status?cccSessionId=sid-ssh&token=abc123'
const CONVERSATION = '0f8fad5b-d9cb-469f-a165-70867728950e'
const ROCKET = String.fromCodePoint(0x1f680)

/** The shim's REAL source out of the REAL setup script: the one JSON string
 *  literal the script writes to the shim's path on the remote host. */
function shimSourceFrom(script: string, endMarker: string): string {
  const marker = 'fs.writeFileSync(shimPath,'
  const idx = script.indexOf(marker)
  expect(idx).toBeGreaterThan(-1)
  const rest = script.slice(idx + marker.length)
  const endIdx = rest.indexOf(endMarker)
  expect(endIdx).toBeGreaterThan(-1)
  return (JSON.parse(rest.slice(0, endIdx)) as string).replace(/^#!.*\n/, '')
}

interface Shim {
  label: string
  windows: boolean
  source: () => string
}
const SHIMS: Shim[] = [
  { label: 'the POSIX shim', windows: false, source: () => shimSourceFrom(generateRemoteSetupScript(TAB, null, undefined, NONCE), ",{mode:0o755,flag:'wx'})") },
  { label: 'the Windows shim', windows: true, source: () => shimSourceFrom(generateWindowsRemoteSetupScript(TAB, undefined, NONCE), ",{flag:'wx'})") },
]

interface Run {
  /** Parsed body of every tunnel POST. */
  posts: Array<Record<string, unknown>>
  /** Parsed JSON of every legacy OSC sentinel (`ESC ]9999;CMSTATUS=<json> BEL`) the shim wrote. */
  osc: Array<Record<string, unknown>>
}

/** Run one status line tick: `stdin` is what Claude Code hands its status line command. */
function run(source: string, windows: boolean, stdin: unknown, opts: { tunnel: boolean }): Run {
  const posts: Array<Record<string, unknown>> = []
  const osc: Array<Record<string, unknown>> = []
  const capture = (v: unknown): void => {
    const text = typeof v === 'string' ? v : ''
    const at = text.indexOf('9999;CMSTATUS=')
    if (at >= 0) osc.push(JSON.parse(text.slice(at + '9999;CMSTATUS='.length, text.lastIndexOf('\x07'))))
  }
  const missing = (): never => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) }
  // No account and no credentials: the gather finds nothing, so the shim
  // delivers once, at once.
  const fakeFs = {
    appendFileSync: () => {}, statSync: missing, existsSync: () => false, readFileSync: missing, lstatSync: missing,
    mkdirSync: () => {}, rmSync: () => {}, readlinkSync: missing,
    // The legacy ladder writes the sentinel to a device (/dev/tty, or CONOUT$ on Windows).
    writeFileSync: (_p: string, content?: unknown) => { capture(content) },
  }
  const fakeHttp = {
    request: (_o: unknown, cb: (res: unknown) => void) => {
      const req = {
        on: () => req, write: () => {}, destroy: () => {},
        end: (body?: string) => { if (body) posts.push(JSON.parse(body)); cb({ resume: () => {}, statusCode: 200 }) },
      }
      return req
    },
  }
  const fakeRequire = (name: string): unknown => {
    if (name === 'fs') return fakeFs
    if (name === 'os') return { homedir: () => '/fake-home' }
    if (name === 'path') return nodePath.posix
    if (name === 'http') return fakeHttp
    if (name === 'https') return { request: () => { throw new Error('no usage fetch in this harness') } }
    if (name === 'child_process') return { execFileSync: () => '' }
    throw new Error('ssh-shim-session-name: unexpected require: ' + name)
  }
  const fakeStdin = Object.assign(new EventEmitter(), { setEncoding: () => {} })
  const fakeProcess = {
    env: {} as Record<string, string>,
    pid: 4242,
    argv: opts.tunnel ? ['node', 'shim.js', TAB, STATUS_URL] : ['node', 'shim.js', TAB],
    platform: windows ? 'win32' : 'linux',
    stdin: fakeStdin,
    stdout: { write: () => true },
    stderr: { write: (chunk?: unknown) => { capture(chunk); return true } },
  }
  // eslint-disable-next-line no-new-func -- deliberate: this IS the harness.
  new Function('require', 'process', source)(fakeRequire, fakeProcess)
  fakeStdin.emit('data', JSON.stringify(stdin))
  fakeStdin.emit('end')
  return { posts, osc }
}

const claudeStatus = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  context_window: {}, cost: {}, session_id: CONVERSATION, session_name: 'fix login bug', ...over,
})

describe.each(SHIMS)('$label forwards the session name and the conversation', ({ windows, source }) => {
  // Mutation to prove this can fail: leave ${SHIM_NAME_FIELDS_JS} out of this
  // shim's status object (the sessionName and conversationId keys go with it).
  it('by the tunnel POST: sessionName and conversationId, with the tab\'s own id as sessionId', () => {
    const { posts, osc } = run(source(), windows, claudeStatus(), { tunnel: true })
    expect(posts).toHaveLength(1)
    expect(osc).toEqual([])
    expect(posts[0].sessionName).toBe('fix login bug')
    expect(posts[0].conversationId).toBe(CONVERSATION)
    // The host's conversation id is never the tab's id.
    expect(posts[0].sessionId).toBe(TAB)
  })

  it('by the legacy OSC sentinel, with no tunnel: the same two fields', () => {
    const { posts, osc } = run(source(), windows, claudeStatus(), { tunnel: false })
    expect(posts).toEqual([])
    expect(osc).toHaveLength(1)
    expect(osc[0].sessionName).toBe('fix login bug')
    expect(osc[0].conversationId).toBe(CONVERSATION)
    expect(osc[0].sessionId).toBe(TAB)
  })

  it('a name as Claude Code reports it is forwarded as it is: quotes, an apostrophe, an accent, an emoji', () => {
    const name = `Zo\u00eb's "big" fix ${ROCKET} & $(id)`
    expect(run(source(), windows, claudeStatus({ session_name: name }), { tunnel: true }).posts[0].sessionName).toBe(name)
  })

  // Mutation to prove this can fail: forward `data.session_name` whole, with no cut.
  it('a name longer than 128 characters is cut to its first 128 code points: at most 256 UTF-16 units, inside the watcher\'s bound, and never half an emoji', () => {
    const name = ROCKET.repeat(200)
    const sent = run(source(), windows, claudeStatus({ session_name: name }), { tunnel: true }).posts[0].sessionName as string
    expect(Array.from(sent)).toHaveLength(128)
    expect(sent.length).toBe(256)
    expect(sent).toBe(ROCKET.repeat(128))
  })

  it('no name, an empty one or one that is not a string: no sessionName at all', () => {
    for (const v of [undefined, null, '', 42, true, { name: 'x' }, ['x']]) {
      const { posts } = run(source(), windows, claudeStatus({ session_name: v }), { tunnel: true })
      expect(posts[0], String(JSON.stringify(v))).not.toHaveProperty('sessionName')
    }
  })

  it('no conversation id, an empty one or one that is not a string: no conversationId at all', () => {
    for (const v of [undefined, null, '', 42, { id: CONVERSATION }]) {
      const { posts } = run(source(), windows, claudeStatus({ session_id: v }), { tunnel: true })
      expect(posts[0], String(JSON.stringify(v))).not.toHaveProperty('conversationId')
    }
  })

  it('the rest of the status is as it was: the context, the cost and the tab\'s own id', () => {
    const { posts } = run(source(), windows, claudeStatus({ context_window: { used_percentage: 12 }, cost: { total_cost_usd: 1.5 } }), { tunnel: true })
    expect(posts[0]).toMatchObject({ sessionId: TAB, contextUsedPercent: 12, costUsd: 1.5 })
  })
})

describe('both shims', () => {
  // Mutation to prove this can fail: write a different copy of the fields into one shim.
  it('carry the one snippet, so they cannot drift', () => {
    expect(SSH_STATUSLINE_SHIM).toContain(SHIM_NAME_FIELDS_JS)
    expect(SSH_STATUSLINE_SHIM_WINDOWS).toContain(SHIM_NAME_FIELDS_JS)
  })

  it('stay syntactically valid JS', () => {
    for (const src of [SSH_STATUSLINE_SHIM, SSH_STATUSLINE_SHIM_WINDOWS]) {
      expect(() => new Function(src.replace(/^#![^\n]*\n/, ''))).not.toThrow()
    }
  })
})

describe('what a shim sends reaches the renderer, through the ingest every status takes', () => {
  /** The `statusline:update` payloads the renderer is sent while `go` runs. */
  function sentWhile(go: () => void): Array<Record<string, unknown>> {
    const sent: Array<Record<string, unknown>> = []
    const stop = startStatuslineWatcher(() => ({ isDestroyed: () => false, webContents: { send: (_ch: string, d: Record<string, unknown>) => { sent.push(d) } } }) as never)
    try { go() } finally { stop() }
    return sent
  }

  // Mutation to prove this can fail: make the shape filter drop `sessionName`
  // or `conversationId` (statusline-watcher.ts sanitiseSentinelPayload).
  it.each(SHIMS)('$label, by the tunnel POST (ingestStatusPayload): the name and the conversation arrive for the tab\'s own id', ({ windows, source }) => {
    const { posts } = run(source(), windows, claudeStatus({ session_name: 'renamed there' }), { tunnel: true })
    const sent = sentWhile(() => { expect(ingestStatusPayload('ssh-tab-1', JSON.stringify(posts[0])).status).toBe(204) })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ sessionId: 'ssh-tab-1', sessionName: 'renamed there', conversationId: CONVERSATION })
    // A transcript path is never taken from the host on this path.
    expect(sent[0]).not.toHaveProperty('transcriptPath')
  })

  it.each(SHIMS)('$label, by the legacy OSC sentinel (the call the terminal parser makes): the same', ({ windows, source }) => {
    const { osc } = run(source(), windows, claudeStatus({ session_name: 'renamed there' }), { tunnel: false })
    const sent = sentWhile(() => { dispatchSSHStatuslineUpdate(JSON.stringify({ ...osc[0], sessionId: TAB }), TAB) })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ sessionId: TAB, sessionName: 'renamed there', conversationId: CONVERSATION })
  })

  it('the longest name a shim sends passes the shape filter whole (an uncut 200-emoji name would be dropped, and the rename with it)', () => {
    const { posts } = run(SHIMS[0].source(), false, claudeStatus({ session_name: ROCKET.repeat(200) }), { tunnel: true })
    const sent = sentWhile(() => { ingestStatusPayload('ssh-tab-1', JSON.stringify(posts[0])) })
    expect(sent[0].sessionName).toBe(ROCKET.repeat(128))
    // The same name uncut is longer than the bound on a status string, and is dropped whole.
    const uncut = sentWhile(() => { ingestStatusPayload('ssh-tab-1', JSON.stringify({ ...posts[0], sessionName: ROCKET.repeat(200) })) })
    expect(uncut[0]).not.toHaveProperty('sessionName')
  })
})
