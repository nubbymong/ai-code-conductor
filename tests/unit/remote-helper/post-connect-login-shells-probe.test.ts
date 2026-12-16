// HOST QUARANTINE: starts real processes (fish, a stub program and a stub login shell) on a pseudo-terminal in a temporary folder. [CI] only -- never run on the owner's machine. TEMPORARY: a measurement, removed by the commit that settles what it measured.
/**
 * 2.1.3-beta.39 (lane LEG39, PR 2, review round): what a real Ctrl-C does to a post-connect command on a fish login shell, on a
 * pseudo-terminal (the helper's holder starts every tab on one), under the text the launch has and under guards that might keep the
 * launch alive until the machine's sh tail runs. It prints one MEASURE line for each candidate and asserts nothing about them.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { PYTHON, programPath, runOnPty } from './pty-driver'
import { FISH_POST_CONNECT, POST_CONNECT_ENV, POST_CONNECT_HAND_ENV, POST_CONNECT_TAIL_ENV, remoteLaunchSpec, shWords } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const FISH = POSIX ? programPath('fish') : ''
const SHA = 'a'.repeat(64)
let base = ''
let program = ''
let stub = ''
const record = (shell: string): RemoteMachineRecord => ({
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: base, shell, shellIsSh: false, claudePath: program,
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
})

beforeAll(() => {
  if (!POSIX) return
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-probe-')))
  fs.mkdirSync(path.join(base, 'work'))
  fs.mkdirSync(path.join(base, '.config', 'fish'), { recursive: true })
  fs.writeFileSync(path.join(base, '.config', 'fish', 'config.fish'), '')
  program = path.join(base, 'cli.sh')
  fs.writeFileSync(program, '#!/bin/sh\nprintf \'CLI:%s\\n\' "$(pwd)"\n', { mode: 0o755 })
  stub = path.join(base, 'nu')
  fs.writeFileSync(stub, '#!/bin/sh\nprintf \'NU:%s:%s\\n\' "$*" "$(pwd)"\n', { mode: 0o755 })
})
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }) })

const TAIL = `exec /bin/sh -c "$${POST_CONNECT_TAIL_ENV}" sh 130`
const CANDIDATES: ReadonlyArray<readonly [string, string]> = [
  ['F0 the text the launch has', FISH_POST_CONNECT],
  ['F1 on-signal INT execs the tail', `function aicc_stop --on-signal INT; ${TAIL}; end; ${FISH_POST_CONNECT}`],
  ['F2 fish_exit execs the tail when the status is 130', `function aicc_stop --on-event fish_exit; test $status -eq 130; and ${TAIL}; end; ${FISH_POST_CONNECT}`],
  ['F3 fish_exit says what it sees', `function aicc_stop --on-event fish_exit; echo "EXIT-HANDLER status=$status argv=$argv" >&2; end; ${FISH_POST_CONNECT}`],
  ['F4 on-signal INT says it ran', `function aicc_stop --on-signal INT; echo "SIGNAL-HANDLER" >&2; end; ${FISH_POST_CONNECT}`],
  ['F5 job control off, on-signal INT execs the tail', `status job-control none; function aicc_stop --on-signal INT; ${TAIL}; end; ${FISH_POST_CONNECT}`],
]

if (POSIX && FISH !== '' && PYTHON !== '') {
  describe('PROBE fish Ctrl-C on a pty', () => {
    it('prints what each candidate does', async () => {
      const m = record(FISH)
      for (const [label, text] of CANDIDATES) {
        const spec = remoteLaunchSpec(m, { program, args: [], env: {}, clipStandIn: false }, {}, path.join(base, 'work'), 100, 30, undefined, { command: 'sh -c \'echo ready; sleep 30\'\necho not-reached', name: 'Claude Code' })
        // The second start of the tail is the stub, so the run ends where the tail would leave the user at a prompt.
        const hand = spec.env[POST_CONNECT_HAND_ENV]
        const head = shWords([FISH])
        const env = { ...spec.env, [POST_CONNECT_HAND_ENV]: shWords([stub]) + hand.slice(head.length), HOME: base, XDG_CONFIG_HOME: path.join(base, '.config'), PATH: '/usr/bin:/bin' }
        const argv = [...spec.argv.slice(0, 3), text]
        expect(spec.env[POST_CONNECT_ENV]).toBeDefined()
        const r = await runOnPty({ argv, cwd: spec.cwd, env }, [{ needle: 'ready', send: '\x03', after: 1 }], 40)
        console.log(`MEASURE fish ${label}: ${JSON.stringify(r)}`)
      }
    }, 300_000)
  })
}

describe('where this probe runs', () => {
  it('on a system with fish and python3 only; nowhere else is anything registered', () => {
    expect(POSIX).toBe(process.platform !== 'win32' && fs.existsSync('/bin/sh'))
  })
})
