// What the two real-CLI cases of an answer in place share (claude-ask-in-place
// .test.ts and codex-ask-in-place.test.ts): the question, every text of a
// request, and the files under a folder that hold one of some words. Reads
// only; starts nothing.
import fs from 'node:fs'
import path from 'node:path'

export const QUESTION = 'How do I start another session?'

/** Every string in a request's body, one a line. */
export function textsOf(body: unknown): string {
  const out: string[] = []
  const walk = (value: unknown): void => {
    if (typeof value === 'string') out.push(value)
    else if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') Object.values(value).forEach(walk)
  }
  walk(body)
  return out.join('\n')
}

/** The files under `dir` whose bytes hold one of `needles`, as paths from it. A
 *  file that cannot be read is named too: it was not shown to hold nothing. */
export function filesHolding(dir: string, needles: readonly string[]): string[] {
  const found: string[] = []
  const walk = (folder: string, depth: number): void => {
    if (depth > 12) { found.push(`${path.relative(dir, folder)} (too deep to read)`); return }
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name)
      if (entry.isDirectory()) walk(full, depth + 1)
      else if (entry.isFile()) {
        try {
          const bytes = fs.readFileSync(full)
          if (needles.some((n) => bytes.includes(n))) found.push(path.relative(dir, full))
        } catch { found.push(`${path.relative(dir, full)} (could not be read)`) }
      }
    }
  }
  walk(dir, 0)
  return found
}
