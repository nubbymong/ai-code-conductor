// 2.1.3-beta.42 lane MACU42 (PR 2, #787): what the user-facing surfaces say of Vision's browser now that it starts at the
// first vision call and ends 15 minutes after the last. The changelog guard checks only that CHANGELOG.md is in sync; the
// Feature Guide Ask Conductor reads, the known issues, the tips, the user guide and the README have no guard and drift
// silently (the sentence "Vision on runs its browser" was in six of them). This pins:
//   - the changelog line (beta.42), with the numbers it states, the end rule, what a sign-in does, and the Mac
//     workaround as the code does it (2.1.3-beta.42 review: after Stop browser a vision call starts nothing until
//     Start browser, and a browser started with Start browser stays until it is stopped);
//   - the Feature Guide's services and tools cards, and the known issue for a Mac with the workaround it gives;
//   - the tip, the README, the user guide and the training step;
//   - the running log's fragment: its measured table, and nothing private in it.
// The Mac reading is the hosted macOS runner's only (scripts/ci/vision-browser-probe.mjs); the copy says that.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { VISION_IDLE_MINUTES, VISION_START_WAIT_SECONDS } from '../../../src/shared/agent-tools'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const entry = changelog.find((e) => e.version === '2.1.3-beta.42')!
const line = (entry?.changes ?? []).map((c) => c.description).find((d) => d.startsWith("Vision's browser no longer starts when the app does"))
const OLD_WORDS = 'Vision on runs its browser'

describe('the 2.1.3-beta.42 changelog line for Vision\'s browser', () => {
  it('is in the top entry, as an improvement, and states what changed and what did not', () => {
    expect(changelog[0].version).toBe('2.1.3-beta.42')
    expect(line, 'the changelog line is there').toBeDefined()
    const c = (entry.changes).find((x) => x.description === line)!
    expect(c.type).toBe('improvement')
    expect(line).toContain('first uses a vision tool')
    expect(line).toContain(`up to ${VISION_START_WAIT_SECONDS} seconds`)
    expect(line).toContain(`It ends ${VISION_IDLE_MINUTES} minutes after the last vision call, once no call is running and no session that holds a page in it is working, as the session list shows it, on this computer or another machine`)
    expect(line).toContain(`the ${VISION_IDLE_MINUTES} minutes count from when it stops working, waits for you or ends`)
    expect(line).toContain('The time the PC sleeps is not counted')
    expect(line).toContain('13 to 19 processes (about 200 to 430 MB of memory of their own, measured on GitHub\'s test machines)')
    expect(line).toContain('A sign-in saved in the browser\'s own folder survives the end, and one kept only in memory, as each session\'s own page keeps it, ends with the browser')
    expect(line).toContain('a browser you started with Start browser stays until Stop browser, turning Vision off or quitting the app')
    expect(line).toContain('after Stop browser, vision calls say the browser was stopped and start nothing until you press Start browser')
    expect(line).toContain('shows Browser as Idle while nothing needs it, which is not a fault, and a moving line along the row while it starts')
    expect(line).toContain('A session on another machine uses this computer\'s browser in the same way')
  })

  it('says the Mac workaround as the code does it, and is not claimed wider than the runner\'s reading', () => {
    expect(line).toContain('wait until it ends, or press Stop browser first; vision calls then start nothing until you press Start browser, and a browser started that way stays until you stop it again')
    // The review's MAJOR 1: after Stop browser the next call does NOT start the browser again.
    expect(line).not.toMatch(/next vision call starts it|is not undone by the next call/)
    expect(line).not.toMatch(/every Mac|all Macs|fixes the Mac/i)
  })

  it('names no machine, address, user or folder', () => {
    expect(line).not.toMatch(/\d+\.\d+\.\d+\.\d+|[A-Za-z]:\\|\/Users\/|\/home\/|@[a-z]/)
  })
})

