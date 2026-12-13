// 2.1.3-beta.26 (planning #487): password sign-in goes through the remote
// session helper, so the surfaces a user reads say so, and say where it does
// not: the Settings switch text and How remote tabs work no longer list
// password sign-in as not through the helper yet; the Feature Guide's remote
// sessions section says how a saved password is used; the known issues name
// each gap that ships with a workaround (a passphrase key, a folder name
// outside ASCII or an ssh before 8.4, a host key not yet known, a
// keyboard-interactive or one-time-code host, a machine reached through a
// jump host); the tip and the user guide say a saved password is taken, and
// the guide that one answer serves every step of what the user started; the
// host sign-in notice no longer says key sign-in only. The Settings text, the
// Feature Guide and the guide say that a password the machine refused is not
// sent again, and nothing is asked for that machine, until the user corrects
// it or presses Check (the live check of planning #487). Each surface that
// says when a passphrase or a typed password is asked names Remove beside Add
// and Check, as machines.ts remove() opens the asking window too (the recheck
// at the lane merge, F5). The guide, the Settings text and How remote tabs
// work say that in the two cases the app cannot run a password sign-in
// (a folder name outside ASCII with no short name, an ssh before 8.4)
// nothing is asked, a key's passphrase included (the lane-merge recheck, L3).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const ALL_KNOWLEDGE = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join(' ')
const section = (id: string) => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)

