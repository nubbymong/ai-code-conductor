// 2.1.3-beta.25 release copy (the plan's phase 7 sweep). The user-facing
// surfaces that the changelog guard does not cover must say what the beta
// makes true, and must not keep what it made false:
//   - Restart on a helper SSH tab keeps its conversation (aicc_planning#484),
//     so the Settings help may not tell a user to type /resume after it;
//   - Codex runs on a Linux machine through the helper, so no list of what is
//     "not through the helper yet" may name Codex sessions, and no text may say
//     Codex there uses only the machine's own sign-in (Codex accounts sign in on
//     a machine since plan phase 4);
//   - a Check names the ended sessions' files it removes (aicc_planning#475);
//   - the tips library gains a Codex-on-a-machine tip and a right-click tip
//     (aicc_planning#481, #497), and the Feature Guide cards carry both.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { REMOTE_SWITCH_TEXT, REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)
const ALL_KNOWLEDGE = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join(' ')
const section = (id: string) => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)

describe('Settings help for remote sessions through the helper', () => {
  it('Restart on a Connection SSH tab carries on with its conversation, and only a tab opened again starts a new one', () => {
    expect(REMOTE_SWITCH_TEXT).not.toContain('Restart on such a tab starts a new conversation')
    expect(REMOTE_SWITCH_TEXT).toContain('Restart on such a tab carries on with the conversation it was on')
    expect(REMOTE_SWITCH_TEXT).toContain('a tab you close and open again starts a new one')
  })

  it('a Codex config is named as running through the helper, never in the not-yet list', () => {
    const notYet = REMOTE_ROUTE_POINTS.find((p) => p.startsWith('Not through the helper yet'))!
    expect(notYet).not.toMatch(/Codex sessions/)
    expect(REMOTE_ROUTE_POINTS.join(' ')).toContain("on its Codex account signed in on the machine (with no account, on the machine's own Codex sign-in)")
  })
})

describe('app-knowledge says the same', () => {
  it('the remote sessions paragraph no longer lists Codex sessions among what the helper does not take', () => {
    const body = `${section('remote-sessions')} ${section('machines')}`
    expect(body).not.toContain('macOS and Windows hosts, and Codex sessions')
    expect(body).toContain('A Codex config runs through the helper only (see Codex: sessions and accounts).')
  })

  it('Snap reaches a Codex session on a machine too', () => {
    expect(ALL_KNOWLEDGE).toContain('and a Claude Code tab or a Codex session through the session helper on a Linux machine')
  })

  it('names what still does not work for Codex on a machine, with a workaround', () => {
    expect(ALL_KNOWLEDGE).toContain('a Codex session on an arm64 Linux machine, such as a Raspberry Pi, has not been tried yet')
    expect(ALL_KNOWLEDGE).toContain('a program that needs a desktop (a graphical program, opening a link in a browser, a desktop notification, the desktop keyring or a graphical password prompt) fails there')
    expect(ALL_KNOWLEDGE).toContain('run such a program in your own terminal on that machine, outside the session')
    expect(ALL_KNOWLEDGE).toContain("a line in the shell's startup files on that machine that sets a display of its own for Codex")
  })

  it('the uninstaller keeps and names a folder whose path is 260 characters or more', () => {
    expect(ALL_KNOWLEDGE).toContain('whose path is 260 characters or more is too long for the uninstaller to read: it is kept and named too, and its registry settings stay')
  })
})

describe('the tips library', () => {
  it('has a Codex-on-a-Linux-machine tip that names the hooks review and the Windows-only preview', () => {
    const t = tip('tip.codex-on-machine')!
    expect(t, 'tip.codex-on-machine').toBeDefined()
    expect(t.provider).toBe('codex')
    expect(t.platforms).toEqual(['win32'])
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    expect(t.variants.primary.body).toContain('Hooks need review')
    expect(t.variants.primary.body).toContain('Trust all and continue')
    expect(t.variants.primary.body).toContain('off by default')
    expect(t.variants.primary.actionTarget).toBe('machines')
  })

  it('has a right-click tip that says the paste is on the input line only', () => {
    const t = tip('tip.right-click-paste')!
    expect(t, 'tip.right-click-paste').toBeDefined()
    expect(t.provider).toBeUndefined()
    expect(t.platforms).toBeUndefined()
    expect(t.variants.primary.body).toContain('right-click on the input line')
    expect(t.variants.primary.body).toContain('never pastes')
    expect(t.variants.primary.body).toContain('Classic terminal copy/paste')
  })

  it('the remote sessions tip names Codex, and the Check it describes removes ended sessions\' files', () => {
    const t = tip('tip.remote-sessions-helper')!
    expect(t.variants.primary.shortText).toContain('Codex')
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    expect(t.variants.primary.body).toContain('a Codex config runs there too, through the helper only')
    expect(t.variants.primary.body).toContain('the files of ended sessions')
  })
})

describe('the Feature Guide cards', () => {
  const text = (id: string) => flat(JSON.stringify(trainingSteps.find((s) => s.id === id)!))

  it("the Machines card says a Codex session takes pictures and a Check removes and names ended sessions' files", () => {
    const m = text('machines')
    expect(m).toContain('A **Codex session** there takes pictures the same way')
    expect(m).toContain('and the files of ended sessions')
  })

  it('the Code review card says both directions run on a machine', () => {
    expect(text('code-review')).toContain('so can a Codex session there ask for a Claude review')
  })

  it('the Codex card says what a Codex session on a machine has and the one step it asks for', () => {
    const c = text('codex-provider')
    expect(c).toContain('On a Linux machine, a Codex session has its terminal')
    expect(c).toContain('**Trust all and continue**')
  })
})

describe('README and the Hello Codex page', () => {
  it("README names Codex accounts on a machine, Codex pictures, the Claude review from a Codex session and the ended sessions' files", () => {
    const r = read('README.md')
    expect(r).toContain('on a Codex account signed in on that machine or on its own Codex sign-in')
    expect(r).not.toContain("on that machine's own Codex sign-in);")
    expect(r).toContain('a Codex session there takes pictures the same way')
    expect(r).toContain('as does a Claude review asked for from a Codex session there')
    expect(r).toContain('and the files of ended sessions, saying how many')
    expect(r).toContain('and so does a Codex config (through the helper only)')
  })

  it('the Hello Codex launch page says an account signed in on the machine, not only its own sign-in', () => {
    const h = read('src/renderer/onboarding/hello-codex.ts')
    expect(h).toContain('on a Codex account signed in on that machine or on its own sign-in')
    expect(h).not.toContain("on that machine's own sign-in, and the dialog says so")
  })
})
