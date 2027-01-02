/**
 * session:offerStanding (2.1.3-beta.43, WAIT42 PR 8, #825): whether each saved session its machine keeps is still held there, for the Resume
 * sessions window.
 *
 * What it must catch:
 *   - an argument taken (the window naming ids or machines): one is refused;
 *   - a caller that is not the app's own window's main frame answered;
 *   - an id or a machine not from main's saved file, or a tab its machine does not keep (keptOnMachine) asked about;
 *   - more than one look a machine, or a second look beside one already in flight (the start's own look is joined): the list execs are counted;
 *   - an answer that says more than held, ended or no-answer, or anything but the answers and whether all are in;
 *   - a session that was not reached said to have ended; a machine that answered said not to have.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { IPC } from '../../../src/shared/ipc-channels'
import { doors } from '../../helpers/fake-splash-electron'
import { mainIndexSource, notAppMainFrameEvents } from '../../helpers/app-window-events'
import { remoteHelperLiveness, setRemoteHelperDeps, listingOfMachine } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { createOfferStanding, OFFER_RETRY_MS, type OfferStandingSources } from '../../../src/main/remote-helper/offer-standing'
import { registerOfferStandingHandlers } from '../../../src/main/ipc/offer-standing-handlers'
import type { RemoteMachines, RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { OfferStandingReply } from '../../../src/shared/offer-standing'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, type FakeAnswer } from './fake-ssh'

vi.mock('electron', async () => (await import('../../helpers/fake-splash-electron')).electronFake)

const SHA = 'a'.repeat(64)
const INSTALL = 'f'.repeat(32)
const machine = (did: string, host: string): RemoteMachineRecord => ({
  did, host, port: 22, user: 'dev', label: host, addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
})
const RIDGE = machine('1'.repeat(32), 'ridge.lan')
const HARBOR = machine('2'.repeat(32), 'harbor.lan')
const MACHINES = [RIDGE, HARBOR]

let ssh: FakeSsh
let answers: Record<string, FakeAnswer>
let store = ''

const tab = (id: string, m: RemoteMachineRecord | null, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, label: id, sessionType: m ? 'ssh' : 'local', provider: 'claude', color: '#89B4FA', workingDirectory: '~',
  ...(m ? { remoteVia: 'helper', remoteDid: m.did, sshConfig: { host: m.host, port: 22, username: 'dev', remotePath: '~', detachable: true } } : {}),
  ...over,
})
/** A machine's list holding the sessions of these tabs, each a holder's record kept until it is ended with its program launched. */
const listOf = (ids: string[]): FakeAnswer => {
  const sessions = ids.map((id) => {
    const sid = remoteSessionId(id)
    return { ...new FakeHolder(sid, 'tab', store).record(), endpoint: `/tmp/aicc-1000/${sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended', child: 'running' }
  })
  return { stdout: `AICC-HASH x ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
}
const SILENT: FakeAnswer = { code: 255, stderr: 'ssh: connect to host harbor.lan port 22: Connection timed out\r\n' }

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-offer-'))
  doors.reset()
  answers = { 'ridge.lan': listOf(['a', 'b']), 'harbor.lan': SILENT }
  ssh = new FakeSsh({
    answer: (c) => {
      const host = c.args.includes('harbor.lan') ? 'harbor.lan' : 'ridge.lan'
      const a = answers[host]
      return a.stdout ? { ...a, stdout: a.stdout.replace('AICC-HASH x ', `AICC-HASH ${c.values[0]} `) } : a
    },
  })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: {
      findByTarget: (t: { host: string }) => MACHINES.find((m) => m.host === t.host),
      get: (did: string) => MACHINES.find((m) => m.did === did),
      list: () => MACHINES,
      installId: () => INSTALL,
    } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    signals: { toolsServed: () => true, status: () => {}, event: () => {}, serve: () => true, ended: () => {}, account: () => {}, started: () => {} },
  })
})
afterEach(() => { setRemoteHelperDeps(null); fs.rmSync(store, { recursive: true, force: true }) })

let savedState: { sessions: unknown[] } | null = null
let time = 1_000
const sources = (over: Partial<OfferStandingSources> = {}): OfferStandingSources => ({
  saved: () => savedState, listing: listingOfMachine, sidOf: remoteSessionId, now: () => time, ...over,
})
const lists = (): number => ssh.scripts().filter((s) => s === 'list').length
/** Ask until every machine has answered. */
async function all(read: () => OfferStandingReply | null): Promise<OfferStandingReply> {
  for (let i = 0; i < 200; i++) {
    const r = read()
    if (r?.done) return r
    await new Promise((res) => setTimeout(res, 5))
  }
  throw new Error('never done')
}

beforeEach(() => {
  time = 1_000
  savedState = { sessions: [tab('a', RIDGE), tab('b', RIDGE), tab('gone', RIDGE), tab('h', HARBOR)] }
})

