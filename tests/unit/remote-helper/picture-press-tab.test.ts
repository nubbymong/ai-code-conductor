/**
 * Lane MACP41 (stage 2, issue 813): a helper tab's picture and its paste key, through the real
 * remote driver (src/main/remote-helper/session.ts) and the real helper driver, against a fake
 * holder and a fake ssh. The key is pressed through the press `putPicture` answers with, which is
 * tied to the connection that got `file.stored`:
 *  - on that connection, attached and open, the key is one raw frame at the holder;
 *  - a link cut between `file.stored` and the key: the press says the link changed, and no key
 *    reaches the holder then, nor after the tab has reconnected;
 *  - `file.done` goes from that connection to a holder that offers `picture`, once; an older
 *    holder (no `picture`) is sent none, and a connection that closed sends none.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteHelperPty, remoteLaunchSpec, remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { FakeHolder, type FakeConn } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'mac.lan', port: 22, user: 'dev', label: 'Mac', addedAt: 1,
  os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', shellIsSh: true, claudePath: '/opt/homebrew/bin/claude',
  path: '/opt/homebrew/bin:/usr/bin:/bin', lang: null, helper: { path: 'darwin-arm64/aicc-helper', version: '0.5.0', sha256: SHA, folder: `0.5.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const OLD = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste']
const NEW = [...OLD, 'app', 'picture']
const KEY = '\u001bv'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

let work = ''
beforeEach(() => { work = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-press-')) })
afterEach(() => { if (work) fs.rmSync(work, { recursive: true, force: true }) })

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms))

function tab(id: string, caps: string[]) {
  const holder = new FakeHolder(remoteSessionId(id), id, path.join(work, 'store'))
  holder.caps = caps
  const links: FakeConn[] = []
  const ssh = new FakeSsh({
    answer: (c) => {
      const n = c.values[0]
      const record = { ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record)}\n` }
      return { stdout: result(n, {}) }
    },
    bridge: () => {
      if (holder.ended) return null
      const end = holder.connect()
      links.push([...holder.conns].at(-1)!)
      return end
    },
  })
  const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const pty = new RemoteHelperPty({ appPtyId: id, machine: MACHINE, installId: 'f'.repeat(32), runner: ssh, spec, log: () => {} })
  return { holder, links, pty }
}
const typed = (h: FakeHolder) => h.input.filter((b) => b.toString('utf8') === KEY)

describe('the key goes through the press of the picture just stored', () => {
  it('on the connection that got file.stored: one raw frame at the holder, once; the press is used up', async () => {
    const t = tab('press-ok', NEW)
    await until('attached', () => t.holder.attached !== null)
    const stored = await t.pty.putPicture(PNG, 'png')
    await expect(stored.press.press(KEY)).resolves.toBe('sent')
    await until('the key', () => typed(t.holder).length === 1)
    await expect(stored.press.press(KEY)).resolves.toBe('expired')
    await tick(40)
    expect(typed(t.holder)).toHaveLength(1)
    t.pty.kill()
    await t.pty.ended
  })

  it('a link cut between file.stored and the key, seen by the app: no key, then or after the tab reconnects', async () => {
    const t = tab('press-cut', NEW)
    await until('attached', () => t.holder.attached !== null)
    const stored = await t.pty.putPicture(PNG, 'png')
    t.holder.attached!.close()
    await until('the tab to attach again', () => t.holder.attaches >= 2)
    await expect(stored.press.press(KEY)).resolves.toBe('link-changed')
    await tick(80)
    expect(typed(t.holder)).toEqual([])
    t.pty.kill()
    await t.pty.ended
  })

  it('a link cut just before the app has seen it: the key is not on the next connection either, whatever the press says', async () => {
    const t = tab('press-cut-early', NEW)
    await until('attached', () => t.holder.attached !== null)
    const stored = await t.pty.putPicture(PNG, 'png')
    t.holder.attached!.close()
    void stored.press.press(KEY)
    await until('the tab to attach again', () => t.holder.attaches >= 2)
    await tick(120)
    expect(typed(t.holder)).toEqual([])
    t.pty.kill()
    await t.pty.ended
  })
})

// Review of stage 2, finding 4(c): the rule "the same connection, attached, and the program not ended" (HelperPty's
// `current`) had no test of its own. A program that has ended is not a session to paste into, though its connection is
// still open for the few moments the holder takes to hear the app end it (and for as long as a slow link keeps a pong).
describe('the program has ended: the key is not written, though the connection is still open', () => {
  it('a press made once the exit is seen says the link changed, and writes nothing', async () => {
    const t = tab('press-exited', NEW)
    await until('attached', () => t.holder.attached !== null)
    const stored = await t.pty.putPicture(PNG, 'png')
    // The press is made inside the exit event itself: the app has seen the program end, and has not yet closed the connection.
    let said: Promise<string> | undefined
    t.pty.onExit(() => { said = stored.press.press(KEY) })
    t.holder.exitChild(0)
    await until('the exit', () => said !== undefined)
    await expect(said).resolves.toBe('link-changed')
    await tick(80)
    expect(typed(t.holder)).toEqual([])
    t.pty.kill()
    await t.pty.ended
  })

  it('a key waiting behind a ping when the program ends is not written when the pong comes', async () => {
    const t = tab('press-exited-waiting', NEW)
    await until('attached', () => t.holder.attached !== null)
    const stored = await t.pty.putPicture(PNG, 'png')
    // A window of typed input whose ping is left unanswered; the key waits behind it.
    t.holder.answerPing = false
    for (let i = 0; i < 16; i++) t.pty.write('a')
    await until('the ping', () => t.holder.requests.some((m) => m.t === 'ping'))
    const said = stored.press.press(KEY)
    await tick(40)
    // The program ends, and in the same breath the pong arrives: the app reads the exit first, then the pong that would let the key out.
    const ping = t.holder.requests.filter((m) => m.t === 'ping').at(-1)!
    const link = t.holder.attached!
    link.sendJson({ t: 'term.exit', code: 0 })
    link.sendJson({ t: 'pong', re: ping.id })
    await expect(said).resolves.toBe('link-changed')
    await tick(80)
    expect(typed(t.holder)).toEqual([])
    t.pty.kill()
    await t.pty.ended
  })
})

describe('file.done: from the connection that sent the picture, to a holder that offers picture', () => {
  it('goes once, naming the put', async () => {
    const t = tab('done-new', NEW)
    await until('attached', () => t.holder.attached !== null)
    const stored = await t.pty.putPicture(PNG, 'png')
    stored.press.done()
    stored.press.done()
    await until('file.done', () => t.holder.pictureDone.length >= 1)
    await tick(40)
    expect(t.holder.pictureDone).toHaveLength(1)
    expect(t.holder.requests.find((m) => m.t === 'file.done')).toEqual({ t: 'file.done', put: t.holder.requests.find((m) => m.t === 'file.put')!.id })
    t.pty.kill()
    await t.pty.ended
  })

  it('an older holder, with no picture: the key still goes through the press, and none is sent', async () => {
    const t = tab('done-old', OLD)
    await until('attached', () => t.holder.attached !== null)
    const stored = await t.pty.putPicture(PNG, 'png')
    await expect(stored.press.press(KEY)).resolves.toBe('sent')
    await until('the key', () => typed(t.holder).length === 1)
    stored.press.done()
    await tick(60)
    expect(t.holder.requests.filter((m) => m.t === 'file.done')).toEqual([])
    t.pty.kill()
    await t.pty.ended
  })

  it('after the link closed: none is sent (the holder\'s 30 s ends the turn)', async () => {
    const t = tab('done-closed', NEW)
    await until('attached', () => t.holder.attached !== null)
    const stored = await t.pty.putPicture(PNG, 'png')
    t.holder.attached!.close()
    await tick(40)
    stored.press.done()
    await tick(60)
    expect(t.holder.pictureDone).toEqual([])
    t.pty.kill()
    await t.pty.ended
  })
})
