// 2.1.3-beta.39 (containers under machines, PR 2, the review's fixes): what a user reads about a container tab says
// what was built, in the places the first pass left stale or silent.
//   - What's New names the change of the start-first mode (it used to attach to the container's main process; it now starts the
//     container when it is stopped and then opens a shell in it) and that a config with an After connecting, run command of
//     its own beside a container keeps the usual SSH path for now (the command runs on the machine, as before);
//   - the scope matrix is said where it is read: what the app's own tests show (a Linux machine with Docker) and what
//     is built the same way and not shown (a Mac with Docker Desktop, podman);
//   - the Feature Guide and the Runtime tip no longer describe the way in the one-way-in removed (the entry composed
//     and run after the command, in the machine's login shell).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { changelog } from '../../../src/renderer/changelog'

const flat = (s: string): string => s.replace(/\s+/g, ' ')
const ALL = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join(' ')
const entry = changelog.find((c) => c.version === '2.1.3-beta.39')!
const warnings = (entry.warnings ?? []).map(flat)
const changes = entry.changes.map((c) => flat(c.description))

describe('What\'s New (2.1.3-beta.39)', () => {
  it('names the change of the start-first mode: it starts the container and opens a shell in it, and no longer attaches to the container\'s main process', () => {
    const w = warnings.find((x) => x.includes('whose mode is to start it first'))
    expect(w, 'a warning on the start-first mode').toBeDefined()
    expect(w).toContain('main process')
    expect(w).toContain('starts the container')
  })

  it('says a config with a command of its own beside a container keeps the usual SSH path: the command runs on the machine, then the container step, as before, and does not say it runs in the container', () => {
    const w = warnings.find((x) => x.startsWith('A config that runs in a container and has an After connecting command'))
    expect(w, 'a warning on After connecting').toBeDefined()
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
    // PR 4: a Windows machine with Docker Desktop is said in the same sentence, as not tried on a real engine.
    expect(all).toMatch(/Mac with Docker Desktop, a Windows machine with Docker Desktop and podman are built the same way and have not been tried on a real engine/)
  })
})

