/**
 * The login shell the fixed scripts read, and what they do on a host with no
 * `getent` (2.1.3-beta.29, plan section 5.4, row "No getent"; review of lane L4).
 *
 * A Mac has no `getent`, and neither does a minimal Linux image. Three scripts
 * ask it for the account's login shell: the probe, Sign out and the CLI
 * read. The answer must then come from `$SHELL`, which sshd sets from the
 * account, and from `/bin/sh` when that is empty too. Nothing else happens:
 * the missing command is no error, so no script may end on it (no `set -e`
 * and no `pipefail`, which would turn the empty read into an exit).
 *
 * PURE: the scripts' text. A host that has no `getent` is the macOS leg of
 * the remote-helper e2e (it reaches the probe's `shell` answer), not this PC.
 */
import { describe, it, expect } from 'vitest'
import { SCRIPT_NAMES, scriptText } from '../../../src/main/remote-helper/scripts'

const READ = 'S=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7); [ -n "$S" ] || S=${SHELL:-/bin/sh}'

/** The scripts that ask `getent` for the login shell, by name. */
const reading = SCRIPT_NAMES.filter((n) => scriptText(n).includes('getent'))

describe('the login shell a script reads, with no getent on the host', () => {
  it('exactly the probe, Sign out and the CLI read ask getent for it', () => {
    expect([...reading].sort()).toEqual(['cliread', 'probe', 'signout'])
  })

  it.each(['probe', 'signout', 'cliread'] as const)('%s reads it once, as this one line, with $SHELL and then /bin/sh behind it', (name) => {
    const text = scriptText(name)
    expect(text.split('getent').length - 1).toBe(1)
    expect(text.split(READ).length - 1).toBe(1)
  })

  it('the read sends getent\'s own error nowhere, and the fallback follows it in the same line', () => {
    const [read, fallback] = READ.split('; ')
    expect(read).toContain('2>/dev/null')
    expect(fallback).toBe('[ -n "$S" ] || S=${SHELL:-/bin/sh}')
    for (const n of reading) {
      const text = scriptText(n)
      const at = text.indexOf(READ)
      expect(at, n).toBeGreaterThanOrEqual(0)
      // Only the one line sets S before the script uses it: no other assignment can skip the fallback.
      expect(text.indexOf(' S=', at + READ.length), n).toBe(-1)
    }
  })

  it('no script that reads it ends on an empty or failed read (no set -e, no pipefail)', () => {
    for (const n of reading) {
      const text = scriptText(n)
      expect(/\bset -[a-zA-Z]*e|pipefail/.test(text), n).toBe(false)
    }
  })
})
