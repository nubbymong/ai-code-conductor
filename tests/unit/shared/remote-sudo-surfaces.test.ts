// 2.1.3-beta.26 (planning #488's review, MINOR): the surfaces a user reads
// say how sudo and containers go through the session helper as built, the
// same way the route decides it (src/main/remote-helper/route.ts):
//   - a saved sudo password answers a sudo the post-connect command calls by
//     that name, once; a sudo that asks after that asks in the terminal
//     (helper/src/sudo.rs tty::ask);
//   - a config that saves a sudo password while its command calls no sudo by
//     that name keeps the usual SSH path (ROUTE_WHY.sudoNotByName), but a
//     Codex session or a kept session goes through the helper all the same;
//   - a Terminal only tab in a container goes through the helper, and says
//     when it is back on the machine (CONTAINER_LEFT);
//   - only a Claude Code or Codex session in a container is not through the
//     helper (Claude Code keeps the usual path, Codex starts nothing).
// Before the review the Settings switch text and How remote tabs work still
// said a saved sudo password kept every tab on the usual path, and listed
// containers as a whole as not through the helper.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { REMOTE_SWITCH_TEXT, REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { CONTAINER_LEFT, ROUTE_WHY } from '../../../src/main/remote-helper/route'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const ALL_KNOWLEDGE = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join(' ')
const machines = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'machines')!.body)
const EM_DASH = String.fromCharCode(0x2014)
// 2.1.3-beta.29 (plan steps L4.1 and L4.7): Macs go through the helper, so only Windows machines are on the list.
// 2.1.3-beta.30 (plan section 7, L9): a Windows machine goes through the helper too.
const NOT_YET = 'Not through the helper yet: a Claude Code or Codex session in a container (Claude Code keeps the usual SSH path, and a Codex session starts nothing and says what to change), and a code review on any machine but a Linux x86-64 one ('

describe('the Settings switch text (planning #488 review)', () => {
  const parts = REMOTE_SWITCH_TEXT.split('\n\n')

  it('a Claude Code tab: its sudo by name answered once, a sudo after that in the terminal, and a sudo not by name keeps the usual path', () => {
    expect(parts[0]).toContain("A sudo the command calls by that name is answered with the config's saved sudo password through the helper, once, never typed into the terminal; a sudo that asks after that (a wrong saved password, or a second sudo on a machine that asks for every one) asks in the terminal.")
    expect(parts[0]).toContain('or one whose config saves a sudo password while the command calls no sudo by that name (its sudo is inside a script, or called by its full path (/usr/bin/sudo)) keeps the usual SSH path')
    expect(parts[0]).not.toContain('one with a saved sudo password')
  })

  it('a Terminal only tab: in a container too, with the line when it leaves; the usual path only for a shell outside the sh family or a sudo not by name', () => {
    expect(parts[2]).toContain('A Terminal only tab, and the partner terminal beside any SSH tab (on the machine itself, also for a container config), go through the helper')
    expect(parts[2]).toContain('one whose config runs in a container enters it after that command')
    expect(parts[2]).toContain('when you leave the container a line says you are back on the machine')
    // The recheck at the lane merge, F7: only a tab with a post-connect command of its own (its container entry alone calls sudo by name or none).
    expect(parts[2]).toContain('or where it has a post-connect command and its config saves a sudo password while neither that command nor its container entry calls sudo by that name')
    expect(parts[2]).not.toContain('or where its config saves a sudo password while neither its command')
    expect(parts[2]).toContain('A config whose Runtime settings the app does not accept (a container name or folder it refuses) keeps the usual SSH path for any tab, which refuses it and says why.')
    expect(parts[2]).not.toContain('A Terminal only tab with no container')
    expect(parts[2]).not.toContain('unless its config saves a sudo password for it')
  })

  // 2.1.3-beta.29 (plan steps L4.1 and L4.7): Add takes a Mac, so the switch text names the machines by system
  // only (the 32-bit ARM Linux row is on HOLD: plan step L5.11).
  // 2.1.3-beta.30 (plan section 7, L9): and a Windows machine.
  it('a tab goes through the helper on a Linux, Mac or Windows machine', () => {
    expect(parts[0]).toContain('with no container, to a Linux, Mac or Windows machine you added and checked on the Machines page,')
    expect(REMOTE_SWITCH_TEXT).not.toContain('x86-64 or arm64')
  })

  it('the not-yet list names a Claude Code or Codex session in a container, not containers as a whole', () => {
    expect(parts[3].startsWith(NOT_YET)).toBe(true)
    expect(REMOTE_SWITCH_TEXT).not.toContain('Not through the helper yet: containers')
  })
})

