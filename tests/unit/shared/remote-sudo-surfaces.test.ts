// 2.1.3-beta.26: the surfaces a user reads
// say how sudo and containers go through the session helper as built, the
// same way the route decides it (src/main/remote-helper/route.ts):
//   - a saved sudo password answers a sudo the post-connect command calls by
//     that name, once; a sudo that asks after that asks in the terminal
//     (helper/src/sudo.rs tty::ask);
//   - a config that saves a sudo password while its command calls no sudo by
//     that name keeps the usual SSH path (ROUTE_WHY.sudoNotByName), but a
//     Codex session or a kept session goes through the helper all the same;
//   - a tab in a container goes through the helper placed in the container
//     (2.1.3-beta.39), and ends when the container's shell ends; the saved
//     sudo password is the engine's alone;
//   - a container on a Windows machine goes through the helper too
//     (2.1.3-beta.39, PR 4), with no sudo; only a config with a command of its
//     own beside its Runtime keeps the usual path (Codex starts nothing).
// Before the review the Settings switch text and How remote tabs work still
// said a saved sudo password kept every tab on the usual path, and listed
// containers as a whole as not through the helper.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { ROUTE_WHY } from '../../../src/main/remote-helper/route'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const ALL_KNOWLEDGE = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join(' ')
const machines = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'machines')!.body)
const EM_DASH = String.fromCharCode(0x2014)
// 2.1.3-beta.29 (plan steps L4.1 and L4.7): Macs go through the helper, so only Windows machines are on the list.
// 2.1.3-beta.30 (plan section 7, L9): a Windows machine goes through the helper too.
const NOT_YET = 'Not through the helper yet: an account of its own and a code review run on the machine for a tab in a container (it runs on the container\'s own sign-in), and a code review on any machine but a Linux x86-64 one ('

// 2.1.3-beta.38 (the remote cutover, ADR-046): the Settings switch text, and
// this file's four cases of it, went with the switch.

describe('How remote tabs work (the sudo review)', () => {
  // 2.1.3-beta.38 (the remote cutover): a sudo not called by name keeps no
  // tab on the usual path any more; it asks in the terminal.
  it('point 2: a Terminal only tab in a container, sudo by name once, the saved password the engine\'s alone, and a sudo not by name asks in the terminal', () => {
    const p = REMOTE_ROUTE_POINTS[1]
    expect(p.startsWith('A Terminal only tab, and the partner terminal')).toBe(true)
    expect(p).toContain('a Terminal only tab whose config runs in a container is that container\'s login shell, and it ends when that shell ends.')
    expect(p).toContain("A sudo a post-connect command calls by that name is answered with the config's saved sudo password, once, on a machine; for a container config the saved sudo password is the container engine's only, read by the machine's sudo and goes nowhere else; a sudo that asks after that, or one the command does not call by that name (inside a script, or by its full path (/usr/bin/sudo)), asks in the terminal.")
    expect(p).not.toContain('or when its config saves a sudo password while the command calls no sudo by that name')
    expect(p).not.toContain('when its config saves a sudo password for it or')
  })

  it('the not-yet point names no config in a container on a Windows machine (PR 4), and not containers as a whole', () => {
    const notYet = REMOTE_ROUTE_POINTS.find((p) => p.startsWith('Not through the helper yet: '))!
    expect(notYet.startsWith(NOT_YET)).toBe(true)
    expect(notYet).not.toContain('Not through the helper yet: containers')
    expect(notYet).not.toContain('a config in a container on a Windows machine')
  })

  it('no em dash and no "Codex tab" in either', () => {
    for (const text of [...REMOTE_ROUTE_POINTS]) {
      expect(text).not.toContain(EM_DASH)
      expect(text).not.toMatch(/\bCodex tab\b/)
    }
  })
})

describe('the route says the same in its own words', () => {
  it('ROUTE_WHY.sudoNotByName and the not-by-name wording agree; the container line is the one the surfaces describe', () => {
    expect(ROUTE_WHY.sudoNotByName).toContain('does not call sudo by that name')
    // 2.1.3-beta.38 (the remote cutover): given by no rule; such a sudo asks in the terminal (the usual SSH path typed it until then).
    expect(ROUTE_WHY.sudoNotByName).toContain('any other sudo asks in the terminal')
    // 2.1.3-beta.39: no line follows a container's shell; the tab ends with it. A container on a Windows machine goes through the helper (PR 4): no words of its own.
    expect(Object.keys(ROUTE_WHY)).not.toContain('windowsContainer')
  })
})

