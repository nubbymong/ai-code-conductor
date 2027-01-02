/**
 * The private-folder check every fixed script makes first (scripts.ts CHECKS,
 * `pv`) and macOS's `@` (2.1.3-beta.29, plan decision D13, step L4.5).
 *
 * `pv` takes a real folder the user owns whose mode is exactly `drwx------`,
 * or that with SELinux's `.`. macOS writes `@` after the mode of a folder
 * with extended attributes, and then writes no `+` for an access list, so an
 * `@` can hide one. `@` is taken only when `ls -lde` on the folder prints the
 * one line it prints for a folder with no access list. The path is kept in a
 * name of its own first, as `set --` replaces the arguments; `wc`'s padding
 * is read as a number, as the other scripts read it. `+` is still refused.
 * The two new names are used by no script that calls `pv`.
 *
 * PURE: the scripts' text. private-folder-sh.test.ts runs the same function
 * on a real sh (CI and VM only).
 */
import { describe, it, expect } from 'vitest'
import { SCRIPT_NAMES, scriptText } from '../../../src/main/remote-helper/scripts'

const PV = 'pv() { pq=$1; set -- $(ls -ldn "$1" 2>/dev/null); [ "$3" = "$u" ] || return 1; case "$1" in drwx------|drwx------.) return 0;; drwx------@) pn=$(ls -lde "$pq" 2>/dev/null | wc -l); pn=$((pn+0)); [ "$pn" -eq 1 ] && return 0;; esac; return 1; }'

/** The `pv` a script's text defines, or undefined. */
const pvOf = (text: string): string | undefined => /pv\(\) \{ .*? esac; return 1; \}/.exec(text)?.[0]
const callsPv = (text: string): boolean => text.includes('pv "')
/** The `pv` the probe's own text defines (every script's is the same: the first case). */
const live = (): string => pvOf(scriptText('probe')) ?? ''

describe('the private-folder check, as every script that calls it defines it', () => {
  it('every script that calls it defines it as this one line, once', () => {
    const calling = SCRIPT_NAMES.filter((n) => callsPv(scriptText(n)))
    expect(calling.length).toBeGreaterThan(5)
    for (const n of calling) {
      expect(pvOf(scriptText(n)), n).toBe(PV)
      expect(scriptText(n).split('pv() {').length, n).toBe(2)
    }
  })

  it('keeps the path before set -- replaces it, and reads ls -lde of that kept path only in the @ branch', () => {
    const pv = live()
    expect(pv.indexOf('pq=$1')).toBeGreaterThan(0)
    expect(pv.indexOf('pq=$1')).toBeLessThan(pv.indexOf('set --'))
    const [, branches = ''] = /case "\$1" in (.*?) esac/.exec(pv) ?? []
    expect(branches.split(';;').map((b) => b.trim())).toEqual([
      'drwx------|drwx------.) return 0',
      'drwx------@) pn=$(ls -lde "$pq" 2>/dev/null | wc -l); pn=$((pn+0)); [ "$pn" -eq 1 ] && return 0',
      '',
    ])
    expect(pv.split('ls -lde').length).toBe(2)
  })

  it('takes exactly a bare mode, SELinux\'s dot, and @; never + or any other suffix', () => {
    const pv = live()
    const patterns = [...pv.matchAll(/(?:in |;; )(drwx[^)]*)\)/g)].flatMap((m) => m[1].split('|'))
    expect(patterns).toEqual(['drwx------', 'drwx------.', 'drwx------@'])
    for (const p of patterns) expect(p).not.toContain('+')
    // Anything not matched falls through to the refusal, as an @ with any other count does.
    expect(pv.endsWith('esac; return 1; }')).toBe(true)
  })

  it('its two names are used by no script that calls it, outside it', () => {
    for (const n of SCRIPT_NAMES) {
      const rest = scriptText(n).replace(live(), '')
      expect(rest, n).not.toMatch(/\bpq\b/)
      expect(rest, n).not.toMatch(/\bpn\b/)
    }
  })
})
