// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (#840): a start needs no key press.
 *
 * launchIsolatedApp pressed Escape three times once the shell had drawn, whether anything stood over it or not. On Windows runners the first
 * press at times got no answer (the key never reached the page), and the start failed there although nothing needed closing. The case here is
 * the start itself, its app a stand-in whose page answers every read and acknowledges no key press. Then what the start does in place of the
 * presses (boot-surfaces.ts): the button of each surface an Escape press closed, on stand-in pages, and each surface's marks as the app's
 * own components write them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { _electron } from '@playwright/test'
import { launchIsolatedApp } from '../e2e/helpers/electron-app'
import { BOOT_SURFACES, closeBootSurfaces, closeStandingSurface } from '../e2e/helpers/boot-surfaces'
import { LaunchStallError, PRESS_ANSWER_MS, pressOrRead, type StallCalls } from '../e2e/helpers/launch-stall'

vi.mock('@playwright/test', () => ({
  _electron: { launch: vi.fn() },
  test: { info: () => { throw new Error('not in a Playwright test') } },
}))

/** An app whose page answers every read, with nothing standing over the shell, and acknowledges no key press. */
function deafApp() {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  const press = vi.fn((_key: string) => held)
  const page = {
    keyboard: { press },
    waitForLoadState: async () => {},
    waitForSelector: async () => {},
    waitForTimeout: (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) }),
    evaluate: async () => null,
  }
  const child = Object.assign(new EventEmitter(), { pid: undefined, exitCode: null, signalCode: null, stdio: [], stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true })
  const app = { process: () => child, firstWindow: async () => page, evaluate: async () => null }
  return { app, press, release: () => release() }
}

let scratch = ''

beforeEach(() => {
  // The start makes its data folder, and sweeps stale ones, under the temp folder: one of this test's own.
  scratch = mkdtempSync(join(tmpdir(), 'ccc-unit-boot-'))
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) vi.stubEnv(name, scratch)
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(scratch, { recursive: true, force: true })
})

describe('launchIsolatedApp on a page that acknowledges no key press', () => {
  it('reaches ready, and has pressed no key', async () => {
    const stand = deafApp()
    vi.mocked(_electron.launch).mockResolvedValue(stand.app as never)
    const steps: string[] = []
    let done = false
    const start = launchIsolatedApp({ probe: { step: (name) => { steps.push(name) } } }).then((ctx) => { done = true; return ctx })
    try {
      // Well under the 10 s a press is given: a start that waits on a key is still waiting here.
      await vi.advanceTimersByTimeAsync(5_000)
      expect(done, `the start is still waiting on a key, at the step ${steps[steps.length - 1]}`).toBe(true)
      expect(stand.press).not.toHaveBeenCalled()
      expect(steps[steps.length - 1]).toBe('ready')
    } finally {
      // A start that does wait on a key is let finish, so that nothing of it is left running.
      stand.release()
      await vi.advanceTimersByTimeAsync(5_000)
      await start
    }
  })
})

