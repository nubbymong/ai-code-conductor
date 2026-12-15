// 2.1.3-beta.39 (containers under machines, PR 2, the review's fixes): what a user reads about a container tab says
// what was built, in the places the first pass left stale or silent.
//   - What's New names the change of Start stopped (it used to attach to the container's main process; it now starts the
//     container when it is stopped and then opens a shell in it) and that a config with an After connecting, run command of
//     its own beside a container keeps the usual SSH path for now (the command runs on the machine, as before);
//   - the scope matrix is said where it is read: what the app's own tests show (a Linux machine with Docker) and what
//     is built the same way and not shown (a Mac with Docker Desktop, podman);
//   - the Feature Guide and the Runtime tip no longer describe the way in the one-way-in removed (the entry composed
//     and run after the command, in the machine's login shell).
import { describe, it, expect } from 'vitest'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { changelog } from '../../../src/renderer/changelog'

const flat = (s: string): string => s.replace(/\s+/g, ' ')
const ALL = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join(' ')
const entry = changelog.find((c) => c.version === '2.1.3-beta.39')!
const warnings = (entry.warnings ?? []).map(flat)
const changes = entry.changes.map((c) => flat(c.description))

describe('What\'s New (2.1.3-beta.39)', () => {
  it('names the change of Start stopped: it starts the container and opens a shell in it, and no longer attaches to the container\'s main process', () => {
    const w = warnings.find((x) => x.includes('Start stopped'))
    expect(w, 'a warning on Start stopped').toBeDefined()
    expect(w).toContain('main process')
    expect(w).toContain('starts the container')
  })

  it('says a config with a command of its own beside a container keeps the usual SSH path: the command runs on the machine, then the container step, as before, and does not say it runs in the container', () => {
    const w = warnings.find((x) => x.startsWith('A config that runs in a container (its Runtime) and has an After connecting, run'))
    expect(w, 'a warning on After connecting, run').toBeDefined()
    expect(w).toContain('keeps the usual SSH path')
    expect(w).toContain('runs on the machine and then the container step runs, as before')
    expect(w).not.toContain('container\'s login shell')
    expect(w).not.toMatch(/runs in the container/)
  })

  it('says an engine that needs a sudo password the config does not save, or the machine refuses, is Needs sudo password with Edit config, and the saved password goes nowhere but the machine\'s sudo', () => {
    const all = changes.join(' ')
    expect(all).toContain('Needs sudo password, with Edit config')
    expect(all).toContain('goes nowhere else')
    expect(all).not.toContain('says No engine and says so')
  })

  it('says what its own tests show and what is built the same way and not shown', () => {
    const all = [flat(entry.highlights ?? ''), ...changes].join(' ')
    expect(all).toContain('Linux machine with Docker')
    expect(all).toMatch(/Mac with Docker Desktop[^.]*podman[^.]*not (?:been )?tried|podman[^.]*Mac with Docker Desktop[^.]*not (?:been )?tried/)
  })
})

describe('the Feature Guide', () => {
  it('no longer says a config that runs in a container enters it after the command in the machine\'s login shell', () => {
    expect(ALL).not.toContain('a config that runs in a container enters it after that command')
    expect(ALL).not.toContain('and a config that runs in a container enters it after that command')
  })

  it('says a config with a command of its own beside a container keeps the usual SSH path, and its saved sudo password is the engine\'s alone', () => {
    expect(ALL).toContain('a config that runs in a container and has a command of its own keeps the usual SSH path for now, and its saved sudo password is the container engine\'s only')
    expect(ALL).not.toContain('the command runs in the container\'s login shell instead')
    expect(ALL).not.toContain('in a container config it runs first, inside the container\'s login shell')
  })

  it('has a known issue for the held command: the usual SSH path, the toast says so, and what to change', () => {
    const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)
    const at = known.indexOf('Remote sessions on the usual SSH path (from 2.1.3-beta.39)')
    expect(at).toBeGreaterThan(-1)
    const issue = known.slice(at, at + 1400)
    expect(issue).toContain('After connecting, run command of its own')
    expect(issue).toContain('Usual SSH path')
    expect(issue).toContain('Workaround:')
    expect(issue).not.toContain(String.fromCharCode(0x2014))
  })

  it('has a known issue for what the app\'s own tests do not show: a Mac with Docker Desktop and podman', () => {
    const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)
    const at = known.indexOf('Containers through the session helper (preview)')
    expect(at).toBeGreaterThan(-1)
    const issue = known.slice(at, at + 2000)
    expect(issue).toContain('Linux machine with Docker')
    expect(issue).toContain('Mac with Docker Desktop')
    expect(issue).toContain('podman')
    // The likely cause of No engine on a Mac, and the stand-in that follows from it: the engine is looked up on the PATH of the
    // machine's non-login shell, where the folders Homebrew and Docker Desktop install into are usually missing (the Mac and Windows
    // container step lifts it). The text names no folder: a path in the Feature Guide is refused by app-knowledge.test.ts.
    expect(issue).toContain('non-login shell')
    expect(issue).toContain('put the engine on that shell\'s PATH, or wait for the Mac and Windows container step')
    // The sudo way is named by what a test shows, and a missing or refused password is Needs sudo password, not No engine.
    expect(issue).toContain('Needs sudo password, with Edit config')
    expect(issue).toContain('Workaround:')
    expect(issue).not.toContain(String.fromCharCode(0x2014))
  })
})

describe('the Runtime tip', () => {
  it('no longer says the app composes and runs the command: the helper is placed in the container', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.container-runtime')!
    const body = flat(tip.variants.primary.body)
    expect(body).not.toContain('The app composes and runs the command.')
    expect(body).toContain('the session helper is placed in the container')
    // The command: a config with one beside a container keeps the usual SSH path for now; it does not run in the container's shell.
    expect(body).toContain('keeps the usual SSH path for now')
    expect(body).not.toContain('runs in the container\'s login shell, before the program')
  })
})