describe('the answer', () => {
  it('held, ended or no-answer a session, and whether every machine has answered: nothing else', async () => {
    const read = createOfferStanding(sources())
    const first = read()!
    expect(Object.keys(first).sort()).toEqual(['answers', 'done'])
    expect(first).toEqual({ answers: {}, done: false })
    const r = await all(read)
    expect(r).toEqual({ answers: { a: 'held', b: 'held', gone: 'ended', h: 'no-answer' }, done: true })
  })

  it('asks only of a tab its machine keeps, from the saved file', async () => {
    savedState = {
      sessions: [
        tab('local', null), tab('shell', RIDGE, { shellOnly: true }), tab('plain', RIDGE, { sshConfig: { host: 'ridge.lan', port: 22, username: 'dev', remotePath: '~', detachable: false } }),
        tab('nodid', RIDGE, { remoteDid: 'nope' }), tab('nomark', RIDGE, { remoteVia: undefined }), null, 'x',
      ],
    }
    const read = createOfferStanding(sources())
    expect(read(), 'nothing offered is refused').toBeNull()
    expect(lists()).toBe(0)
  })

  it('a machine this app has not added says nothing; a saved file that does not read asks nothing', async () => {
    savedState = { sessions: [tab('z', machine('9'.repeat(32), 'other.lan'))] }
    expect(await all(createOfferStanding(sources()))).toEqual({ answers: {}, done: true })
    const broken = createOfferStanding(sources({ saved: () => { throw new Error('session-state.json did not parse') } }))
    expect(broken()).toBeNull()
    expect(lists()).toBe(0)
  })

  it('a machine that answered and did not run its helper says nothing of its sessions: never ended, never silent', async () => {
    answers['ridge.lan'] = { stdout: 'not the helper\n', code: 1 }
    savedState = { sessions: [tab('a', RIDGE)] }
    expect(await all(createOfferStanding(sources()))).toEqual({ answers: {}, done: true })
  })
})

describe('one look a machine', () => {
  it('asked again and again, each machine is listed once', async () => {
    const read = createOfferStanding(sources())
    await all(read)
    for (let i = 0; i < 20; i++) read()
    expect(lists()).toBe(2)
  })

  it('joins a look already in flight (the start\'s own), so no second ssh is made beside it', async () => {
    savedState = { sessions: [tab('a', RIDGE)] }
    const starts = remoteHelperLiveness({ host: 'ridge.lan', port: 22, username: 'dev' }, ['a'])
    const read = createOfferStanding(sources())
    const r = await all(read)
    await starts
    expect(r.answers).toEqual({ a: 'held' })
    expect(lists()).toBe(1)
  })

  it('a machine that did not answer is asked again only after a minute; one that did is never asked again', async () => {
    savedState = { sessions: [tab('a', RIDGE), tab('h', HARBOR)] }
    const listing = vi.fn(listingOfMachine)
    const read = createOfferStanding(sources({ listing }))
    await all(read)
    time += OFFER_RETRY_MS - 1
    expect(read()!.done).toBe(true)
    expect(listing.mock.calls.map((c) => c[0])).toEqual([RIDGE.did, HARBOR.did])
    time += 1
    expect(read()!.done).toBe(false)
    await all(read)
    time += 10 * OFFER_RETRY_MS
    read()
    expect(listing.mock.calls.map((c) => c[0]).filter((d) => d === RIDGE.did)).toHaveLength(1)
    expect(listing.mock.calls.map((c) => c[0]).filter((d) => d === HARBOR.did).length).toBeGreaterThanOrEqual(2)
  })
})

describe('a machine that answered and refused', () => {
  const REFUSALS: ReadonlyArray<readonly [string, string]> = [
    ['the sign-in', 'dev@ridge.lan: Permission denied (publickey,password).\r\n'],
    ['the host key', 'Host key verification failed.\r\n'],
    ['the connection', 'ssh: connect to host ridge.lan port 22: Connection refused\r\n'],
  ]
  for (const [what, stderr] of REFUSALS) {
    it(`refusing ${what} is final until the app starts again, while the silent one beside it is looked at each minute`, async () => {
      answers['ridge.lan'] = { code: 255, stderr }
      savedState = { sessions: [tab('a', RIDGE), tab('h', HARBOR)] }
      const listing = vi.fn(listingOfMachine)
      const read = createOfferStanding(sources({ listing }))
      expect((await all(read)).answers).toEqual({ h: 'no-answer' })
      for (let minute = 0; minute < 5; minute++) {
        time += OFFER_RETRY_MS
        read()
        await all(read)
      }
      const looks = (did: string): number => listing.mock.calls.filter((c) => c[0] === did).length
      expect(looks(RIDGE.did), 'a refusal is not tried again: a server may ban after failed sign-ins').toBe(1)
      expect(looks(HARBOR.did)).toBe(6)
    })
  }
})

describe('session:offerStanding', () => {
  const webContents = { mainFrame: { name: 'main-frame' }, isDestroyed: () => false }
  const appWindow = { webContents, isDestroyed: () => false }
  const fromApp = { sender: webContents, senderFrame: webContents.mainFrame }
  const invoke = (event: unknown, ...args: unknown[]): unknown => doors.handle.get(IPC.SESSION_OFFER_STANDING)!(event, ...args)

  beforeEach(() => { registerOfferStandingHandlers(() => appWindow as never, sources()) })

  it('is named session:offerStanding and answers the app window', () => {
    expect(IPC.SESSION_OFFER_STANDING).toBe('session:offerStanding')
    expect(invoke(fromApp)).toEqual({ answers: {}, done: false })
  })

  it('takes no argument: one given is refused, and nothing is asked', () => {
    expect(invoke(fromApp, ['a'])).toBeNull()
    expect(invoke(fromApp, undefined)).toBeNull()
    expect(lists()).toBe(0)
  })

  it('refuses every sender that is not the app window\'s main frame', () => {
    for (const [name, event] of notAppMainFrameEvents(webContents)) expect(invoke(event), name).toBeNull()
    expect(lists()).toBe(0)
  })

  it('is wired in index.ts to the app\'s own window', () => {
    expect(mainIndexSource()).toMatch(/registerOfferStandingHandlers\(\(\) => mainWindow\)/)
  })

  it('the preload asks it with no argument', () => {
    const preload = fs.readFileSync(path.resolve(__dirname, '../../../src/preload/index.ts'), 'utf8')
    expect(preload).toMatch(/offerStanding: \(\) => ipcRenderer\.invoke\(IPC\.SESSION_OFFER_STANDING\),/)
  })
})
