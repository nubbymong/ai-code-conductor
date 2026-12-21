/**
 * The clipboard stand-in's two scripts, byte for byte, as the app's `files`
 * script writes them today, held to the shared fixture the session helper's
 * holder is held to as well (helper/fixtures/standin.json; lane MACP41 stage
 * 5, issue 813; ADR-032). From stage 5 the holder can write the same two
 * scripts itself (helper/src/picture.rs `standin_script`, read by
 * helper/tests/fixtures.rs), and while the app still writes them the holder
 * finds the same bytes and leaves them. So the two writers must never drift:
 *
 * - the app's own text, the two `echo` lines in the `files` script
 *   (scripts.ts CLIP_STAND_IN), expanded here with each vector's values, gives
 *   the vector's bytes. Change the app's line and this is red until the
 *   fixture and the helper's `standin_script` change with it. (The real
 *   script on a real sh is held to the same fixture in
 *   clip-stand-in-sh.test.ts, which runs on CI only.)
 * - the app's refusal of a folder it cannot put into a script or on PATH
 *   (session.ts clipStandInFolder) agrees with the helper's
 *   (`standin_text_refused`) on every vector's text.
 *
 * It starts no process and reads one file.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { clipStandInFolder } from '../../../src/main/remote-helper/session'

type Vector = { name: string; helper: string; store: string; session: string; tool: string; real: string | null; text: string; shell?: boolean }
type Named = { name: string; text: string }
const fixture = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../helper/fixtures/standin.json'), 'utf8')) as { tools: string[]; scripts: Vector[]; refused: Named[]; allowed: Named[] }

/** The `files` script's two echo lines for a stand-in script, as written in scripts.ts. */
const ECHOES = /\{ echo "(#!\/bin\/sh)"; echo "(exec \$q\$P\$q clip --store \$q\$Y\$q --session \$q\$X\$q --as \$t\$j -- \$w\$\{v\}@\$w)"; \} > "\$W"/

/** What the shell makes of those lines: `q` the single quote, `w` the double
 *  quote, `v` a dollar sign, `j` the real tool's part or nothing; each `echo`
 *  ends its line. */
function appsBytes(c: Vector): string {
  const m = ECHOES.exec(scriptText('files'))
  if (!m) throw new Error('the files script no longer writes the stand-in with these two echo lines: the fixture and the helper (picture.rs standin_script) change with it')
  const j = c.real === null ? '' : ` --real '${c.real}'`
  const vars: Record<string, string> = { $q: "'", $w: '"', '${v}': '$', $P: c.helper, $Y: c.store, $X: c.session, $t: c.tool, $j: j }
  const line = m[2].replace(/\$\{v\}|\$[qwPYXtj]/g, (k) => vars[k])
  return `${m[1]}\n${line}\n`
}

describe('the app\'s stand-in scripts are the shared fixture\'s bytes', () => {
  it('each vector: the files script\'s own two echo lines, expanded with its values, give its text', () => {
    expect(fixture.tools).toEqual(['xclip', 'wl-paste'])
    expect(fixture.scripts.length).toBeGreaterThanOrEqual(7)
    for (const c of fixture.scripts) expect(appsBytes(c), c.name).toBe(c.text)
  })

  it('the lines the expansion leaves out are the ones the fixture assumes: the real tool as `command -v` finds it, left out when it cannot be quoted, and the script mode', () => {
    const files = scriptText('files')
    expect(files).toContain('R=$(command -v "$t" 2>/dev/null); case "$R" in /*) ;; *) R=;; esac')
    expect(files).toContain('case "$R" in "$B"/*|*"$q"*|*"$b"*|*[[:cntrl:]]*) R=;; esac')
    expect(files).toContain('j=; [ -n "$R" ] && j=" --real $q$R$q"')
    expect(files).toContain('chmod 700 "$W"')
    expect(files).toContain('for t in xclip wl-paste; do')
    // Both tools, each with its real tool found and left out, in the vectors the shell test lays on its own paths.
    for (const tool of fixture.tools) {
      for (const withReal of [true, false]) expect(fixture.scripts.some((c) => c.tool === tool && (c.real !== null) === withReal && c.shell === true), `${tool} ${withReal}`).toBe(true)
    }
  })

  it('the app\'s refusal of a folder that cannot go into a script or on PATH is the helper\'s, on each vector\'s text', () => {
    const linux = { os: 'Linux' } as const
    const asks = { clipStandIn: true } as const
    for (const r of fixture.refused) expect(clipStandInFolder(linux, asks, r.text), r.name).toBeNull()
    for (const a of fixture.allowed) expect(clipStandInFolder(linux, asks, a.text), a.name).toBe(`${a.text}/bin`)
    expect(fixture.refused.length).toBeGreaterThanOrEqual(8)
    expect(fixture.allowed.length).toBeGreaterThanOrEqual(8)
  })
})
