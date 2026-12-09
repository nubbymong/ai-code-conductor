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
//     (aicc_planning#481, #497), and the Feature Guide cards carry both;
//   - release review: the remote sessions preview is in the app on Windows
//     only (Settings draws its switch there alone), so every surface a Mac or
//     Linux user also reads names Codex on a Linux machine as a Windows
//     preview; the user guide no longer says there is no Codex over SSH; and a
//     right-click pastes on the rows of a box only where a program draws one
//     (Claude Code), not for Codex, which draws none.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { REMOTE_SWITCH_TEXT, REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { trainingSteps } from '../../../src/renderer/training-steps'
import { changelog } from '../../../src/renderer/changelog'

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
    // 2.1.3-beta.30 (plan section 7, L9): and a Windows machine.
    expect(ALL_KNOWLEDGE).toContain('and a Claude Code tab or a Codex session through the session helper on a Linux or Windows machine')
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
  it('has a Codex-on-a-Linux-machine tip that names the hooks review and the preview', () => {
    const t = tip('tip.codex-on-machine')!
    expect(t, 'tip.codex-on-machine').toBeDefined()
    expect(t.provider).toBe('codex')
    // 2.1.3-beta.30 (plan section 7, L9), planning #491: the preview's switch shows on every system, so its tips do too.
    expect(t.platforms).toBeUndefined()
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    expect(t.variants.primary.body).toContain('Hooks need review')
    expect(t.variants.primary.body).toContain('Trust all and continue')
    expect(t.variants.primary.body).toContain('off by default')
    expect(t.variants.primary.actionTarget).toBe('machines')
    // Codex's offer of a newer model follows the hooks review there: since beta.26 (#506) either
    // answer reaches the prompt, so the tip says what each does.
    expect(t.variants.primary.body).toContain('choose **Trust all and continue**, or the attention mark and the status line stay off. If Codex then offers a newer model, **Try new model** moves the session to it and **Use existing model** keeps the model the config names.')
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
    expect(c).toContain('choose **Trust all and continue**. If Codex then offers a newer model, **Try new model** moves the session to it and **Use existing model** keeps the model the config names')
    // 2.1.3-beta.30 (plan section 7, L9; lane L7 part 1): Codex starts on a Windows machine too,
    // and a whole session there is not tried; pinned here beside the card's other lines.
    expect(c).toContain('On a Windows machine you added, a Codex session starts through the helper the same way, but a whole session there has not been tried yet')
  })
})

