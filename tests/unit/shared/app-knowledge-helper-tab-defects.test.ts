/**
 * 2.1.3-beta.25 plan phase 6 (aicc_planning#484): three small defects of a
 * tab through the session helper are fixed, so the Feature Guide (and Ask
 * Conductor, which reads it) no longer lists them as known issues.
 *
 * - Restart on a helper tab whose Connection is SSH keeps its conversation:
 *   its known issue (and its /resume workaround) is gone.
 * - A tab that re-attaches to a kept session takes pictures again: its known
 *   issue now names only the two cases left (the tab's account not signed in
 *   on that machine, and a session a version before 2.1.3-beta.21 started),
 *   each with its workaround.
 * - A canvas note sent just as an SSH Persistent tab is closed, quit or
 *   restarted is sent (its Enter goes before the tab lets go of its
 *   session): its known issue (the line left unsent at the prompt) is gone.
 *   The app update path does not wait for that Enter, so a narrower entry
 *   names that case alone, with its workaround (release review).
 */
import { describe, it, expect } from 'vitest'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

const body = (id: string): string => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
const issue = (start: string): string | undefined => body('known-issues').split('\n\n').find((p) => p.startsWith(start))

describe('the helper-tab defects fixed in 2.1.3-beta.25 are not known issues any more', () => {
  it('Restart on a helper tab whose Connection is SSH: no known issue says it starts a new conversation', () => {
    const k = body('known-issues')
    expect(k).not.toContain('Restart on a tab whose Connection is SSH starts a new conversation')
    expect(k).not.toContain('type /resume in the tab to pick the earlier conversation up')
  })

  it('a tab that came back to a kept session takes pictures as before; the known issue names only the two cases left, with their workarounds', () => {
    const k = issue('Image paste (preview): an SSH Persistent tab that came back to a session its machine kept')!
    expect(k).toBeDefined()
    expect(k).not.toContain('That session started before this app run could set up its paste.')
    expect(k).toContain('(after you quit or updated the app) takes pictures as before, but says image paste is not available yet, and sends nothing, in two cases: when the tab\'s account does not read as signed in on that machine, and when that session was started by a version of the app before 2.1.3-beta.21, which set up no paste for it.')
    // 2.1.3-beta.32 (lane L10): an account signs in on a machine from its Machines row on the Accounts page (planning #534, lane L7)
    expect(k).toContain('Workaround: in the first case, sign the account in on that machine (Sign in on the machine, in the Machines row of its details on the Accounts page), then Restart the tab; in the second, End the session')
  })

  it('a canvas note sent as an SSH Persistent tab closes: no known issue says it can stay typed and unsent at the prompt', () => {
    const k = body('known-issues')
    expect(k).not.toContain('an Agent Canvas note sent just as you close, quit or restart an SSH Persistent tab can stay typed, unsent')
    expect(k).not.toContain('press Enter there to send that line')
  })

  it('a canvas note sent in the moment an update closes the app: a known issue names that case alone, with its workaround', () => {
    const k = issue('Remote sessions through the session helper (preview): an Agent Canvas note sent in the moment an update closes the app')!
    expect(k).toBeDefined()
    expect(k).toContain("can be left typed, unsent, at an SSH Persistent tab's prompt, because the update does not wait for the note's Enter.")
    expect(k).toContain('Closing or restarting the tab, or quitting the app, does wait for it.')
    expect(k).toContain('Workaround: after the update, when the tab is back, look at its prompt, and if the note is there, press Enter to send it.')
  })
})