describe('How remote tabs work (planning #488 review)', () => {
  it('point 2: a Terminal only tab in a container, sudo by name once, and when a sudo password keeps the usual path', () => {
    const p = REMOTE_ROUTE_POINTS[1]
    expect(p.startsWith('A Terminal only tab (one whose config runs in a container too: it enters the container after its post-connect command, and a line says when you are back on the machine), and the partner terminal')).toBe(true)
    expect(p).toContain("A sudo a post-connect command calls by that name, and a container's own sudo, are answered with the config's saved sudo password, once; a sudo that asks after that asks in the terminal.")
    expect(p).toContain('or when its config saves a sudo password while the command calls no sudo by that name (its sudo is inside a script, or called by its full path (/usr/bin/sudo)).')
    expect(p).toContain('A Codex session, which has no usual path, starts nothing on a shell outside the sh family and says what to change; with a sudo not called by name it goes through the helper all the same, and that sudo asks in the terminal.')
    expect(p).not.toContain('when its config saves a sudo password for it or')
  })

  it('the not-yet point says the same as the Settings text', () => {
    const notYet = REMOTE_ROUTE_POINTS.find((p) => p.startsWith('Not through the helper yet: '))!
    expect(notYet.startsWith(NOT_YET)).toBe(true)
  })

  it('no em dash and no "Codex tab" in either', () => {
    for (const text of [REMOTE_SWITCH_TEXT, ...REMOTE_ROUTE_POINTS]) {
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
    expect(CONTAINER_LEFT).toContain('[Back on the machine, outside the container.]')
  })
})

describe('the Feature Guide, the known issue, the tip and the user guide (planning #488 review)', () => {
  it('the machines section: sudo by name, a sudo after the answer in the terminal, the usual path for a sudo not by name', () => {
    expect(machines).toContain("A sudo a post-connect command calls by that name, for any of these tabs, is answered with the config's saved sudo password through the helper")
    expect(machines).toContain('A sudo that asks after that answer (a wrong saved password, or a second sudo on a machine set to ask for every one) asks in the terminal, where you type the password as on the usual SSH path.')
    expect(machines).toContain("A config that saves a sudo password while its command calls no sudo by that name (its sudo is inside a script the command runs, or called by its full path (/usr/bin/sudo)) keeps the usual SSH path, which types the saved password at sudo's prompt; a Codex session, and an SSH Persistent session the helper keeps, go through the helper all the same, and that sudo asks in the terminal.")
    expect(machines).toContain('when you leave the container a line says you are back on the machine, outside the container, and you are at your shell there;')
    expect(machines).toContain('not through the helper yet are Claude Code and Codex sessions in a container')
  })

  it('the known issue is narrowed to what still asks in the terminal, with its workaround', () => {
    expect(ALL_KNOWLEDGE).toContain('A config whose command calls no sudo that way keeps the usual SSH path, which types the saved password as before, except a Codex session or an SSH Persistent session the helper keeps, which go through the helper.')
    expect(ALL_KNOWLEDGE).toContain('a sudo after a wrong saved password; and a second sudo on a machine set to ask again for every sudo')
    expect(ALL_KNOWLEDGE).toContain('Workaround: type the password when the terminal asks (it is not shown); put the steps that need sudo under one sudo called by name')
    expect(ALL_KNOWLEDGE).not.toContain("a wrong saved password makes the command's sudo fail")
    expect(ALL_KNOWLEDGE).not.toContain('a second sudo in the command fails')
    expect(ALL_KNOWLEDGE).not.toContain(EM_DASH)
  })

  it('the tip: a Codex config in a container does not start; a sudo not by name keeps the usual path', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.remote-sudo-and-containers')!
    const body = flat(tip.variants.primary.body)
    expect(body).toContain('A Claude Code config in a container keeps the usual SSH path for now, and a Codex config in a container does not start.')
    expect(body).toContain("A config whose command runs its sudo another way (inside a script, or as **/usr/bin/sudo**) keeps the usual SSH path, which types the saved password at sudo's prompt.")
    expect(body).toContain('a line says you are back on the machine')
    expect(body).not.toContain('A Claude Code or Codex config in a container keeps the usual SSH path')
    expect(body).not.toContain(EM_DASH)
  })

  it('the user guide says the same', () => {
    const guide = flat(readFileSync(resolve(ROOT, 'docs/USER_GUIDE.md'), 'utf8'))
    expect(guide).toContain('A Claude Code config in a container keeps the usual SSH path, and a Codex config in a container does not start.')
    expect(guide).toContain("keeps the usual SSH path, which types the password at sudo's prompt; a Codex session, and an SSH Persistent session the helper keeps, go through the helper all the same")
    expect(guide).toContain('asks in the terminal, where you type the password; it is not shown.')
    expect(guide).not.toContain("A wrong saved password makes the command's sudo fail")
  })
})
