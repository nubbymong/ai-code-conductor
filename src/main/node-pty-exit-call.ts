/**
 * Whether node-pty's own exit call has run for a terminal (2.1.3-beta.40, lane QSTALL40, issue 808).
 *
 * On Windows node-pty (1.2.0-beta.19) says a program ended twice. Its exit CALL comes from a thread that waits for the process (src/win/conpty.cc:91-127,
 * SetupExitCallback, the same on both console hosts), queued into JS; all it does on the JS side is keep the code (lib/windowsPtyAgent.js:255-262,
 * _$onProcessExit). Its exit EVENT is the output socket's close, with the code as it is then (lib/windowsTerminal.js:107-110). Nothing ties the two:
 *  - on node-pty's bundled console host (every in-app tab of the second provider) the call does nothing more (windowsPtyAgent.js:258): the event waits for
 *    that host to close the output. It can come first, with no code, when the program quits by itself (recorded for that provider's CLI);
 *  - on Windows' own the call starts the output's end: the event comes when the host lets go of the output, or 1,000 ms after the call or the kill at most
 *    (windowsPtyAgent.js:259-271 and windowsConoutConnection.js:109-115, both FLUSH_DATA_INTERVAL).
 * The kill timings below were measured on node-pty 1.2.0-beta.15; CI run 51302397117 gives the same order on 1.2.0-beta.19.
 * At a kill the call came first in 20 of 20 on real hosts in CI (run 50449139111): on Windows' own 19-41 ms after the kill and the event 52-70 ms after the
 * call; on the bundled one 1-2 ms after the kill and the event about 2.85 s after it in 8 of the 10 kills (not seen in the other 2, the last kill on each
 * machine, where the test stopped looking), so a hold on the event would always run to its bound there (tests/unit/native/node-pty-exit-call.native.test.ts
 * prints them).
 * So the code is the sign that the call has run, and the event is not. macOS and Linux: the event is the call's own (lib/unixTerminal.js:67-92).
 *
 * Reads the agent the terminal keeps (WindowsTerminal._agent, as pty-input-guard.ts and console-host-end.ts do). tests/unit/main/node-pty-exit-call.test.ts
 * holds the lines named here to the node-pty in the lock.
 */

/** True once the exit call has run, false while it is still to come, null when it cannot be told from here (no Windows terminal of node-pty's: macOS,
 *  Linux, a terminal through the session helper). `usualPty`: the app's own terminal under a helper tab that fell back to one (helper-pty.ts). */
export function exitCallRan(proc: unknown): boolean | null {
  const own = (proc as { usualPty?: unknown } | null | undefined)?.usualPty ?? proc
  const agent = (own as { _agent?: unknown } | null | undefined)?._agent
  if (!agent || typeof agent !== 'object' || !('exitCode' in agent)) return null
  return agent.exitCode !== undefined
}
