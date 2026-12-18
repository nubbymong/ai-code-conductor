// 2.1.3-beta.40 (OPT40 PR 8, lane HOOK40 PR 1; review finding on promise P8), CI conformance: does what a hook PROGRAM prints reach the model?
//
// The helper's hook mode prints to standard output only to hand a session's canvas decisions over (helper/src/hook.rs): for a prompt, one
// JSON object whose additional context Claude Code adds to the conversation; the decision counts as handed only when the hook mode says it
// printed it (ADR-033). A hook entry of a program and its arguments (helper-hook-commands.ts helperHookEntry) is a new route to that print, so
// the case in claude-cli-conformance.test.ts runs the real CLI with a program that prints the same object for UserPromptSubmit, and asks the
// stand-in model (helper/probes/p20-model-stand-in.cjs, `watch`) whether the text reached it.
//
// Pure: no process, no file, no network.

/** The text the program prints as added context: nothing else in a request to the model holds it. Letters, digits and hyphens only. */
export const HANDOVER_MARKER = 'p8-handover-2f9c41'

/** What the hook mode prints for a prompt it hands decisions over for (helper/src/inbox.rs hook_output): one JSON object and a line end. */
export function handOverLine(text: string): string {
  return `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } })}\n`
}

/**
 * What is wrong with what the CLI did with the print, as sentences; none: some request the model got held the marker. `events` are the
 * stand-in model's events (each request one, with `seen`, the watched strings its body held).
 */
export function handOverProblems(events: ReadonlyArray<Record<string, unknown>>, marker: string): string[] {
  const requests = events.filter((e) => e.ev === 'request')
  if (requests.length === 0) return ['the stand-in model got no request, so nothing could have carried the context the program printed']
  if (requests.some((e) => Array.isArray(e.seen) && e.seen.includes(marker))) return []
  return [`the context the hook program printed for UserPromptSubmit (${marker}) was in none of the ${requests.length} requests the model got: the CLI did not hand the program's standard output over`]
}
