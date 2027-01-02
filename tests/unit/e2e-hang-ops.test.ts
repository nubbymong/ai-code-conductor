/**
 * The hang record e2e's ops check (tests/e2e/helpers/hang-ops.ts), which
 * imports no Playwright, pinned here on the lists the built app wrote.
 *
 * Run 49079356442 (Snap e2e, windows-2025) wrote a hang line whose ops were
 * ['start of powershell.exe', 'test hold'] for a hold sent 1.8 s after the
 * app's watchdog started. The spec asked for ['test hold'] alone and went
 * red. The recorder was right: Playwright's app.evaluate reaches main through
 * the Node inspector, which can run it as a V8 interrupt inside the JavaScript
 * main is running, here a start of powershell.exe the app's own start-up made
 * (timedStart had its op on the label stack), so both ops were in flight and
 * the line names both, outermost first (freeze-watchdog-worker.cjs reads the
 * label stack from depth 0 up). What the line blames is its innermost op and
 * its file call: the hold, and the readFileSync of settings.json inside it.
 */
import { describe, it, expect } from 'vitest'
import { HOLD_OP, holdOpsProblem } from '../e2e/helpers/hang-ops'

describe('the hang record e2e names the hold as the op the line blames', () => {
  it('the hold alone, as most runs write it', () => {
    expect(holdOpsProblem([HOLD_OP])).toBeNull()
  })

  it('the hold inside a start the app was making when the evaluate landed (run 49079356442)', () => {
    expect(holdOpsProblem(['start of powershell.exe', 'test hold'])).toBeNull()
  })

  it('the hold that is not the innermost op is not the op the line blames', () => {
    expect(holdOpsProblem(['test hold', 'start of powershell.exe'])).toMatch(/innermost/)
  })

  it('a line with no hold, no ops or no list is refused', () => {
    expect(holdOpsProblem(['start of powershell.exe'])).toMatch(/innermost/)
    expect(holdOpsProblem([])).toMatch(/names no op/)
    expect(holdOpsProblem(undefined)).toMatch(/no ops list/)
  })

  it('an op that is not a name, or the hold named twice, is refused', () => {
    expect(holdOpsProblem(['', 'test hold'])).toMatch(/not a name/)
    expect(holdOpsProblem([3, 'test hold'])).toMatch(/not a name/)
    expect(holdOpsProblem(['test hold', 'test hold'])).toMatch(/twice/)
  })
})
