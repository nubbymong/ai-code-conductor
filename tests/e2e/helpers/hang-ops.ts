/**
 * The hang record e2e's check of a hang or gap line's ops
 * (tests/e2e/hang-record.spec.ts). No Playwright import, so the unit suite
 * reads it directly (tests/unit/e2e-hang-ops.test.ts).
 *
 * A line lists the ops on main's label stack, outermost first
 * (freeze-watchdog-worker.cjs reads it from depth 0 up), and what it blames
 * is its innermost op and the file call inside it. The e2e hold must be that
 * op, named once. It need not be the only one: Playwright's app.evaluate
 * reaches main through the Node inspector, which can run it as a V8
 * interrupt inside JavaScript main is already running, such as a program
 * start the app's own start-up is making (run 49079356442: the ops were
 * ['start of powershell.exe', 'test hold']). Both were then in flight, and
 * the line is right to name both.
 */

/** The op the e2e hold runs in (main-thread-timing.ts holdMainThreadForTest). */
export const HOLD_OP = 'test hold'

/** Why `ops` does not name the hold as the op the line blames; null when it
 *  does: a list of op names whose innermost (last) is the hold, and the hold
 *  named once. */
export function holdOpsProblem(ops: unknown): string | null {
  if (!Array.isArray(ops)) return 'the line has no ops list'
  if (ops.length === 0) return 'the line names no op'
  if (!ops.every((o) => typeof o === 'string' && o.length > 0)) return `an op is not a name: ${JSON.stringify(ops)}`
  if (ops[ops.length - 1] !== HOLD_OP) return `the innermost op is ${JSON.stringify(ops[ops.length - 1])}, not the hold: ${JSON.stringify(ops)}`
  if (ops.indexOf(HOLD_OP) !== ops.length - 1) return `the hold is named twice: ${JSON.stringify(ops)}`
  return null
}