// 2.1.3-beta.39 (containers under machines, PR 4): a container on a Windows machine goes through the helper, and a Mac's engine is looked for
// in its usual install folders. What the entry says is what the build shows: stand-ins only for the engine on Windows and on a Mac.
describe('What\'s New (2.1.3-beta.39, PR 4)', () => {
  it('says a tab in a container goes through the helper on a Windows machine too, in the highlights and in the feature', () => {
    expect(flat(entry.highlights ?? '')).toContain('On a Linux machine, a Mac or a Windows machine, a tab in a Linux container now starts through the session helper')
    const feature = changes.find((x) => x.startsWith('A tab in a container runs through the session helper.'))!
    expect(feature).toContain('on a Linux machine, a Mac or a Windows machine with a Linux container')
    expect(feature).not.toContain('A config in a container on a Windows machine keeps the usual SSH path')
    expect(feature).not.toContain('a Linux machine or a Mac with a Linux container')
  })

  it('says what a Windows machine does: Docker Desktop\'s Linux containers, no sudo, a Windows container refused, and no real engine shown', () => {
    const c = changes.find((x) => x.startsWith('A tab in a container runs through the session helper on a Windows machine too'))
    expect(c, 'a change on a Windows machine').toBeDefined()
    expect(c).toContain('Docker Desktop set to Linux containers')
    expect(c).toContain('has no sudo')
    expect(c).toContain('a saved sudo password is never used or sent for it')
    expect(c).toContain('A Windows container says Not supported')
    expect(c).toContain('against a stand-in for the engine')
    expect(c).toContain('a real engine on Windows is not shown yet')
    expect(c).not.toContain(String.fromCharCode(0x2014))
  })

  it('warns that a config in a container on a Windows machine no longer takes the usual SSH path', () => {
    const w = warnings.find((x) => x.startsWith('A tab whose config runs in a container on a Windows machine now goes through the session helper'))
    expect(w, 'a warning on a Windows machine').toBeDefined()
    expect(w).toContain('no longer takes the usual SSH path')
    expect(w).toContain('it ends when the container\'s shell ends')
    expect(w).toContain('a Windows container says Not supported')
  })

  it('names the Mac\'s engine lookup without any absolute path, and says what it does not find', () => {
    const c = changes.find((x) => x.startsWith('On a Mac, the container\'s engine is looked for in the usual install folders'))
    expect(c, 'a change on a Mac').toBeDefined()
    expect(c).toContain('Docker Desktop, Homebrew and podman')
    expect(c).toContain('.docker/bin in your home folder')
    expect(c).toContain('non-login shell')
    expect(c).toContain('said No engine')
    expect(c).toContain('An engine installed in another folder is still not found')
    expect(c).not.toMatch(/\/(?:usr|opt|Applications)\//)
    expect(c).not.toContain(String.fromCharCode(0x2014))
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
    expect(issue).toContain('After connecting command of its own')
    expect(issue).toContain('Usual SSH path')
    expect(issue).toContain('Workaround:')
    expect(issue).not.toContain(String.fromCharCode(0x2014))
  })

  it('has a known issue for what the app\'s own tests do not show: a Mac with Docker Desktop, a Windows machine with Docker Desktop and podman', () => {
    const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)
    const at = known.indexOf('Containers through the session helper (preview)')
    expect(at).toBeGreaterThan(-1)
    const issue = known.slice(at, at + 3200)
    expect(issue).toContain('Linux machine with Docker')
    expect(issue).toContain('Mac with Docker Desktop')
    expect(issue).toContain('podman')
    // PR 4: the scope matrix says what is shown and what is not: a Windows machine with Docker Desktop is built, and not tried on a real engine.
    expect(issue).toContain('a Windows machine with Docker Desktop (set to Linux containers) and podman are built the same way and have not been tried on a real engine')
    expect(issue).toContain('a stand-in for the engine stands in for it')
    // The lookup on a Mac: the engine is looked for in the usual install folders after the machine's non-login shell's own PATH (no absolute path in the text: a path in the Feature Guide is refused by app-knowledge.test.ts).
    expect(issue).toContain('non-login shell')
    expect(issue).toContain('the usual install folders of Docker Desktop, Homebrew and podman, and in .docker/bin in your home folder')
    expect(issue).not.toMatch(/\/(?:usr|opt|Applications)\//)
    expect(issue).not.toContain('wait for the Mac and Windows container step')
    // A Windows machine has no sudo, runs the engine as the account does, and refuses a Windows container.
    expect(issue).toContain('A Windows machine has no sudo')
    expect(issue).toContain('a saved sudo password is never used or sent for it')
    expect(issue).toContain('a Windows container (Docker Desktop set to Windows containers) says Not supported')
    expect(issue).toContain('put the engine (or a link to it) in one of those folders, or on the account\'s Path on Windows')
    // The sudo way is named by what a test shows, and a missing or refused password is Needs sudo password, not No engine.
    expect(issue).toContain('Needs sudo password, with Edit config')
    expect(issue).toContain('Workaround:')
    expect(issue).not.toContain(String.fromCharCode(0x2014))
  })
})

// 2.1.3-beta.39 (PR 4): a container on a Windows machine is not on the usual SSH path any more, anywhere a reader finds it.
describe('the Feature Guide, the route points and the guides after PR 4', () => {
  it('says a container goes through the helper on a Linux machine, a Mac or a Windows machine, and what a Windows machine does', () => {
    expect(ALL).toContain('runs through the helper too, on a Linux machine, a Mac or a Windows machine, with a Linux container:')
    expect(ALL).toContain('On a Linux machine, a Mac or a Windows machine with a Linux container, from 2.1.3-beta.39')
    expect(ALL).toContain('On a Windows machine the container\'s engine is Docker Desktop\'s (or podman\'s), found in the folders of the account\'s Path and in Docker Desktop\'s own and run as the account runs it: there is no sudo there, so a saved sudo password is never used or sent for a container on a Windows machine, and a Windows container says Not supported.')
    expect(ALL).not.toContain('Not through the helper yet is a config in a container on a Windows machine')
    expect(ALL).not.toContain('on a Linux machine or a Mac with a Linux container')
  })

  it('has no known issue that sends a container on a Windows machine to the usual SSH path', () => {
    const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)
    expect(known).not.toContain('does not run in a container on a Windows machine yet')
    expect(known).not.toContain('Remote sessions on the usual SSH path (from 2.1.3-beta.38): a Claude Code tab whose config runs in a container')
    expect(ALL).not.toContain('which a container config takes only on a Windows machine')
    expect(known.split('which a container config takes only with a command of its own from 2.1.3-beta.39').length - 1).toBe(3)
  })

  it('lists, among a Windows machine\'s tabs on the usual SSH path, only a container config with a command of its own beside the container', () => {
    const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)
    const at = known.indexOf('on a Windows machine you added, a few tabs keep the usual SSH path')
    expect(at).toBeGreaterThan(-1)
    const issue = known.slice(at, at + 2400)
    expect(issue).toContain('a config in a container with a command of its own beside the container; and a post-connect command that opens a shell')
    expect(issue).toContain('Workaround: do what the line says. Take the command out of a container config, or pick the machine\'s own row under Machine;')
    expect(issue).not.toContain('a config in a container; and a post-connect command')
    expect(ALL).toContain('): a container config with a command of its own beside the container; and a post-connect command that opens a shell')
    expect(ALL).toContain('Where the helper cannot take it (a machine not added or not checked, a password sign-in the app cannot run here, a container beside a post-connect command of its own,')
  })

  it('the route points: a container on a Windows machine is off the not-yet list, and on the list of what goes through the helper', () => {
    expect(REMOTE_ROUTE_POINTS[0]).toContain('runs through the session helper the app places in the container, on a Linux machine, a Mac or a Windows machine with a Linux container')
    expect(REMOTE_ROUTE_POINTS[0]).not.toContain('on a Linux machine or a Mac with a Linux container')
    const notYet = REMOTE_ROUTE_POINTS.find((p) => p.startsWith('Not through the helper yet: '))!
    expect(notYet.startsWith('Not through the helper yet: an account of its own and a code review run on the machine for a tab in a container (it runs on the container\'s own sign-in), and a code review on any machine but a Linux x86-64 one (')).toBe(true)
    expect(notYet).not.toContain('a config in a container on a Windows machine')
  })

  it('the user guide and README: no container on a Windows machine on the usual SSH path', () => {
    const guide = flat(readFileSync(resolve(__dirname, '../../../docs/USER_GUIDE.md'), 'utf8'))
    const readme = flat(readFileSync(resolve(__dirname, '../../../README.md'), 'utf8'))
    expect(guide).toContain('goes through the helper too, on a Linux machine, a Mac or a Windows machine: the app')
    expect(guide).toContain('A container on a Windows machine goes through the helper too, as Docker Desktop\'s Linux containers do, and has no sudo: a saved sudo password is never used or sent for it.')
    expect(guide).not.toContain('A config in a container on a Windows machine keeps the usual SSH path')
    expect(guide).not.toContain('so does a config whose Runtime is a container on a Windows machine')
    expect(guide).not.toContain('A few saved shapes the helper cannot run yet (a config in a container on a Windows machine,')
    expect(guide).not.toContain('helper cannot run there (a container, a cmd.exe command')
    expect(readme).not.toContain('(a container, or a cmd.exe command that holds %, among them)')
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
    // PR 4: a Windows machine is named with the Linux machine and the Mac.
    expect(body).toContain('On a Linux machine, a Mac or a Windows machine, the session helper is placed in the container for the session')
  })

  it('the sudo and containers tip: a Windows machine goes through the helper, has no sudo, and refuses a Windows container', () => {
    const body = flat(TIPS_LIBRARY.find((t) => t.id === 'tip.remote-sudo-and-containers')!.variants.primary.body)
    expect(body).toContain('goes through the helper too, on a Linux machine, a Mac or a Windows machine:')
    expect(body).toContain('A container on a Windows machine has no sudo: its engine runs as the account runs it, and a Windows container says **Not supported**.')
    expect(body).not.toContain('A config in a container on a Windows machine keeps the usual SSH path')
  })
})

