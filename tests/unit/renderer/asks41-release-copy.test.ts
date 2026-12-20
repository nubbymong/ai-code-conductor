// 2.1.3-beta.42 release copy for lane ASKS41 PR 1 (#819, #820): a broadcast and
// Announce go to all, local or remote sessions; the Resume session dialog has
// Not now and Launch. The changelog guard checks only that CHANGELOG.md is in
// sync; this pins what each surface says now, so a later sweep cannot put back
// "Keep this session's account" as a button or "the app asks first, All or
// Choose sessions" for Announce. No word of the second assistant is in this
// file, for the WP1 gate (the legacy-assistant manifest lists every file that
// names it).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { WHATS_NEW_SECTIONS } from '../../../src/renderer/onboarding/WhatsNewV2Step'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const source = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const tipBody = (id: string): string => flat(TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary.body)
const entry = changelog.find((e) => e.version === '2.1.3-beta.42')!
const lines = entry.changes.map((c) => flat(c.description))

describe('the side of a broadcast and Announce (#819), as the surfaces say it', () => {
  it('the beta.42 entry names the switch, where it is, and what Send does in Announce; CHANGELOG.md carries it', () => {
    const line = lines.find((l) => l.includes('can now go to only the sessions on this computer or only the ones on another machine'))!
    expect(line).toBeTruthy()
    for (const part of ['The Broadcast row of the button dialog has a switch beside it, All, Local or Remote', 'the chooser a press opens has the same switch', 'with the number of sessions on each side', "Announce's box has it above its buttons", 'Send in Announce now goes at once to the side shown', 'Choose sessions beside it opens the chooser on that side', 'A side with no session is off, and a press is never widened to All', 'a button saved before this version goes to All, as it did']) {
      expect(line, part).toContain(part)
    }
    expect(source('CHANGELOG.md')).toContain(line)
  })

  it('the Feature Guide: the switch, its three sides, the saved side, the pill, Announce going at once, and an older button', () => {
    expect(knowledge).toContain('The chooser has a switch, All, Local or Remote, each with the number of sessions it covers')
    expect(knowledge).toContain('beside Broadcast in the dialog the same switch saves the side the press opens on, All unless you change it')
    expect(knowledge).toContain('A side with no session is off, and a button saved for it is never widened to All')
    expect(knowledge).toContain('Such a button shows a small pill that says all, local or remote')
    expect(knowledge).toContain('A button saved before 2.1.3-beta.42 goes to All as it did.')
    expect(knowledge).toContain('choose All, Local or Remote above its buttons')
    expect(knowledge).toContain('then press Enter or Send: from 2.1.3-beta.42 it goes at once to the sessions of that side, with no question first')
    expect(knowledge).toContain('Choose sessions, beside Send, opens the chooser, titled Send announcement to, on that side')
    // Review finding 4: a row of the list names a machine by the name the user gave it (the address only for one not added), and Announce's sentence says its side once.
    expect(knowledge).toContain("by tab name, Claude Code or Codex, and the machine's name for a session on another machine, every one ticked")
    expect(knowledge).not.toContain('and the SSH host, every one ticked')
    expect(knowledge).toContain('with no question first, and a side with no session cannot be sent to')
    expect(knowledge).not.toContain('with no question first, to the side shown')
    // The old words are gone: Announce no longer asks first, and the chooser's first button is Send.
    expect(knowledge).not.toContain('then press Enter or Send, and the chooser, titled Send announcement to, asks where it goes')
    expect(knowledge).not.toContain('All sends it once to every open Claude Code')
    expect(knowledge).not.toContain('Enter picks All, or Send once the list is open')
  })

  it('the tips: Shift+click, the right-click item and Announce say the switch', () => {
    const shift = tipBody('tip.command-broadcast-shift-click')
    expect(shift).toContain('The switch above picks the side, **All**, **Local** (this computer) or **Remote** (another machine). Enter presses Send')
    expect(shift).toContain('pick its side beside it; it then carries a small pill that says **all**, **local** or **remote**')
    expect(shift).not.toContain('Enter picks All')
    expect(tipBody('tip.command-send-to-all')).toContain('on the **All**, **Local**, **Remote** switch and **Choose sessions**, as a Shift+click does, opening on All')
    const announce = tipBody('tip.announce')
    expect(announce).toContain('pick **All**, **Local** (this computer) or **Remote** (another machine) above its buttons, and press **Enter** or **Send**: it goes at once to that side. **Choose sessions** opens **Send announcement to**, on that side')
    expect(announce).not.toContain('then choose where it goes in **Send announcement to**')
  })

  it('the README and the user guide say the side and no longer say Announce asks where it goes', () => {
    const readme = source('README.md')
    expect(readme).toContain('to the ones on this computer (Local), to the ones on another machine (Remote), or to the ones you pick')
    expect(readme).toContain('pick its side beside it, All, Local or Remote')
    expect(readme).not.toContain('a small chooser offers All or Choose sessions')
    const guide = source('docs/USER_GUIDE.md')
    expect(guide).toContain('pick **All**, **Local** (this computer) or **Remote** (another machine) above its buttons, and press **Enter** or **Send**: it goes at once to that side')
    expect(guide).toContain('with a switch beside it for the side it goes to: **All**, **Local** or **Remote**')
    expect(guide).not.toContain('and choose where it goes in **Send announcement to**: **All**, or the sessions you pick')
  })
})

describe("What's New, shown to someone coming from 2.1.2 (review finding 3)", () => {
  const items = WHATS_NEW_SECTIONS.flatMap((s) => s.items)

  it('names the right-click item as it is now, Broadcast, in its title and its text; no row still tells anyone to press Send to all sessions', () => {
    const row = items.find((i) => i.since === '2.1.3-beta.21' && i.desc.startsWith('Right-click a prompt button'))!
    expect(row).toBeTruthy()
    expect(row.title).toBe('Broadcast.')
    expect(row.desc).toBe('Right-click a prompt button: Broadcast sends one press to all, local or remote sessions, or those you pick.')
    for (const i of items) expect(`${i.title} ${i.desc}`, i.title).not.toMatch(/Send to all sessions/)
  })
})

describe('the Resume session dialog (#820), as the surfaces say it', () => {
  it('the beta.42 entry names Not now and Launch, Escape, Restart, and the next start; CHANGELOG.md carries it', () => {
    const line = lines.find((l) => l.startsWith('The Resume session dialog'))!
    expect(line).toBeTruthy()
    for (const part of ['Keep this session\'s account and Launch both started the session on the account shown', 'It now has Not now and Launch', 'Not now, or Escape, starts nothing and keeps the tab as it was, not started', 'Restart on that tab asks the account again, and so does the next start of the app', 'Cancel closes the new tab', 'Escape with the account menu open still closes only the menu']) {
      expect(line, part).toContain(part)
    }
    expect(source('CHANGELOG.md')).toContain(line)
  })

  it('the Feature Guide: a new session has Cancel and Launch, a reopened one Not now and Launch; Escape, Restart, next start', () => {
    expect(knowledge).toContain('A new session has Cancel and Launch: Cancel, and Escape, close the new tab.')
    expect(knowledge).toContain('A session the app reopens has Not now and Launch (from 2.1.3-beta.42; Keep this session\'s account is gone')
    expect(knowledge).toContain('Not now, and Escape, start nothing and keep the tab, not started, with its conversation, its account and its place, and it says Not started: not now. Restarting it asks the account again, and so does the next start of the app.')
    expect(knowledge).toContain('Escape in the open menu only closes the menu')
    expect(knowledge).not.toContain('Enter starts the session, Escape cancels')
  })
})
