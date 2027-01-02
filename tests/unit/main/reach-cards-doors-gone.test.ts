/**
 * 2.1.3-beta.42 (lane REACH41, PR 5): the two doors that reached the network at the window's word are gone, and each is gone from
 * every place it was: the channel list, the preload, its types (main's and the window's), and main's handlers.
 *
 *   ssh:checkDetachedLive  the window named a saved config and some session ids; main dialled the machine and read its list.
 *   ssh:pingHost           the window named a host; main sent an ICMP echo and knocked on the SSH port.
 *
 * What replaces them names nothing the window chooses: the cards read what main says (REMOTE_REACH), and a press names a card id that
 * main resolves from its own saved state to a machine this app has added (PTY_RECONNECT_HELD).
 *
 * Mutants this must catch: a door put back in any one of the five places (a channel, a preload method, a type, a handler, a window
 * reader), or a new handler that dials at the window's word without being named here.
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { IPC } from '../../../src/shared/ipc-channels'

const ROOT = path.resolve(__dirname, '../../..')
const read = (p: string): string => fs.readFileSync(path.join(ROOT, p), 'utf8')
const files = (dir: string): string[] => {
  const out: string[] = []
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) out.push(...files(rel))
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(rel)
  }
  return out
}

const NAMES = ['checkDetachedLive', 'pingHost', 'SSH_CHECK_DETACHED_LIVE', 'SSH_PING_HOST', 'ssh:checkDetachedLive', 'ssh:pingHost']
/** Only prose that says the door is gone may name it: a comment line, never code. */
const codeLinesNaming = (text: string): string[] =>
  text.split('\n').filter((l) => NAMES.some((n) => l.includes(n)) && !/^\s*(\/\/|\*|\/\*)/.test(l))

describe('the channel list', () => {
  it('holds neither channel, by name or by value', () => {
    expect(Object.keys(IPC)).not.toContain('SSH_CHECK_DETACHED_LIVE')
    expect(Object.keys(IPC)).not.toContain('SSH_PING_HOST')
    expect(Object.values(IPC)).not.toContain('ssh:checkDetachedLive')
    expect(Object.values(IPC)).not.toContain('ssh:pingHost')
  })
})

describe('the preload and its types', () => {
  it.each(['src/preload/index.ts', 'src/renderer/types/electron.d.ts', 'src/shared/ipc-channels.ts'])('%s names neither door in code', (file) => {
    expect(codeLinesNaming(read(file))).toEqual([])
  })

  it('the shared types hold no result type for either (the ping result is gone; the list result is main\'s own)', () => {
    const types = read('src/shared/types.ts')
    expect(types).not.toMatch(/export interface HostPingResult/)
    expect(types).toMatch(/export interface DetachedRemoteLiveness/)
  })
})

describe('main', () => {
  it('registers no handler for either channel, in any file of src/main', () => {
    const offenders: string[] = []
    for (const f of files('src/main')) {
      const text = read(f)
      if (/IPC\.SSH_(CHECK_DETACHED_LIVE|PING_HOST)|['"`]ssh:(checkDetachedLive|pingHost)['"`]/.test(text)) offenders.push(f)
    }
    expect(offenders).toEqual([])
  })

  // PR 5 left this module with nothing to start; PR 6 gives it back the ONE echo a failed try may ask for (host-ping-answer.test.ts):
  // one execFile with a fixed argv, and still no socket, no shell, no logger, no port-22 knock, no timer, and no window door.
  it('the host-ping module starts one process, the echo of a failed try, and dials nothing: no socket, no shell, no logger, no timer', () => {
    const text = read('src/main/host-ping.ts')
    const code = text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
    expect(code).not.toMatch(/node:net|node:os|from 'net'|from 'os'|from 'dgram'|from 'dns'|debug-logger|net\.Socket|createConnection|shell\s*:|\bexec\(|spawn|setTimeout|setInterval/)
    expect(code.match(/\bexecFile\b/g)?.length, 'one execFile (the import) and the one call through it').toBeLessThanOrEqual(3)
    expect(code).toMatch(/from 'child_process'/)
  })

  it('the window has no reader of either: no store, no util, no toast of the old probes', () => {
    for (const gone of ['src/renderer/stores/livenessStore.ts', 'src/renderer/stores/hostReachability.ts', 'src/renderer/utils/detachedRemotesLiveness.ts', 'src/renderer/components/ReattachGoneToast.tsx']) {
      expect(fs.existsSync(path.join(ROOT, gone)), gone).toBe(false)
    }
    const offenders: string[] = []
    for (const f of files('src/renderer')) {
      if (codeLinesNaming(read(f)).length > 0) offenders.push(f)
    }
    expect(offenders).toEqual([])
  })
})
