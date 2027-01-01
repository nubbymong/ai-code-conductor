// The sign-in guard (owner, 12 Dec 2026), CI conformance: does a CLI's own
// browser launch run BROWSER in the form the app would set it to, a program
// with one switch and the sign-in link appended as one more argument
// (account-web/private-window.ts gives the program and the switch)?
//
// The real-CLI suites (claude-cli-conformance.test.ts and the other CLI's
// real-CLI suite) start the CLI's sign-in in a scratch home with BROWSER set
// to a RECORDER in that form: this process's own node, then a script that
// writes the arguments it was given to a file and opens nothing. After a
// bounded few seconds the CLI is ended and the record read. PURE: the parts
// here write nothing and start nothing (browser-recorder-lib.test.ts).

/** The recorder's script: writes the arguments it was started with, as a
 *  JSON array with a line end after it, to `outFile`, and exits. Opens nothing. */
export function recorderSource(outFile: string): string {
  return [
    "'use strict'",
    `require('fs').writeFileSync(${JSON.stringify(outFile)}, JSON.stringify(process.argv.slice(2)) + '\\n')`,
    '',
  ].join('\n')
}

/**
 * BROWSER in the app's form for the recorder: the program, one space, the
 * script as its one switch. Null where that form cannot be written whole on
 * this system: a part with white space (the form splits on it), a percent
 * sign (BROWSER readers expand %s), or, outside Windows, a colon (a BROWSER
 * list splits on it).
 */
export function recorderBrowserValue(program: string, script: string, platform: NodeJS.Platform): string | null {
  for (const part of [program, script]) {
    if (typeof part !== 'string' || !part || /\s|%/.test(part)) return null
    if (platform !== 'win32' && part.includes(':')) return null
  }
  return `${program} ${script}`
}

/** What the record says: whether the recorder ran, how many arguments it
 *  was given, and whether one of them is an https link (a Windows launch may
 *  wrap it in double quotes). */
export function browserLaunchVerdict(record: string | null | undefined): { called: boolean; args: number; https: boolean } {
  if (typeof record !== 'string') return { called: false, args: 0, https: false }
  let args: unknown
  try { args = JSON.parse(record) } catch { return { called: true, args: 0, https: false } }
  if (!Array.isArray(args)) return { called: true, args: 0, https: false }
  const https = args.some((a) => {
    if (typeof a !== 'string') return false
    const bare = a.length > 1 && a.startsWith('"') && a.endsWith('"') ? a.slice(1, -1) : a
    try { return new URL(bare).protocol === 'https:' } catch { return false }
  })
  return { called: true, args: args.length, https }
}

/** The answer a run must give: the table's for this system, turned over
 *  when proving the case can go red. */
export function browserExpectation(table: Readonly<Partial<Record<string, boolean>>>, platform: NodeJS.Platform, proveRed: boolean): boolean {
  const proven = table[platform] === true
  return proveRed ? !proven : proven
}

/** Whether a CLI's output names an https link at all (it reached its
 *  sign-in). The link itself is never returned or logged. */
export function printedHttpsLink(text: string): boolean {
  return /https:\/\/[^\s"'<>]+/.test(text)
}
