/**
 * 2.1.3-beta.42 (lane REACH41, PR 1): a machine whose last Check only did not
 * REACH it (check.unreachable) no longer stops a tab at "not checked".
 *
 * A Check that fails because the machine was out of reach says nothing about
 * the machine: its helper is as it was, and the only way to learn that it is
 * back is to try. Before this, a tab on such a machine was refused before ssh
 * was tried (the header said the machine was fine; "press Check" was the only
 * way out), unless another helper file waited there (then the update tried
 * the machine, as it does for a machine with no failed Check). From now on the
 * tab goes on to its own try whatever helper the record holds, and the try
 * says how far it got.
 *
 * Every OTHER failed Check still stops the tab: a wrong hash, a refused
 * launcher, a changed host key, a failed self-test. Those records carry no
 * `unreachable`, and the tab must not start on a machine whose helper the app
 * has just been told it cannot trust. The one rule loosened is the start
 * path's, so the cases below are the ones an attacker would try: a Check that
 * failed for another reason, reading as out of reach.
 *
 * Mutants this must catch: the unreachable rule widened to any failed Check;
 * the rule dropped (an unreachable record still stopped); an unreachable
 * record with no helper build for its system started anyway (noHelper must
 * still stop it); the flag read as truthy ('unreachable: 1', a string) rather
 * than `true`.
 */
import { describe, it, expect } from 'vitest'
import { routeSshTab, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  codex: { path: '/usr/bin/codex', version: '0.157.1' },
}
const PLAIN: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }
const tab = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, ...o })
const codexTab = (o: Partial<RouteInput> = {}) => tab({ helperOnly: true, ...o })

const checked = (check: RemoteMachineRecord['check'], helper: Partial<RemoteMachineRecord['helper']> = {}): RemoteMachineRecord => ({ ...MACHINE, check, helper: { ...MACHINE.helper, ...helper } })
const UNREACHED = { at: 2, ok: false, detail: 'ssh: connect to host linux-box.lan port 22: Operation timed out', unreachable: true as const }

describe('a Check that only did not reach its machine', () => {
  it('this build\'s helper is there: the tab goes through the helper, whichever tab asks', () => {
    for (const ask of [tab, codexTab]) {
      const r = ask({ machine: checked(UNREACHED) })
      expect(r, ask === tab ? 'a Claude Code tab' : 'a helper-only tab').toMatchObject({ via: 'helper' })
    }
  })

  it('another helper is there: still on to the update first, as before', () => {
    const r = tab({ machine: checked(UNREACHED, { sha256: OTHER }) })
    expect(r).toMatchObject({ via: 'helper', otherHelper: true })
  })

  it('this build carries no helper for its system: the tab stops for that, not for the Check', () => {
    for (const helper of [{}, { sha256: OTHER }]) {
      const r = tab({ machine: checked(UNREACHED, helper), bundledSha256: () => null })
      expect(r, JSON.stringify(helper)).toMatchObject({ via: 'nothing', reason: 'noHelper' })
    }
  })
})

describe('every other failed Check still stops the tab', () => {
  const OTHER_FAILURES: Array<[string, RemoteMachineRecord['check']]> = [
    ['a self-test that failed', { at: 2, ok: false, detail: 'the self-test failed' }],
    ['a helper whose hash is not this build\'s', { at: 2, ok: false, detail: 'the helper file there is not the one this app uploaded' }],
    ['a launcher that refused', { at: 2, ok: false, detail: 'the launcher refused: not-this-install' }],
    ['a host key that changed', { at: 2, ok: false, detail: 'its host key is not the one known for it (or not known yet): connect to it once with a plain SSH tab, then try again' }],
    ['a sign-in the machine refused', { at: 2, ok: false, detail: 'it did not take a key sign-in' }],
    ['a failed Check that says nothing', { at: 2, ok: false }],
    // The flag is `true` or it is not set: nothing else reads as "out of reach".
    ['a flag that is not true', { at: 2, ok: false, detail: 'x', unreachable: false as unknown as true }],
    ['a flag of another type', { at: 2, ok: false, detail: 'x', unreachable: 1 as unknown as true }],
  ]

  for (const [name, check] of OTHER_FAILURES) {
    it(`${name}: not checked, with this build's helper or another`, () => {
      for (const helper of [{}, { sha256: OTHER }]) {
        for (const ask of [tab, codexTab]) {
          expect(ask({ machine: checked(check, helper) }), `${name} ${JSON.stringify(helper)}`).toMatchObject({ via: 'nothing', reason: 'notChecked' })
        }
      }
    })
  }

  it('a record whose Check passed is routed as before', () => {
    expect(tab({ machine: checked({ at: 2, ok: true }) })).toMatchObject({ via: 'helper' })
    expect(tab({ machine: undefined })).toMatchObject({ via: 'nothing', reason: 'notAdded' })
  })
})
