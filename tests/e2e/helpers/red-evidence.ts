/**
 * What the remote e2e app check keeps when one of its tests ends red, and only then: under <outDir>/red/<the test>/, which
 * is in the folder the job already uploads. The end of the app's log, the end of the freeze record beside it
 * (<data dir>/debug/freezes.jsonl), the test's error context and one picture of the window. CI run 51451635731 ended red on
 * a click the window never answered, and nothing that was uploaded could say why.
 *
 * The folder is part of a public artifact, so every text is scrubbed (launch-evidence.ts), and where one of them holds the
 * run's password nothing of the test is kept but that fact: no text and no picture. Nothing here throws: a read that fails
 * takes only itself, so the test's own failure stays the one reported.
 *
 * No Playwright import, so the unit suite reads this directly (tests/unit/e2e-red-evidence.test.ts).
 */
import fs from 'fs'
import path from 'path'
import { localEvidenceScrub, scrubText } from './launch-evidence'

/** As much of each file as is kept: the end of it. */
const TAIL_BYTES = 64 * 1024
/** The picture's bound: a window that does not answer is left without one. */
const PICTURE_MS = 5_000

/** What is read of Playwright's TestInfo, as a hook is handed it. */
export interface RedTest {
  title: string
  status?: string
  expectedStatus: string
  errors: ReadonlyArray<{ message?: string; stack?: string; value?: string }>
  outputPath: (name: string) => string
}

export interface RedSources {
  /** The folder the job uploads ('' when the run names none: nothing is kept). */
  outDir: string
  /** The running app's data dir ('' when none started). */
  dataDir: string
  repoRoot: string
  /** The run's password ('' when the run has none). */
  password: string
  /** The end of the app's own log in a data dir, or null (the spec's startAppLog). */
  appLog: (dataDir: string) => string | null
  /** The last `bytes` of a file, or null (the spec's fileTail). */
  tail: (file: string, bytes: number) => string | null
  /** The app's window, or null when none is running. */
  window: { screenshot: (options: { timeout: number }) => Promise<Buffer> } | null
}

/** `read`'s answer, or null where it threw. */
const tried = (read: () => string | null): string | null => {
  try { return read() } catch { return null }
}

export async function keepRedEvidence(test: RedTest, from: RedSources): Promise<void> {
  if (!from.outDir || test.status === test.expectedStatus) return
  const { dataDir } = from
  const texts = ([
    ['app.log', dataDir ? tried(() => from.appLog(dataDir)) : null],
    ['freezes.jsonl', dataDir ? tried(() => from.tail(path.join(dataDir, 'debug', 'freezes.jsonl'), TAIL_BYTES)) : null],
    // Playwright writes error-context.md once a test's own fixtures are torn down; after a failed beforeAll there may be none yet.
    ['error-context.md', tried(() => from.tail(test.outputPath('error-context.md'), TAIL_BYTES))
      ?? test.errors.map((e) => (e.stack ?? e.message ?? e.value ?? '').replace(/\u001b\[[0-9;]*m/g, '')).join('\n\n')],
  ] as const).filter((t): t is readonly [typeof t[0], string] => !!t[1])
  const dir = path.join(from.outDir, 'red', test.title.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, ''))
  const write = (name: string, data: string | Buffer): void => {
    try {
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, name), data)
    } catch { /* this one is not kept */ }
  }
  if (from.password && texts.some(([, text]) => text.includes(from.password))) {
    write('leaked.json', '{"leaked":true}')
    return
  }
  const scrub = localEvidenceScrub(dataDir || undefined, from.repoRoot)
  for (const [name, text] of texts) write(name, scrubText(text, scrub))
  if (!from.window) return
  let bound: ReturnType<typeof setTimeout> | undefined
  const picture = await Promise.race([
    Promise.resolve().then(() => from.window!.screenshot({ timeout: PICTURE_MS })).catch(() => null),
    new Promise<null>((resolve) => { bound = setTimeout(() => resolve(null), PICTURE_MS) }),
  ])
  clearTimeout(bound)
  if (picture) write('window.png', picture)
}
