/**
 * The restart walk types into a session and then presses Restart. The real
 * program reads its conversation back, so what was typed is still there after
 * the restart; the sample one (scripts/readme-shots/stage) only knows the
 * seeded turns. The walk's states hook has to make the stage's copy keep them.
 *
 * The stand-in runs as a child process from a folder of the test's own, as
 * seed.js lays it out, with a home of the test's own. Nothing leaves the
 * machine: it opens no connection.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { join, resolve } from 'path'

const REPO = resolve(__dirname, '..', '..', '..')
const STAGE_DIR = join(REPO, 'scripts', 'readme-shots', 'stage')
const states = createRequire(__filename)(join(REPO, 'scripts', 'guide-walks', 'states', 'restart.cjs')) as (given: { stage: { NPM_BIN: string } }) => void

// The storefront session and its conversation, as content.js seeds them.
const SESSION = 'a4f0c2d19e7b6358a1c0d2e4'
const CONVERSATION = '6d3f2a41-8c9e-4b17-9f52-0a1b2c3d4e5f'
const TYPED = 'Check the promo code field once more'

let root: string
let bin: string
const children: ChildProcessWithoutNullStreams[] = []

beforeAll(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'guide-kept-turns-')))
  bin = join(root, 'bin')
  for (const d of [bin, join(root, 'home'), join(root, 'status')]) mkdirSync(d, { recursive: true })
  for (const f of ['fake-claude.js', 'fake-guide.js', 'fake-mode.js', 'content.js']) copyFileSync(join(STAGE_DIR, f), join(bin, f))
  writeFileSync(join(bin, 'fake-stage.json'), JSON.stringify({ mode: 'guide', root, home: join(root, 'home'), statusDir: join(root, 'status'), guide: { theme: 'dark', states: {} } }))
  states({ stage: { NPM_BIN: bin } })
})

async function stop(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  await new Promise<void>((done) => { child.once('close', () => done()); child.kill() })
}

afterAll(async () => {
  await Promise.all(children.map(stop))
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

/** The stand-in on the storefront conversation, and its screen as plain text. */
function start(): { child: ChildProcessWithoutNullStreams; screen: () => string } {
  const home = join(root, 'home')
  const child = spawn(process.execPath, [join(bin, 'fake-claude.js'), '--resume', CONVERSATION], {
    cwd: root,
    env: { ...process.env, CLAUDE_MULTI_SESSION_ID: SESSION, CCC_E2E_DATA_DIR: join(root, 'e2e-data'), HOME: home, USERPROFILE: home, APPDATA: join(root, 'appdata'), LOCALAPPDATA: join(root, 'localappdata') },
  })
  children.push(child)
  let raw = ''
  child.stdout.on('data', (d) => { raw += String(d) })
  // Escape sequences out, then every other control character but the line end.
  const screen = () => raw.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '')
  return { child, screen }
}

async function until(screen: () => string, text: string): Promise<void> {
  await expect.poll(screen, { timeout: 15000, interval: 50 }).toContain(text)
}

describe('the sample conversation of the restart walk', () => {
  it('keeps what was typed into it when it is started again, and is at rest then', async () => {
    const first = start()
    await until(first.screen, 'accept edits on')
    first.child.stdin.write(`${TYPED}\r`)
    await until(first.screen, 'On it.')
    await until(first.screen, 'Found 6 files')
    await stop(first.child)

    const again = start()
    await until(again.screen, 'accept edits on')
    const shown = again.screen()
    expect(shown).toContain(`> ${TYPED}`)
    expect(shown).toContain('On it.')
    expect(shown).toContain('Found 6 files')
    expect(shown).not.toContain('Working')
  })
})