describe('password sign-in on the surfaces a user reads (planning #487)', () => {
  it('How remote tabs work: not on the not-yet list, and how a saved password is used', () => {
    const notYet = REMOTE_ROUTE_POINTS.find((p) => p.startsWith('Not through the helper yet: '))!
    for (const text of [notYet]) {
      // planning #488 review: containers are not on the list as a whole any more (a Terminal only tab's goes through).
      // 2.1.3-beta.29 (plan steps L4.1 and L4.7): Macs go through the helper, so only Windows machines are on the list.
      // 2.1.3-beta.30 (plan section 7, L9): a Windows machine goes through the helper too, so only a review off Linux x86-64 is on the list.
      expect(text.startsWith('Not through the helper yet: a Claude Code or Codex session in a container (Claude Code keeps the usual SSH path, and a Codex session starts nothing and says what to change), and a code review on any machine but a Linux x86-64 one (')).toBe(true)
      expect(text).toContain("A config that keeps a password signs in with it through the helper too: the app answers ssh's own password prompt for that machine, once for each connection, and only on a host key this computer already knows")
      expect(text).toContain("the app's folder has a letter outside plain ASCII in its name and Windows keeps no plain short name for it, or this computer's ssh is older than OpenSSH 8.4")
      expect(text).toContain('A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for in a dialog when you press Add, Check or Remove on the Machines page or open a tab there; tick Keep to have the app hold it in memory for the rest of the run')
      expect(text).not.toContain('works only while the ssh agent holds it')
      // The second recheck, F1: a machine whose configs keep a password the app cannot use is asked for the passphrase and a typed password too.
      expect(text).not.toContain('a password no config of that machine keeps')
      expect(text).toContain('A password the machine refused is not sent again, and nothing is asked for that machine, until you correct it in the config or press Check.')
      // The lane-merge recheck, L3: in the two cases the app cannot run a password sign-in, it asks for no passphrase either (machines.ts lease).
      expect(text).toContain('or this computer\'s ssh is older than OpenSSH 8.4. In those two cases nothing is asked, a key\'s passphrase included: use a key with no passphrase, or one the ssh agent holds. A password the machine refused')
    }
    expect(REMOTE_ROUTE_POINTS[0]).toContain('A Claude Code or Codex config that signs in by key or with its saved password, with no container,')
    expect([...REMOTE_ROUTE_POINTS].join(' ')).not.toMatch(/password sign-in, containers|uses key sign-in|on key sign-in/)
  })

  it('the Feature Guide: Add takes a saved password, and the not-yet list no longer names it', () => {
    const remote = section('machines')
    // 2.1.3-beta.32 (lane L10): Add a machine takes the machine itself, and looks at it first (planning #551, plan D38)
    expect(remote).toContain('by its address, signing in by key or with a password (see Adding a machine, below): the app asks first')
    // 2.1.3-beta.26 (planning #488): a Terminal only tab's container goes through the helper; a CLI's does not.
    // 2.1.3-beta.38 (the remote cutover, ADR-046): the container sentence says what each tab does.
    expect(remote).toContain('Not through the helper yet are Claude Code sessions in a container (the assistant would run inside the container, where the helper is not): such a tab takes the usual SSH path and says so, and a Codex session in a container starts nothing and says what to change.')
    // 2.1.3-beta.30 (plan section 7, L9): a Windows machine is added too, so no host stays out.
    expect(remote).not.toContain('and Windows hosts.')
    // 2.1.3-beta.29 (plan section 7.6, L6.2): a Mac is added like a Linux machine, so only Windows hosts stay out.
    expect(remote).not.toContain('and macOS and Windows hosts.')
    expect(remote).not.toContain('not through the helper yet are password sign-in')
    // The live check of planning #487: a refused password holds the machine to key sign-in, asking nothing, until the user acts.
    expect(remote).toContain('A password the machine refused is not sent again, and nothing is asked for that machine, until you correct it in the config or press Check.')
    // The second recheck of planning #487, F1: a typed password is for a machine whose configs keep no password the app can use.
    expect(remote).toContain('A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for in a dialog when you press Add, Check or Remove on the Machines page or open a tab there; tick Keep')
    expect(remote).not.toContain('a password no config of that machine keeps')
    expect(ALL_KNOWLEDGE).not.toMatch(/a machine not added or not checked, password sign-in,/)
  })

  it('the known issues name each gap that ships, with its workaround', () => {
    // Review of planning #487: the passphrase and a typed password are asked for now; what ships is that a step the app takes by itself never asks.
    expect(ALL_KNOWLEDGE).not.toContain('The helper never asks for a passphrase itself')
    expect(ALL_KNOWLEDGE).toContain('A step the app takes by itself (a reconnect after a dropped connection, a tab brought back at start-up) asks nothing: it uses what you ticked Keep for, and otherwise it says sign-in is needed. Workaround: tick Keep when the app asks, or press Check on the Machines page and then Re-attach the tab;')
    expect(ALL_KNOWLEDGE).toContain('a key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for only when you press Add, Check or Remove on the Machines page or open or re-attach a tab there.')
    expect(ALL_KNOWLEDGE).not.toContain('a password no config of that machine keeps')
    expect(ALL_KNOWLEDGE).toContain('a config that keeps a password keeps the usual SSH path, says so on its tab (Usual SSH path), and a Codex config on it starts nothing, when the app is installed in a folder whose name has a letter outside plain ASCII (a Windows user name with an accent, for example) and Windows keeps no plain short name for that folder')
    expect(ALL_KNOWLEDGE).toContain('or when this computer\'s ssh is older than OpenSSH 8.4 (the one Windows 10 comes with is 8.1). In those two cases the app asks for no key passphrase either. The tab\'s log line and the Machines page\'s Add list say which. Workaround: sign in to that machine with a key instead')
    // 2.1.3-beta.38 (the remote cutover, ADR-046): no setting to turn off; Add accepts the key at a first connection.
    expect(ALL_KNOWLEDGE).toContain('a machine whose config keeps a password is sent that password only on a host key this computer already knows, and a machine that asks for its password only through keyboard-interactive sign-in, or asks for a one-time code, is not signed in by the helper')
    expect(ALL_KNOWLEDGE).toContain('Workaround: for the first, add it on the Machines page, whose first connection accepts its key (ssh asks, or takes the password typed in the form); for the other two, sign in to that machine with a key.')
    expect(ALL_KNOWLEDGE).not.toContain('open an SSH tab to it once with the setting off')
    // The recheck of planning #487, F7: described only as key sign-in as before.
    expect(ALL_KNOWLEDGE).toContain('a machine your ssh configuration reaches through a jump host signs in by key as before: the app sends no saved password there and asks for no key passphrase (Add or Check says so when the key sign-in fails). Workaround: sign in to that machine with a key that has no passphrase, or one the ssh agent holds')
  })

  it('the tip, the user guide and the host sign-in notice say a saved password is taken', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.remote-sessions-helper')!
    // 2.1.3-beta.32 (lane L10): Add a machine takes the machine itself, and looks at it first (planning #551, plan D38)
    expect(tip.variants.primary.body).toContain('give its address, user and port, **Key file** or **Saved password**, and a name, or **Fill from config** from a saved SSH config')
    // The recheck at the lane merge, F3: the tip says it as precisely as the other surfaces.
    expect(tip.variants.primary.body).toContain('A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for in a dialog when you press Add, Check or Remove or open a tab there; tick **Keep** and a reconnect uses it for the rest of the run.')
    expect(tip.variants.primary.body).not.toContain('a password the config does not keep')
    const guide = read('docs/USER_GUIDE.md')
    expect(guide).toContain('**Signing in to another machine through the session helper.** A config that signs in with a key, or with the password saved in it, is taken.')
    expect(guide).toContain('The password is never put on a command line, in a variable or in a file.')
    expect(guide).toContain('A password the machine refused is not sent again, and nothing is asked for that machine, until you correct it in the config or press Check.')
    // The lane-merge recheck, L3: the two cases with no password sign-in ask for no passphrase either; elsewhere the dialog asks.
    expect(guide).toContain('or when this computer\'s ssh is older than OpenSSH 8.4. In those two cases nothing is asked, a key\'s passphrase included: use a key with no passphrase, or one the ssh agent holds. Elsewhere, a key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for in a dialog when you press Add, Check or Remove on the Machines page or open (or re-attach) a tab there. Tick **Keep**')
    expect(guide).not.toContain('passphrase works only while the ssh agent holds it')
    expect(guide).not.toContain('a password no config of that machine keeps')
    // The recheck of planning #487, F2 and F7.
    expect(guide).toContain('Without Keep, one answer still serves every step of what you started (an Add, a Check, or a tab\'s start, each a connection of its own) for up to three minutes, so you are asked once.')
    expect(guide).toContain('a machine your ssh configuration reaches through a jump host signs in by key as before.')
    expect(read('src/renderer/utils/hostSignIn.ts')).toContain('No saved SSH config that the session helper can use reaches')
  })
})