describe('the Feature Guide, the known issue, the tip and the user guide (the sudo review)', () => {
  // 2.1.3-beta.38 (the remote cutover, ADR-046): a sudo not by name goes through the helper all the same.
  it('the machines section: sudo by name, a sudo after the answer in the terminal, the helper all the same for a sudo not by name', () => {
    expect(machines).toContain("A sudo a post-connect command calls by that name, for any of these tabs, is answered with the config's saved sudo password through the helper")
    expect(machines).toContain('A sudo that asks after that answer (a wrong saved password, or a second sudo on a machine set to ask for every one) asks in the terminal, where you type the password as on the usual SSH path.')
    expect(machines).toContain("A config that saves a sudo password while its command calls no sudo by that name (its sudo is inside a script the command runs, or called by its full path (/usr/bin/sudo)) goes through the helper all the same (it took the usual SSH path before 2.1.3-beta.38), and that sudo asks in the terminal: its tab says Sudo asks in terminal (see Known issues).")
    expect(machines).toContain('when the container\'s shell ends the tab ends, with no line about the machine.')
    expect(machines).not.toContain('Not through the helper yet is a config in a container on a Windows machine')
    expect(machines).toContain('there is no sudo there, so a saved sudo password is never used or sent for a container on a Windows machine')
  })

  it('the known issue is narrowed to what still asks in the terminal, with its workaround', () => {
    expect(ALL_KNOWLEDGE).toContain('A config whose command calls no sudo that way goes through the helper all the same (from 2.1.3-beta.38; it took the usual SSH path before), and its tab says Sudo asks in terminal; so does a config on a Windows machine that saves a sudo password and has a post-connect command, as the session helper answers no sudo prompt there.')
    expect(ALL_KNOWLEDGE).toContain('a sudo after a wrong saved password; and a second sudo on a machine set to ask again for every sudo')
    expect(ALL_KNOWLEDGE).toContain('Workaround: type the password when the terminal asks (it is not shown); put the steps that need sudo under one sudo called by name')
    expect(ALL_KNOWLEDGE).not.toContain("a wrong saved password makes the command's sudo fail")
    expect(ALL_KNOWLEDGE).not.toContain('a second sudo in the command fails')
    expect(ALL_KNOWLEDGE).not.toContain(EM_DASH)
  })

  it('the tip: a container config goes through the helper on a Linux machine, a Mac or a Windows machine; a sudo not by name goes through the helper all the same', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.remote-sudo-and-containers')!
    const body = flat(tip.variants.primary.body)
    expect(body).toContain('A container on a Windows machine has no sudo: its engine runs as the account runs it, and a Windows container says **Not supported**.')
    expect(body).not.toContain('A config in a container on a Windows machine keeps the usual SSH path')
    expect(body).toContain('A config whose command runs its sudo another way (inside a script, or as **/usr/bin/sudo**) goes through the helper all the same, and that sudo asks in the terminal: the tab says **Sudo asks in terminal**.')
    expect(body).toContain('When the container\'s shell ends, the tab ends.')
    expect(body).not.toContain('a line says you are back on the machine')
    expect(body).not.toContain('A Claude Code config in a container keeps the usual SSH path')
    expect(body).not.toContain(EM_DASH)
  })

  it('the user guide says the same', () => {
    const guide = flat(readFileSync(resolve(ROOT, 'docs/USER_GUIDE.md'), 'utf8'))
    expect(guide).toContain('A container on a Windows machine goes through the helper too, as Docker Desktop\'s Linux containers do, and has no sudo: a saved sudo password is never used or sent for it.')
    expect(guide).toContain('A Terminal only tab is the container\'s login shell, and it ends when that shell ends.')
    expect(guide).not.toContain('a line says you are back on the machine')
    expect(guide).toContain('called as `/usr/bin/sudo`) goes through the helper all the same (it took the usual SSH path before 2.1.3-beta.38), and that sudo asks in the terminal: the tab says *Sudo asks in terminal*.')
    expect(guide).toContain('asks in the terminal, where you type the password; it is not shown.')
    expect(guide).not.toContain("A wrong saved password makes the command's sudo fail")
  })
})