describe('closeBootSurfaces, the step in place of the presses', () => {
  it('goes on at once on a page that acknowledges no key press, where the press the start made waits out its limit and throws', async () => {
    const stand = deafApp()
    const page = await stand.app.firstWindow()
    const never = () => new Promise<never>(() => {})
    const calls: StallCalls = {
      press: () => page.keyboard.press('Escape'), main: never, renderer: never, nativeKey: never, devtoolsKey: never, frames: never,
      processes: never, appLog: never, keep: never, scrub: (text) => text, step: () => {},
    }
    let thrown: unknown
    const old = pressOrRead(calls, 'Escape 1 of 3').catch((err: unknown) => { thrown = err })
    await expect(closeBootSurfaces(page as never)).resolves.toEqual([])
    expect(stand.press).toHaveBeenCalledTimes(1) // the old step's, not the new one's
    await vi.advanceTimersByTimeAsync(PRESS_ANSWER_MS - 1)
    expect(thrown).toBeUndefined()
    await vi.advanceTimersByTimeAsync(120_000)
    await old
    expect(thrown).toBeInstanceOf(LaunchStallError)
    stand.release()
  })

  it('presses until nothing stands, ten times at the most', async () => {
    const answers = ['one', 'one', 'two', null]
    const page = { evaluate: vi.fn(async () => answers.shift() ?? null), waitForTimeout: vi.fn(async () => {}) }
    await expect(closeBootSurfaces(page as never)).resolves.toEqual(['one', 'one', 'two'])
    expect(page.evaluate).toHaveBeenCalledTimes(4)
    const stuck = { evaluate: vi.fn(async () => 'stuck'), waitForTimeout: vi.fn(async () => {}) }
    await expect(closeBootSurfaces(stuck as never)).resolves.toHaveLength(10)
    expect(stuck.evaluate).toHaveBeenCalledTimes(10)
  })

  it('goes on when the page gives the read no answer, or refuses it', async () => {
    const said: string[] = []
    const warn = vi.spyOn(console, 'warn').mockImplementation((line: unknown) => { said.push(String(line)) })
    const silent = closeBootSurfaces({ evaluate: () => new Promise(() => {}), waitForTimeout: async () => {} } as never)
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(silent).resolves.toEqual([])
    await expect(closeBootSurfaces({ evaluate: async () => { throw new Error('closed') }, waitForTimeout: async () => {} } as never)).resolves.toEqual([])
    expect(said).toEqual(['[e2e] the first-run surfaces were not read: no answer', '[e2e] the first-run surfaces were not read: threw'])
    warn.mockRestore()
  })
})

/** Each surface as its component draws it (the marks the step reads), with a second button that must not be pressed. */
const DRAWN: Record<string, { html: string; file: string; marks: string[] }> = {
  'the conversation indexing notice': {
    html: '<div aria-labelledby="logging-consent-heading"><button>Skip indexing</button><button data-own>Keep indexing</button></div>',
    file: 'components/LoggingConsentPrompt.tsx', marks: ['labelledBy="logging-consent-heading"', 'Keep indexing'],
  },
  'the GitHub sidebar notice': {
    html: '<div aria-labelledby="github-onboarding-title"><button data-own> Later </button><button>Set up now</button></div>',
    file: 'components/github/onboarding/OnboardingModal.tsx', marks: ['labelledBy="github-onboarding-title"', 'Later'],
  },
  'the welcome walkthrough': {
    html: '<div role="dialog" aria-label="Welcome walkthrough"><button aria-label="Expand walkthrough"></button><button data-own aria-label="Close walkthrough">x</button></div>',
    file: 'components/TrainingWalkthrough.tsx', marks: ['role="dialog"', "'Welcome walkthrough'", 'aria-label="Close walkthrough"'],
  },
  'the app tour': {
    html: '<div role="dialog" aria-label="App tour"><button data-own>Skip tour</button><button>Next</button></div>',
    file: 'components/GuidedTour.tsx', marks: ['role="dialog"', 'aria-label="App tour"', 'Skip tour'],
  },
  'the Codex introduction': {
    html: '<div><button data-own data-testid="hc-skip">Skip</button><button>Next</button></div>',
    file: 'onboarding/HelloCodex.tsx', marks: ['data-testid="hc-skip"'],
  },
  'the Codex replacement page': {
    html: '<div><button data-own data-testid="codex-replace-not-now">Not now</button><button>Add a Codex account</button></div>',
    file: 'onboarding/CodexReplacePage.tsx', marks: ['data-testid="codex-replace-not-now"'],
  },
  'the new account prompt': {
    html: '<div aria-labelledby="new-account-heading"><button aria-label="Dismiss"></button><button data-own>Not now</button><button>Add account</button></div>',
    file: 'components/NewAccountPrompt.tsx', marks: ['labelledBy="new-account-heading"', 'Not now'],
  },
}

/** Draws the surfaces named, and keeps what was clicked: each button's words, or 'own' for a surface's own. */
function draw(...names: string[]): string[] {
  document.body.innerHTML = names.map((n) => DRAWN[n].html).join('')
  const clicked: string[] = []
  for (const b of Array.from(document.querySelectorAll('button'))) b.addEventListener('click', () => { clicked.push(b.hasAttribute('data-own') ? 'own' : String(b.textContent)) })
  return clicked
}

