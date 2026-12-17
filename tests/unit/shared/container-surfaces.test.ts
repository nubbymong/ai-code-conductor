// 2.1.3-beta.39 (containers under machines, PR 2, the review's fixes): what a user reads about a container tab says
// what was built, in the places the first pass left stale or silent.
//   - What's New names the change of Start stopped (it used to attach to the container's main process; it now starts the
//     container when it is stopped and then opens a shell in it) and, from lane CPC39, that a config with an After
//     connecting, run command of its own beside a container runs it on the machine first, as a step of its own, and enters the
//     container only on exit status 0 (it kept the usual SSH path until then);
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
  it('names the change of Start stopped: it starts the container and opens a shell in it, and no longer attaches to the container\'s main process', () => {
    const w = warnings.find((x) => x.includes('Start stopped'))
    expect(w, 'a warning on Start stopped').toBeDefined()
    expect(w).toContain('main process')
    expect(w).toContain('starts the container')
  })

  // 2.1.3-beta.39, lane CPC39: the command runs on the machine first, as a step of its own, and the container is entered only on exit status 0.
  it('says a config with a command of its own beside a container runs it on the machine first, as a step, and enters the container only on exit status 0; a failed command says Command failed, with Retry; what the command cannot do is named', () => {
    const w = warnings.find((x) => x.startsWith('A config that runs in a container (its Runs on) and has an After connecting command of its own'))
    expect(w, 'a warning on After connecting').toBeDefined()
    expect(w).toContain('now runs that command on the machine first, as a step of its own through the session helper, and starts the container only when the command ends with exit status 0')
    expect(w).toContain('A command that fails says Command failed, with Retry, keeps its output above, and starts nothing in the container')
    expect(w).toContain('The saved sudo password never reaches the command, so a sudo in it asks in the terminal')
    expect(w).toContain('does not reach the container\'s engine')
    expect(w).toContain('DOCKER_HOST')
    expect(w).toContain('A config that names its container on its machine runs its command on the machine too.')
    expect(w).not.toContain('keeps the usual SSH path')
    expect(w).not.toContain('A later beta')
    expect(w).not.toMatch(/runs in the container/)
    expect(w).not.toContain(String.fromCharCode(0x2014))
  })

  it('no longer sends the one who relied on Start stopped\'s output to a path that keeps the usual SSH path', () => {
    const w = warnings.find((x) => x.includes('Start stopped'))!
    expect(w).not.toContain('usual SSH path')
    // An attach in After connecting is a step that holds the tab until the container's main process ends: the words promise only the order.
    expect(w).toContain('run its command from After connecting instead, which runs on the machine first (the next note), before the tab enters the container')
    expect(w).not.toContain('where it attaches as before')
  })

  it('says it in the highlights and the warning, and in no change line of its own: a fix of a path this beta ships first is no entry, and the warning already says the step', () => {
    expect(flat(entry.highlights ?? '')).toContain('A config\'s own After connecting command beside its container now runs on the machine first, and the container opens only when it succeeds.')
    expect(changes.find((x) => x.startsWith('A container config\'s own After connecting command runs on its machine first'))).toBeUndefined()
    expect(changes.find((x) => x.startsWith('On a Mac whose saved record says another system'))).toBeUndefined()
    expect(changes.join(' ')).not.toContain('The app\'s own tests run it on real shells')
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

  it('says a config with a command of its own beside a container runs it on the machine first, and its saved sudo password is the engine\'s alone, never given to that command', () => {
    expect(ALL).toContain('a config that runs in a container and has a command of its own runs that command on the machine first, as a step of its own, and enters the container only when it ends with exit status 0 (see Remote sessions); its saved sudo password is the container engine\'s only, read by the machine\'s sudo and going nowhere else, never given to that command')
    expect(ALL).toContain('runs the command on the machine first, as a step of its own through the session helper, and enters the container only when the command ends with exit status 0; a command that fails says Command failed, with Retry, and nothing is started in the container')
    expect(ALL).not.toContain('a config that runs in a container and has a command of its own keeps the usual SSH path')
    expect(ALL).not.toContain('A config in a container with a command of its own beside its Runs on keeps the usual SSH path on any machine for now')
    expect(ALL).not.toContain('a later beta runs the command on the machine first')
    expect(ALL).not.toContain('with the config\'s post-connect command run first in the container\'s login shell')
    expect(ALL).not.toContain('the command runs in the container\'s login shell instead')
    expect(ALL).not.toContain('in a container config it runs first, inside the container\'s login shell')
  })

  // Each thing that differs from 2.1.2 is its own known issue with its own workaround (the sudo and the exports were one entry, and a review asked for two).
  const knownIssue = (title: string): string => {
    const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)
    expect(known).not.toContain('Remote sessions on the usual SSH path (from 2.1.3-beta.39)')
    const at = known.indexOf(title)
    expect(at, title).toBeGreaterThan(-1)
    // An entry runs to the next one (each starts, after a full stop, at a title with its own version).
    const rest = known.slice(at + title.length)
    const next = rest.search(/(?<=\.) [A-Z][^:]{8,120} \(from 2\.1\.3-beta\.\d+\): /)
    return known.slice(at, next < 0 ? at + title.length + 2400 : at + title.length + next)
  }

  it('has a known issue for the command that runs on the machine: its order and failure, what the step ends that 2.1.2\'s machine shell kept, and the Windows AutoRun difference, each with its workaround', () => {
    const issue = knownIssue('A container config\'s command on the machine (from 2.1.3-beta.39):')
    expect(issue).toContain('After connecting command')
    expect(issue).toContain('exit status 0')
    expect(issue).toContain('Command failed, with Retry')
    // The step ends what the command left running in the background: 2.1.2's machine shell lived on around the container.
    expect(issue).toContain('a process the command leaves running in the background')
    expect(issue).toContain('is ended with the step, before the container opens')
    expect(issue).toContain('docker compose up -d')
    expect(issue).toContain('systemd-run')
    expect(issue).toContain('scheduled task on Windows')
    // cmd.exe's AutoRun is not run by the step (/d), which a typed line ran.
    expect(issue).toContain('AutoRun')
    expect(issue).toContain('Workaround:')
    expect(issue).toContain('; true')
    expect(issue).not.toContain('Usual SSH path')
    expect(issue).not.toContain(String.fromCharCode(0x2014))
  })

  it('has a known issue for a sudo in that command: it asks in the terminal, and what to do instead', () => {
    const issue = knownIssue('A sudo in a container config\'s command (from 2.1.3-beta.39):')
    expect(issue).toContain('asks in the terminal')
    expect(issue).toContain('never reaches the command')
    expect(issue).toContain('Workaround:')
    expect(issue).toContain('Needs sudo')
    expect(issue).toContain('NOPASSWD')
    expect(issue).not.toContain('DOCKER_HOST')
    expect(issue).not.toContain(String.fromCharCode(0x2014))
  })

  it('has a known issue for what that command exports: it does not reach the engine, and where to set it so a command run over ssh reads it', () => {
    const issue = knownIssue('What a container config\'s command exports (from 2.1.3-beta.39):')
    expect(issue).toContain('DOCKER_HOST')
    expect(issue).toContain('does not reach the container\'s engine')
    expect(issue).toContain('Workaround:')
    // Where a command run over ssh reads it: zsh's .zshenv, and bash's .bashrc ABOVE the early return of a shell that is not interactive (Debian and Ubuntu's default has one); never a login-only file.
    expect(issue).toContain('.zshenv')
    expect(issue).toContain('.bashrc')
    expect(issue).toContain('above the line that returns early when the shell is not interactive')
    // .profile is named only to say it is not read there.
    expect(issue).toContain('a login-only file such as .profile is not read there')
    // A login shell of another sh-family kind reads no start-up file for a command run over ssh, and a Windows machine reads no profile (the engine's exec is a PowerShell started with -NoProfile): each is told what holds there.
    expect(issue).toContain('A machine whose login shell is sh, dash, ksh or mksh reads no start-up file for a command run over ssh')
    expect(issue).toContain('there use the machine\'s own environment, for example the environment file under /etc on a Linux machine or the account\'s .ssh/environment file where sshd permits it.')
    // The command cannot hand a variable on, so it is never named as the place.
    expect(issue).not.toContain('let the command set what it needs itself')
    // sudo's env_reset drops the variables; a Docker context is the way there, and what undoes one or sets it aside is said.
    expect(issue).toContain('With Needs sudo on, sudo drops these variables unless the machine\'s sudoers keeps them')
    expect(issue).toContain('make a Docker context for it (docker context create) and make it the default (docker context use), both with sudo where Needs sudo is on')
    expect(issue).toContain('it counts while neither DOCKER_HOST nor DOCKER_CONTEXT is set')
    expect(issue).toContain('Docker Desktop can put its own context back when it starts')
    // Podman on a Linux machine runs there itself and follows no connection unless containers.conf says remote.
    expect(issue).toContain('on a Linux machine it also needs remote = true under [engine] in containers.conf')
    expect(issue).toContain('On a Windows machine no profile is read either')
    expect(issue).toContain('set it as a user environment variable on that machine (setx, or System Properties)')
    expect(issue).not.toContain('asks in the terminal')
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
    // A container config takes the usual path only where the helper cannot take its tab at all, no longer for its command.
    expect(known).not.toContain('which a container config takes only with a command of its own from 2.1.3-beta.39')
    expect(known.split('which a container config takes only where the session helper cannot take its tab (see Remote sessions through the session helper)').length - 1).toBe(3)
  })

  it('says what a Windows machine\'s post-connect command that opens a shell does (Opens a shell, from LEG39 PR 4), and a container config with a command is not on it', () => {
    const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)
    const at = known.indexOf('on a Windows machine you added, a post-connect command that opens a shell or a session of its own')
    expect(at).toBeGreaterThan(-1)
    const issue = known.slice(at, at + 2400)
    expect(issue).toContain('starts nothing, for Claude Code and for')
    expect(issue).toContain('alike, and the tab says Opens a shell, with Edit config')
    expect(issue).toContain('Workaround: do what the line says. Make a command that opens a shell one that ends')
    expect(issue).not.toContain('a config in a container')
    expect(issue).not.toContain('set its Runs on to Host')
    expect(ALL).not.toContain('a container config with a command of its own beside its Runs on; and a post-connect command that opens a shell')
    expect(ALL).toContain('A post-connect command that opens a shell or a session of its own there (cmd /k, powershell -NoExit, Enter-PSSession or Git Bash\'s own bash, for example) starts nothing, and the tab says Opens a shell, with Edit config')
    expect(ALL).toContain('Where the helper cannot take it (a machine not added or not checked, a password sign-in the app cannot run here, a post-connect command that opens a shell the session helper cannot start')
    expect(ALL).not.toContain('a post-connect command on a login shell outside the sh family or one that opens a shell of its own')
    expect(ALL).not.toContain('a container beside a post-connect command of its own,')
  })

  it('the route points: a container on a Windows machine is off the not-yet list, and on the list of what goes through the helper', () => {
    expect(REMOTE_ROUTE_POINTS[0]).toContain('runs through the session helper the app places in the container, on a Linux machine, a Mac or a Windows machine with a Linux container')
    expect(REMOTE_ROUTE_POINTS[0]).not.toContain('on a Linux machine or a Mac with a Linux container')
    const notYet = REMOTE_ROUTE_POINTS.find((p) => p.startsWith('Not through the helper yet: '))!
    expect(notYet.startsWith('Not through the helper yet: an account of its own and a code review run on the machine for a tab in a container (it runs on the container\'s own sign-in), and a code review on any machine but a Linux x86-64 one (')).toBe(true)
    expect(notYet).not.toContain('a config in a container on a Windows machine')
    // CPC39: the command beside a container is not on the not-yet list either, it runs on the machine first.
    expect(notYet).not.toContain('post-connect command of its own beside Runs on set to Container')
    expect(REMOTE_ROUTE_POINTS[0]).toContain('runs that command on the machine first, as a step of its own, and enters the container only when it ends with exit status 0 (a failed command says Command failed, with Retry, and starts nothing in the container)')
    expect(REMOTE_ROUTE_POINTS[1]).toContain('(a container config\'s command runs there too, as the step before its container)')
    expect(REMOTE_ROUTE_POINTS.join(' ')).not.toContain('keeps the usual SSH path for now')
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
    // CPC39: a command of its own beside a container runs on the machine first; it is no case that keeps the usual SSH path.
    expect(guide).not.toContain('(a config in a container with a post-connect command of its own,')
    expect(guide).not.toContain('(a container with a post-connect command of its own, among them)')
    expect(readme).not.toContain('(a container with a post-connect command of its own, among them)')
    expect(guide).not.toContain('beside the container keeps the usual SSH path for now')
    expect(guide).toContain('runs it on the machine first, as a step of its own through the helper, and enters the container only when it ends with exit status 0: a failed command says *Command failed*, with *Retry*, and starts nothing in the container')
    expect(readme).toContain('a post-connect command that opens a shell of its own there starts nothing and the tab says Opens a shell')
  })
})