describe('the Feature Guide and the known issues', () => {
  it('the services card: the browser starts at the first call, ends after 15 minutes, a browser you started stays, Idle is not a fault', () => {
    const s = section('services')
    expect(s).toContain('the app starts the browser when an agent first uses a vision tool, not when the app starts, ends it 15 minutes after the last vision call once no session that holds a page in it is working')
    expect(s).toContain('a browser you started with Start browser stays until Stop browser, until Vision or Agent tools go off, or until the app quits')
    expect(s).toContain('After Stop browser, the next vision call does not start the browser again')
    expect(s).toContain('Idle while nothing has needed it (it starts at the first vision call, and is not a fault)')
    expect(s).toContain('Starting (with a moving line along the row)')
    expect(s).toContain('for a browser you started with Start browser, that it stays until Stop browser')
    expect(s).not.toContain(OLD_WORDS)
  })

  it('the tools card: the first call waits, a page is gone after the end, a remote session uses this computer\'s browser', () => {
    const t = section('tools')
    expect(t).toContain('it starts when a session first uses a vision tool (that call waits for it, up to 30 seconds')
    expect(t).toContain('ends 15 minutes after the last vision call')
    expect(t).toContain('the session\'s next page command says its page is gone, and vision_navigate opens one again')
    expect(t).toContain('A session on another machine uses the same browser, on this computer, in the same way')
    expect(t).toContain('A page a session opened stays while that session is working (as the session list shows it, on this computer or another machine)')
    expect(t).toContain('A sign-in a session makes in its own page is kept in memory and ends with the browser; one saved in the browser\'s own folder stays')
    expect(t).not.toContain(OLD_WORDS)
  })

  it('the known issues: a Mac, with the workaround; and a browser that could not start, with its reason', () => {
    const k = section('known-issues')
    expect(k).toContain("On a Mac, while Vision's browser runs (from an agent's first vision call until 15 minutes after the last one, or later while a session that holds a page in it is working), opening Google Chrome from the Dock, Spotlight or Finder can wake Vision's browser instead of opening yours")
    expect(k).toContain("Workaround: wait until Vision's browser ends, or press Stop browser in the MCP server row's menu in Services before you open Chrome")
    expect(k).toContain('After Stop browser, vision calls say the browser was stopped and start nothing until you press Start browser there')
    expect(k).toContain('a browser you start with Start browser stays until you press Stop browser, turn Vision or Agent tools off, or quit the app, so press Stop browser again before you next open Chrome')
    expect(k).not.toMatch(/next vision call starts it again/)
    expect(k).toContain('GitHub\'s macOS test machine')
    expect(k).toContain('opening Chrome started no Chrome of its own, and Vision\'s browser then showed as an app, with the Chrome icon in the Dock and no window')
    expect(k).toContain('A vision tool then answers that the browser could not be started, with the reason')
  })
})

describe('the other surfaces', () => {
  it('the tip, the README, the user guide and the training step say it the same way', () => {
    const tip = TIPS_LIBRARY.find((t) => t.variants.primary.title === 'Agent tools')!.variants.primary.body
    expect(tip).toContain('at the first vision call, not when it starts, ends it 15 minutes after the last one once no session holding a page in it is working')
    const readme = read('README.md')
    expect(readme).toContain('Vision on lets its browser run, starting at the first vision call and ending 15 minutes after the last once no session holding a page in it is working')
    expect(readme).not.toContain(OLD_WORDS)
    const guide = read('docs/USER_GUIDE.md')
    expect(guide).toContain('reads *Idle* until an agent first uses a vision tool')
    expect(guide).toContain('ends 15 minutes after the last vision call, once no session that holds a page in it is working; while it starts the row draws a moving line')
    expect(guide).toContain('A browser you started with Start stays until Stop, until Vision or Agent tools go off, or until the app quits')
    expect(read('src/renderer/training-steps.ts')).not.toContain(OLD_WORDS)
  })
})

describe('the running log\'s fragment', () => {
  const fragment = read('CONTEXT.d/2026-12-20-macu42-pr2-vision-on-demand.md')

  it('holds the Mac table (a, b, c, the cure that did not work) and the measured processes of each system', () => {
    expect(fragment).toContain('(a) Does the system list it as an app the Dock shows?')
    expect(fragment).toContain('(b) `open -a "Google Chrome"` while it runs')
    expect(fragment).toContain('(c) The person\'s own Chrome')
    expect(fragment).toContain('`open -n -g -j -a "Google Chrome"`')
    expect(fragment).toMatch(/\| macOS arm64 \| 13, \d+, not read \| 16, \d+, \d+ \| 0 \|/)
    expect(fragment).toMatch(/\| Windows \| 15, \d+, \d+ \| 17, \d+, \d+ \| 0 \|/)
    expect(fragment).toMatch(/\| Linux \| 19, \d+, \d+ \| 22, \d+, \d+ \| 0 \|/)
  })

  it('records the end rule, what a sign-in does, the wake, the Starting line and the accepted raise', () => {
    expect(fragment).toContain('A page an agent opened holds the browser while the session that opened it is at work')
    expect(fragment).toContain('Sign-ins.')
    expect(fragment).toContain('an idle timer that fires more than a minute after its due time is a wake')
    expect(fragment).toContain('Starting is drawn with the waiting part')
    expect(fragment).not.toContain('has not merged into the beta.42 aggregate')
    expect(fragment).toContain('notHeld 117 to 118')
    expect(fragment).toContain('accepted in review')
  })

  it('says a Vision user pays again after a gap with no session holding a page at work, not after any 15 minutes', () => {
    expect(fragment).toContain('after a gap of 15 minutes with no session holding a page at work')
    expect(fragment).not.toContain('after any 15-minute gap')
  })

  it('says what is not in the PR, and names nothing private', () => {
    expect(fragment).toContain('The browser picker, a bundled browser, an in-app browser')
    // (The rule against naming the private planning repository is tests/unit/scripts/planning-references.test.ts's.)
    expect(fragment).not.toMatch(/\d+\.\d+\.\d+\.\d+|[A-Za-z]:\\|\/Users\//i)
  })
})