// 2.1.3-beta.30 (plan section 7, L9), planning #491: the remote preview runs in the app on every
// system, and a Windows machine is taken, so each sentence below names it as a
// preview, off by default, on another machine; the Windows limit these pins held
// until beta.29 is gone.
describe('the remote Codex preview is named as one, in the app on every system', () => {
  // Each sentence that tells every user, on any system, where Codex runs.
  const PINS: Array<[string, string]> = [
    ['src/renderer/onboarding/hello-codex.ts', 'Codex sessions run on this computer, and, as a preview that is off by default, on another machine through the session helper.'],
    ['src/renderer/onboarding/hello-codex.ts', '"SSH and SSH Persistent run Codex through the session helper only'],
    ['src/renderer/onboarding/hello-codex.ts', "'Through the session helper (preview)'"],
    ['src/renderer/onboarding/codex-art.tsx', 'Through the session helper (preview)'],
    ['src/renderer/onboarding/AssistantsStep.tsx', 'or on another machine through the session helper (a preview, off by default).'],
    ['src/renderer/onboarding/CodexReconfirmPage.tsx', 'or on another machine through the session helper (a preview, off by default).'],
    ['src/renderer/onboarding/showcase-pages.ts', 'and on another machine through the session helper as a preview (off by default).'],
    ['src/renderer/components/GuidedTour.tsx', "'Codex, here or, as a preview, on another machine through the session helper'"],
    ['src/renderer/components/GuidedTour.tsx', 'Codex on another machine through the session helper, a preview'],
    ['src/renderer/components/SessionDialog/ProviderSegmentedControl.tsx', 'on a Codex account signed in on that machine or on its own sign-in; a preview, off by default).'],
    ['src/renderer/training-steps.ts', 'as a preview that is off by default, on another machine through the session helper, on its Codex account'],
    // 2.1.3-beta.30 (plan section 7, L9): the preview runs in the app on every system, and a Codex
    // config runs on a Mac or a Windows machine you added too, so README says so.
    ['README.md', 'a Codex config runs on a Linux machine, a Mac or a Windows machine you added, through the session helper only (a preview, off by default)'],
    ['README.md', 'Sessions run on this computer, or on a Linux machine, a Mac or a Windows machine you added, through the session helper (a preview, off by default'],
  ]
  for (const [file, pin] of PINS) {
    it(`${file}: ${pin.slice(0, 50)}`, () => {
      expect(read(file)).toContain(pin)
    })
  }

  it('no surface still says the preview is in the app on Windows only, or that Codex there runs on Linux only', () => {
    for (const file of ['src/renderer/onboarding/hello-codex.ts', 'src/renderer/onboarding/codex-art.tsx', 'src/renderer/onboarding/AssistantsStep.tsx', 'src/renderer/onboarding/CodexReconfirmPage.tsx', 'src/renderer/onboarding/showcase-pages.ts', 'src/renderer/components/GuidedTour.tsx', 'src/renderer/components/SessionDialog/ProviderSegmentedControl.tsx', 'src/renderer/training-steps.ts', 'src/renderer/tips-library.ts']) {
      expect(read(file), file).not.toMatch(/a preview in the app on Windows|in a Windows preview|\(Windows preview\)|In the app on Windows, SSH|\(Windows, a preview|\*\*off by default\*\* \(Windows\)/)
    }
    expect(read('src/renderer/tips-library.ts')).not.toContain('a Codex config runs on Linux through the session helper only')
  })

  it('the Feature Guide reference says the preview runs in the app on every system', () => {
    expect(ALL_KNOWLEDGE).not.toContain('The preview is in the app on Windows only')
    expect(ALL_KNOWLEDGE).toContain('The preview runs in the app on Windows, macOS and Linux alike.')
  })
})

describe('the user guide', () => {
  it('no longer says there is no Codex over SSH, and names the Windows preview, Linux machines and arm64 not tried', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).not.toContain('No Codex over SSH in this release')
    // 2.1.3-beta.29 (plan section 7.6, L6.2): a Mac is taken now, and not tried, so the
    // released sentences that said Linux only and macOS not taken were changed to say so.
    // 2.1.3-beta.30 (plan section 7, L9): the preview runs in the app on every system, and a Windows machine is taken.
    expect(g).toContain('**Codex on another machine is a preview.**')
    expect(g).toContain('A Codex session on an arm64 Linux machine, such as a Raspberry Pi, has not been tried yet, nor has one on a Mac. On a Windows machine Codex starts, but a whole session there has not been tried yet.')
    expect(g).not.toMatch(/a preview in the app on Windows|Windows machines are not taken/)
    expect(g).not.toMatch(/for Linux machines only|macOS machines are not taken/)
  })

  it('the hooks bullet says Codex asks again after an update brings a new session helper to a machine', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).not.toContain('**Codex asks once per account to review the app\'s hooks.**')
    expect(g).toContain('and again for the first session after an app update brings a new session helper to that machine.')
  })

  it('the hooks bullet says what each answer to Codex\'s offer of a newer model does (beta.26, #506)', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain("Codex may also offer a newer model in an account's first session: *Try new model* moves the session to it, and *Use existing model* keeps the model the session was set up with.")
    expect(g).not.toContain('choose *Use existing model*')
    expect(g).not.toContain('either choice works')
  })
})

