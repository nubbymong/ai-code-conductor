// 2.1.3-beta.39 (containers under machines, PR 2, the review's fixes): what a user reads about a container tab says
// what was built, in the places the first pass left stale or silent.
//   - What's New names the change of Start stopped (it used to attach to the container's main process; it now starts the
//     container when it is stopped and then opens a shell in it) and the place a config's own After connecting, run
//     command now runs (the container's login shell, not the machine);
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

  it('says where a config\'s own After connecting, run command runs now: in the container\'s login shell, before its program', () => {
    const w = warnings.find((x) => x.includes('After connecting, run'))
    expect(w, 'a warning on After connecting, run').toBeDefined()
    expect(w).toContain('container\'s login shell')
    expect(w).toContain('not on the machine')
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
    expect(ALL).not.toContain('runs first in the machine\'s login shell there, before any prompt shows, so there is no question to answer at all; when that command ends (you detach, for example), or you stop it with Ctrl-C, you are at your shell. A sudo that command calls by that name is answered with the config\'s saved sudo password through the helper (on a Mac, a saved sudo password has not been tried yet), and a config that runs in a container')
  })

  it('says a container tab\'s command runs in the container\'s login shell and its saved sudo password is the engine\'s alone', () => {
    expect(ALL).toContain('for a config that runs in a container the command runs in the container\'s login shell instead, and its saved sudo password is the container engine\'s only')
  })

  it('has a known issue for what the app\'s own tests do not show: a Mac with Docker Desktop and podman', () => {
    const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)
    const at = known.indexOf('Containers through the session helper (preview)')
    expect(at).toBeGreaterThan(-1)
    const issue = known.slice(at, at + 1200)
    expect(issue).toContain('Linux machine with Docker')
    expect(issue).toContain('Mac with Docker Desktop')
    expect(issue).toContain('podman')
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
  })
})