describe('the Runtime tip', () => {
  it('no longer says the app composes and runs the command: the helper is placed in the container', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.container-runtime')!
    const body = flat(tip.variants.primary.body)
    expect(body).not.toContain('The app composes and runs the command.')
    expect(body).toContain('the session helper is placed in the container')
    // The command: a config with one beside a container runs it on the machine first (CPC39); it does not run in the container's shell.
    expect(body).toContain('runs it on the machine first, as a step of its own, and the container opens only when the command ends with exit status 0')
    expect(body).not.toContain('keeps the usual SSH path for now')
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
  it('the sudo tip says a config with a command of its own beside its Runtime runs it on the machine first, its sudo asking in the terminal, as the Runtime tip and the route points say, and not that the command runs in the container', () => {
    const body = flat(TIPS_LIBRARY.find((t) => t.id === 'tip.remote-sudo-and-containers')!.variants.primary.body)
    expect(body).not.toContain('your command runs first in the container\'s shell')
    expect(body).not.toMatch(/command runs[^.]*in the container/)
    expect(body).toContain('runs it on the machine first, as a step of its own; the container opens only when it ends with exit status 0, and a failed command says **Command failed**, with **Retry**. A sudo in that command asks in the terminal.')
    expect(body).not.toContain('keeps the usual SSH path for now')
    expect(REMOTE_ROUTE_POINTS[0]).toContain('runs that command on the machine first')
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

// 2.1.3-beta.39, lane CPC39: the documents say where a container config's own command runs (on the machine, first, as a step of its own),
// what ends it and what reaches it, and the ADR keeps its history with an amendment that names what changed.
describe('the protocol, the threat model and the ADR after lane CPC39', () => {
  const doc = (rel: string): string => flat(readFileSync(resolve(__dirname, '../../../', rel), 'utf8'))
  it('the protocol says the command runs on the machine first, as a one-shot step of its own, by its exit status, and that no reason keeps the usual path for it any more', () => {
    const protocol = doc('docs/remote/helper-protocol.md')
    expect(protocol).not.toContain('keeps the usual SSH path (`containerPostCommand`, a NOT-YET reason)')
    expect(protocol).not.toContain('only a container config with a command of its own keeps the usual path')
    expect(protocol).not.toContain('A container named by a `containerRef` runs its command in the container\'s login shell, before the program.')
    expect(protocol).toContain('on the machine first, as a one-shot step session of its own (kind `away`, the machine\'s own login shell, no plan and no sudo answer')
    expect(protocol).toContain('the tab enters the container only when the step ends with exit status 0')
    expect(protocol).toContain('`containerCommandFailed`')
    expect(protocol).toContain('The saved sudo password is the engine\'s alone')
  })

  it('the threat model names the step: where it runs, what it holds, what reaches it, how it ends and what its end gates', () => {
    const model = doc('docs/remote/helper-threat-model.md')
    expect(model).toContain('A container config\'s own command (lane CPC39)')
    expect(model).toContain('runs on the machine, as the machine\'s login shell runs a command, in a one-shot session of its own')
    expect(model).toContain('no sudo token, no askpass and no sudo variable')
    expect(model).toContain('missing exit status, a lost link and Ctrl-C all fail closed')
    expect(model).toContain('the `container` script prints one more fixed fact, `mac`, from its own `uname -s` test')
  })

  it('the ADR is amended, not rewritten: a section for lane CPC39 names the five defaults and the replaced reason, and the earlier lines point at it', () => {
    const adr = doc('architecture/decisions/2026-12-15-adr-054-a-container-is-an-entry-under-its-machine.md')
    expect(adr).toContain('## Amendment: a container config\'s own command runs on the machine first (lane CPC39)')
    expect(adr).toContain('`containerPostCommand` is gone')
    expect(adr).toContain('`containerCommandFailed`')
    expect(adr).toContain('Command failed')
    expect(adr).toContain('exports of the step are not carried into the engine')
    // The workaround names a place for each login shell kind, and for a Windows machine (the recheck's note).
    expect(adr).toContain('sh, dash, ksh or mksh reads no start-up file for a command run over ssh')
    expect(adr).toContain('set it as a user environment variable on that machine (setx, or System Properties)')
    expect(adr).toContain('while neither `DOCKER_HOST` nor `DOCKER_CONTEXT` is set')
    expect(adr).toContain('`remote = true` under `[engine]`')
    expect(adr).not.toContain('let the command set what it needs itself')
    expect(adr).toContain('see the CPC39 amendment')
  })
})