describe('closeStandingSurface, in the page', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('knows every surface drawn here, and no other', () => {
    expect(BOOT_SURFACES.map((s) => s.name)).toEqual(Object.keys(DRAWN))
  })

  it.each(Object.keys(DRAWN))('presses the button of %s and no other', (name) => {
    const clicked = draw(name)
    expect(closeStandingSurface(BOOT_SURFACES)).toBe(name)
    expect(clicked).toEqual(['own'])
  })

  it.each(Object.entries(DRAWN))('reads %s by marks its component writes', (_name, drawn) => {
    const source = readFileSync(resolve(__dirname, '../../src/renderer', drawn.file), 'utf8')
    for (const mark of drawn.marks) expect(source, mark).toContain(mark)
  })

  it('presses nothing when none stands: the Resume sessions window and the onboarding pages do not close on Escape', () => {
    document.body.innerHTML = '<div role="dialog" aria-labelledby="resume-window-title"><button>Resume</button></div><div class="ob-root"><button>Continue</button></div>'
    const clicked: string[] = []
    for (const b of Array.from(document.querySelectorAll('button'))) b.addEventListener('click', () => { clicked.push(String(b.textContent)) })
    expect(closeStandingSurface(BOOT_SURFACES)).toBeNull()
    expect(clicked).toEqual([])
  })

  it('takes one surface at a time, and passes one whose button it does not find', () => {
    const clicked = draw('the conversation indexing notice', 'the app tour')
    expect(closeStandingSurface(BOOT_SURFACES)).toBe('the conversation indexing notice')
    expect(clicked).toEqual(['own'])
    document.querySelector('[aria-labelledby="logging-consent-heading"]')?.replaceChildren()
    expect(closeStandingSurface(BOOT_SURFACES)).toBe('the app tour')
    expect(clicked).toEqual(['own', 'own'])
  })
})

/** One press of Escape, and the wait a loop around it takes. */
const PRESS = String.raw`await\s+[\w.()]*keyboard\.press\(\s*['"]Escape['"]\s*\)\s*;?`
const WAIT = String.raw`(?:\s*await\s+[\w.()]*waitForTimeout\(\s*\d+\s*\)\s*;?)?`

/** A `for` loop that does nothing but press Escape, the loop every start used to run. A press has no limit of its own, so one that gets no
 *  answer holds a whole hook or test and keeps no reading (#840). A loop that does something else between its presses is a spec's own doing. */
const ESCAPE_ONLY_LOOP = new RegExp(String.raw`for\s*\([^)]*\)\s*(?:\{\s*` + PRESS + WAIT + String.raw`\s*\}|` + PRESS + ')')

describe('no spec presses Escape in a loop after its start', () => {
  it('finds the loop as it was written, with and without braces, and not a loop that does something between its presses', () => {
    expect("for (let i = 0; i < 3; i++) { await page().keyboard.press('Escape'); await page().waitForTimeout(200) }").toMatch(ESCAPE_ONLY_LOOP)
    expect("for (let i = 0; i < 4; i++) {\n  await page.keyboard.press('Escape')\n  await page.waitForTimeout(200)\n}").toMatch(ESCAPE_ONLY_LOOP)
    expect("for (let i = 0; i < 4; i++) await ctx.page.keyboard.press('Escape')").toMatch(ESCAPE_ONLY_LOOP)
    expect("for (const row of rows) { await row.click(); await page().keyboard.press('Escape') }").not.toMatch(ESCAPE_ONLY_LOOP)
    expect("for (const row of rows) { await page().keyboard.press('Escape'); await expect(row).toBeHidden() }").not.toMatch(ESCAPE_ONLY_LOOP)
  })

  it('finds none in tests/e2e: what stands at a start is closed by launchIsolatedApp itself (boot-surfaces.ts)', () => {
    const dir = resolve(__dirname, '../e2e')
    const specs = readdirSync(dir).filter((name) => name.endsWith('.spec.ts'))
    expect(specs.length).toBeGreaterThan(20)
    expect(specs.filter((name) => ESCAPE_ONLY_LOOP.test(readFileSync(join(dir, name), 'utf8')))).toEqual([])
  })
})