// 2.1.3-beta.39 (containers under machines, PR 4), the review's fixes: what a user and a reviewer read says what the code does.
describe('the review of PR 4: the sudo and containers tip, the saved password, and the docs', () => {
  it('the sudo tip says a config with a command of its own beside its Runs on keeps the usual SSH path for now, as the Runtime tip and the route points say, and not that the command runs in the container', () => {
    const body = flat(TIPS_LIBRARY.find((t) => t.id === 'tip.remote-sudo-and-containers')!.variants.primary.body)
    expect(body).not.toContain('your command runs first in the container\'s shell')
    expect(body).not.toMatch(/command runs[^.]*in the container/)
    expect(body).toContain('keeps the usual SSH path for now: the command runs on the machine, then the container step')
    expect(REMOTE_ROUTE_POINTS[0]).toContain('keeps the usual SSH path')
  })

  it('no surface says the saved sudo password is "never read" on a Windows machine: it still arrives with the start and is never used, sent or logged there', () => {
    const everything = [
      ALL, ...changes, flat(entry.highlights ?? ''),
      ...TIPS_LIBRARY.map((t) => flat(t.variants.primary?.body ?? "")),
      flat(readFileSync(resolve(__dirname, '../../../docs/USER_GUIDE.md'), 'utf8')),
      flat(readFileSync(resolve(__dirname, '../../../README.md'), 'utf8')),
    ].join(' ')
    expect(everything).not.toMatch(/sudo password is never read for/)
    expect(everything).toContain('a saved sudo password is never used or sent for it')
  })

  it('the protocol says where Docker Desktop\'s folder is (the machine\'s Program Files, not the account\'s) and that the exec wrapper is a fixed one around the closed list\'s scripts, not on the list', () => {
    const protocol = flat(readFileSync(resolve(__dirname, '../../../docs/remote/helper-protocol.md'), 'utf8'))
    expect(protocol).toContain('Docker Desktop\'s own folder under the machine\'s Program Files')
    expect(protocol).not.toContain('under the account\'s program files')
    expect(protocol).toContain('a fixed exec wrapper around the closed list\'s scripts')
    expect(protocol).not.toMatch(/exec wrapper[^.]*on the closed script list/)
    expect(protocol).toMatch(/a saved sudo password is not used, not sent and not logged/)
  })

  it('the threat model names that the engine folders also feed sudo\'s engine lookup where sudo keeps the caller\'s PATH, and the ADR\'s Linux claim is true of the facts as well as the execs', () => {
    const model = flat(readFileSync(resolve(__dirname, '../../../docs/remote/helper-threat-model.md'), 'utf8'))
    expect(model).toContain('same folder list also feeds sudo\'s own lookup of the engine, on a machine whose sudo keeps the caller\'s PATH')
    // The exec wrapper is a fixed wrapper around the closed list's scripts, not a script on it (the facts script is).
    expect(model).toContain('a fixed exec wrapper around the closed list\'s scripts')
    expect(model).not.toContain('both from the closed script list and from checked values only')
    const adr = flat(readFileSync(resolve(__dirname, '../../../architecture/decisions/2026-12-15-adr-054-a-container-is-an-entry-under-its-machine.md'), 'utf8'))
    expect(adr).toContain('the facts script adds the folders only where uname says Darwin')
    expect(adr).toContain('also feeds sudo\'s own lookup of the engine')
  })
})

// 2.1.3-beta.39 (CFG39 PR 2, the review round): no screen adds or edits a container's settings until the Machines page does, a
// listed one's included, and the known issue says so with the one workaround there is (an exec line, for a container not listed).
describe('the known issue of a container\'s settings (CFG39 PR 2)', () => {
  const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)
  const at = known.indexOf('A container\'s settings cannot be set in the app yet (from 2.1.3-beta.39)')
  const issue = at === -1 ? '' : known.slice(at, at + 2000)

  it('says no row of the editor and no page sets a container\'s settings, a listed one\'s included', () => {
    expect(at).toBeGreaterThan(-1)
    expect(issue).toContain('and the Machines page does not add or edit a container yet')
    expect(issue).toContain('One that is not listed cannot be picked, and a listed one\'s engine, mode, shell and sudo cannot be changed')
  })

  it('gives the workaround for a container that is not listed and says there is none for a listed one, with the reason', () => {
    expect(issue).toContain('Workaround for a container that is not listed')
    expect(issue).toContain('For a listed container whose settings are wrong there is no workaround in the app yet')
    expect(issue).toContain('the machine\'s entry is what a start reads')
  })
})
