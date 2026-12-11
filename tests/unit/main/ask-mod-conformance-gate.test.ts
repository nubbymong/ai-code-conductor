// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the real-CLI
// conformance leg (tests/integration/claude-cli-conformance.test.ts, which
// only CI's claude-conformance job runs) holds the Ask Conductor mod to
// Claude Code's own test kit: `claude plugin test` must exit 0, and a run that
// does not run fails the leg. That leg cannot run here, so this reads its
// source: the kit's run is followed by an expectation on its exit code, and
// no try/catch swallows it (the way it was while it was only logged).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SOURCE = readFileSync(resolve(__dirname, '..', '..', 'integration', 'claude-cli-conformance.test.ts'), 'utf8')

/** What the kit's run is held to, as problems (none: it is a gate). */
function kitRunProblems(source: string): string[] {
  const at = source.indexOf(`run(['plugin', 'test', dir]`)
  if (at < 0) return ['the kit\'s run (claude plugin test) is not there']
  const problems: string[] = []
  // From the run to the end of its case: what comes after it, on its own lines.
  const after = source.slice(at, source.indexOf('PROVE_RED ?', at))
  if (!/expect\(\s*t\.exit\b[\s\S]*?\)\s*\.toBe\(0\)/.test(after)) problems.push('its exit code is not expected to be 0')
  // A try around the run, before it, within the case's own lines.
  const before = source.slice(source.lastIndexOf('const dir = fs.mkdtempSync', at), at)
  if (/\btry\s*\{/.test(before.slice(before.indexOf("'validate'")))) problems.push('the run sits in a try block that can swallow it')
  if (/catch\s*(\([^)]*\))?\s*\{[^}]*console\.log/.test(after)) problems.push('a failure of the run is only logged')
  return problems
}

describe('the conformance leg holds the Ask Conductor mod to the kit\'s test', () => {
  it('claude plugin test is a gate in claude-cli-conformance.test.ts', () => {
    expect(kitRunProblems(SOURCE)).toEqual([])
  })

  it('the reader finds a run that is only logged', () => {
    const logged = `const r = run(['plugin', 'validate', dir])
      expect(r.exit).toBe(0)
      try {
        const t = run(['plugin', 'test', dir], PLUGIN_TEST_MS)
        console.log('PASSED')
      } catch (err) {
        console.log('DID NOT RUN')
      }
      expect(PROVE_RED ? 'x' : '').toBe('')`
    expect(kitRunProblems(`const dir = fs.mkdtempSync('x')\n${logged}`)).toEqual([
      'its exit code is not expected to be 0',
      'the run sits in a try block that can swallow it',
      'a failure of the run is only logged',
    ])
  })
})
