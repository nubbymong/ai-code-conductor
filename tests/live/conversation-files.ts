/**
 * 2.1.3-beta.44 (capability `conversation`, helper 0.7.0; helper protocol
 * section 15, "The conversation files"): a held session's own conversation
 * files on a real machine, listed and read over the app's own connection. A
 * file that grows, is cut, is replaced, is a link and is another user's.
 *
 * The holder is this check's own (no session files), started by the app's
 * script; its program is /bin/cat; the event that names the file is sent by
 * the helper's own hook mode there. The machine's shell is a POSIX one.
 * Nothing but the folder the check makes is read.
 */
import { expect } from 'vitest'
import { afterHashLine, newNonce, openScriptStream, runScript, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { remoteHelperCommands, remoteSessionId } from '../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { holderLabel } from '../../src/main/remote-helper/scripts'
import { HolderConnection } from '../../src/main/session-helper/connection'
import { readRecord } from '../../src/main/session-helper/protocol'

/** One command on the machine for the check's own steps. */
type Sh = (command: string, input?: Buffer) => { code: number | null; out: string; err: string }

export interface ConversationCheck {
  runner: SshRunner
  target: SshTarget
  /** The machine as its list holds it, its helper installed. */
  rec: RemoteMachineRecord
  installId: string
  sh: Sh
  /** A folder of the run's own on the machine, a plain absolute path. */
  dir: string
  /** True where sudo there runs with no password. */
  sudo: boolean
}

const ID = '0b7c5f1e-6a3d-4c8e-9f21-5d4e3c2b1a00'
const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })

/** Returns the readings: what each step showed. */
export async function checkConversationFiles(c: ConversationCheck): Promise<Record<string, unknown>> {
  expect(c.dir).toMatch(/^\/[A-Za-z0-9._/-]+$/)
  const at = `${c.dir}/conversation`
  const main = `${at}/main.jsonl`
  const run = (command: string): void => {
    const r = c.sh(`${command} && echo STEP-OK`)
    expect(r.out, `${command}: ${r.err}`).toContain('STEP-OK')
  }
  run(`umask 077 && mkdir -p '${at}/other' && printf 'first\\n' > '${main}' && printf 'never read\\n' > '${at}/other/secret.jsonl'`)

  const sid = remoteSessionId('e2e-conversation')
  const own = remoteHelperCommands(c.rec, sid)
  const values = (n: string, ...rest: string[]): string[] => [n, c.rec.did, c.installId, c.rec.helper.folder, c.rec.helper.sha256, ...rest]
  const holdNonce = newNonce()
  const held = await runScript(c.runner, c.target, 'hold', values(holdNonce, sid, holderLabel('e2e-conversation'), 'away'))
  const line = afterHashLine(held.stdout, holdNonce).split(/\r?\n/).find((l) => l.startsWith('{'))
  expect(line, held.stderr).toBeDefined()
  const record = readRecord(JSON.parse(line!), 'unix')!
  const bridgeNonce = newNonce()
  const opened = await openScriptStream(c.runner, c.target, 'bridge', values(bridgeNonce, sid), bridgeNonce, 30_000)
  const readings: Record<string, unknown> = {}
  let conn: HolderConnection | undefined
  try {
    conn = await HolderConnection.open({ record, os: 'unix', checkEndpointFolder: () => null, openStream: async () => opened.stream, helloTimeoutMs: 20_000, replyTimeoutMs: 60_000 })
    const link = conn
    expect([link.hello.caps.slice(-2), link.conversation]).toEqual([['conversation', 'usual-end'], true])
    await link.request({ t: 'term.launch', argv: ['/bin/cat'], cwd: at, env: { PATH: '/usr/bin:/bin' }, cols: 80, rows: 24, conversation: { named: ['transcript_path'] } })
    const event = { hook_event_name: 'SessionStart', session_id: ID, cwd: at, transcript_path: main }
    const sent = c.sh(`'${own.helperPath}' hook --store '${own.store}' --session ${own.sid}`, Buffer.from(JSON.stringify(event)))
    expect(sent.code, sent.err).toBe(0)

    /** The list once it holds `count` entries (an event is taken on its own thread). */
    const listOf = async (count: number) => {
      const until = Date.now() + 20_000
      for (;;) {
        const listing = await link.listConversation()
        if (listing.entries.length === count || Date.now() > until) {
          expect(listing.entries).toHaveLength(count)
          return listing
        }
        await sleep(200)
      }
    }
    const read = async (gen: number, n: number, from: number): Promise<[string, number]> => {
      const got = await link.readConversation({ gen, n, from, max: 1024 })
      return [got.bytes.toString('utf8'), got.size]
    }

    let listing = await listOf(1)
    expect(listing.entries.map((e) => [e.kind, e.size, e.id])).toEqual([['conversation', 6, ID]])
    let n = listing.entries[0].n
    expect(await read(listing.gen, n, 0)).toEqual(['first\n', 6])

    run(`printf 'second\\n' >> '${main}'`)
    expect(await read(listing.gen, n, 6)).toEqual(['second\n', 13])
    readings.grows = 'the new bytes, the new length'

    run(`printf 'fir' > '${main}'`)
    expect(await read(listing.gen, n, 0)).toEqual(['fir', 3])
    expect(await read(listing.gen, n, 13)).toEqual(['', 3])
    readings.cut = 'the shorter file, nothing past its end'

    run(`printf 'another file\\n' > '${at}/other.tmp' && mv -f '${at}/other.tmp' '${main}'`)
    await expect(read(listing.gen, n, 0)).rejects.toMatchObject({ code: 'not-found' })
    listing = await listOf(1)
    expect([listing.entries[0].size, listing.entries[0].n === n]).toEqual([13, false])
    n = listing.entries[0].n
    expect(await read(listing.gen, n, 0)).toEqual(['another file\n', 13])
    readings.replaced = 'not-found until listed again, then a number of its own'

    run(`rm -f -- '${main}' && ln -s other/secret.jsonl '${main}'`)
    await expect(read(listing.gen, n, 0)).rejects.toMatchObject({ code: 'not-found' })
    await listOf(0)
    readings.link = 'not read, not listed'

    if (c.sudo) {
      run(`rm -f -- '${main}' && printf 'theirs\\n' > '${main}' && chmod 644 '${main}'`)
      listing = await listOf(1)
      n = listing.entries[0].n
      run(`sudo -n chown nobody '${main}'`)
      await expect(read(listing.gen, n, 0)).rejects.toMatchObject({ code: 'not-found' })
      await listOf(0)
      readings.otherUser = 'not read, not listed'
    } else readings.otherUser = 'no sudo here: not tried'
    await link.request({ t: 'term.end' })
    readings.ended = true
  } finally {
    if (!readings.ended) await conn?.request({ t: 'term.end' }).catch(() => undefined)
    conn?.close()
    opened.stream.destroy()
    const until = Date.now() + 10_000
    while (c.sh(`kill -0 ${Number(record.pid)} 2>/dev/null && echo there || echo gone`).out.trim() !== 'gone' && Date.now() < until) await sleep(500)
    await runScript(c.runner, c.target, 'unsession', [newNonce(), c.rec.did, c.installId, sid]).catch(() => undefined)
    // The check's own folder alone: its path was matched above.
    c.sh(`rm -rf -- '${at}'`)
  }
  return readings
}