describe('the right-click tip names the box only where a program draws one', () => {
  it('Claude Code draws a box around its prompt, Codex draws none', () => {
    const body = tip('tip.right-click-paste')!.variants.primary.body
    expect(body).not.toContain('for Claude Code and Codex the rows of the box')
    expect(body).toContain('for a program that draws a box around its prompt, such as Claude Code, the rows of that box')
  })
})

describe('README and the Hello Codex page', () => {
  it("README names Codex accounts on a machine, Codex pictures, the Claude review from a Codex session and the ended sessions' files", () => {
    const r = read('README.md')
    expect(r).toContain('on a Codex account signed in on that machine or on its own Codex sign-in')
    expect(r).not.toContain("on that machine's own Codex sign-in);")
    expect(r).toContain('a Codex session there takes pictures the same way')
    expect(r).toContain('as does a Claude review asked for from a Codex session there')
    // 2.1.3-beta.32 (lane L10): the helper on a machine updates itself, and Check's toast says Checked with no counts (planning #566, #565)
    expect(r).toContain('removes the earlier copies that no session there still uses and the files of ended sessions')
    expect(r).toContain('and so does a Codex config (through the helper only)')
  })

  it('README says Codex on an arm64 machine has not been tried yet, beside the Codex config line', () => {
    // 2.1.3-beta.30 (plan section 7, L9): Codex starts on a Windows machine too, so the line names it.
    expect(read('README.md')).toContain('and so does a Codex config (through the helper only): it has run on Linux x86-64, and on a Windows machine it starts and shows its own sign-in screen; Codex on an arm64 Linux machine has not been tried yet.')
  })

  it('the Hello Codex hooks line says Codex asks again after an update brings a new session helper to a machine', () => {
    const h = read('src/renderer/onboarding/hello-codex.ts')
    expect(h).toContain('choose Trust all and continue. On another machine it asks again for the first session after an update brings a new session helper there.')
  })

  it('the Hello Codex launch page says an account signed in on the machine, not only its own sign-in', () => {
    const h = read('src/renderer/onboarding/hello-codex.ts')
    expect(h).toContain('on a Codex account signed in on that machine or on its own sign-in')
    expect(h).not.toContain("on that machine's own sign-in, and the dialog says so")
  })
})

describe('a whole Codex session on a machine is named as not tried yet (cut condition, final recheck)', () => {
  // ADR-030 "Codex sessions as built" and the parity fragment: only parts were
  // tried on a Linux x86-64 machine; the host lines of plan phase 7 have not
  // run. The picture-paste line already says so; the highlights, the first two
  // Codex-on-a-machine changes and the Feature Guide reference say it the same
  // way. Drop these when the host lines run.
  const NOT_TRIED = 'a whole Codex session there from the app has not been tried yet'
  const entry = changelog.find((e) => e.version === '2.1.3-beta.25')!
  const change = (start: string) => entry.changes.find((c) => c.description.startsWith(start))!.description

  it('the beta.25 highlights say it', () => {
    expect(entry.highlights).toContain('So far only parts of this were tried on a Linux x86-64 machine, and ' + NOT_TRIED + '.')
  })

  it('the launch change says it', () => {
    expect(change('A Codex config can now run on a Linux machine you added')).toContain('So far only parts of this were tried on a Linux x86-64 machine; ' + NOT_TRIED + '.')
  })

  it('the what-a-session-has change says it', () => {
    expect(change('A Codex session on a machine now has what one on this computer has.')).toContain('So far only parts of this were tried on a Linux x86-64 machine; ' + NOT_TRIED + '.')
  })

  it('the Codex-on-another-machine known issue says it', () => {
    expect(ALL_KNOWLEDGE).toContain('(see The Machines page, Pictures and reviews). So far only parts of this were tried on a Linux x86-64 machine, and ' + NOT_TRIED + '.')
  })
})
