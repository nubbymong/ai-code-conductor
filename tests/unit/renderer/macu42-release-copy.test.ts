// 2.1.3-beta.42 release copy for lane MACU42 pull request 1 (#788): a link in a
// terminal opens for http as well as https, and nothing else; a link that did
// not open says so; a localhost address printed on another machine is that
// machine's. The changelog guard checks only that CHANGELOG.md is in sync; this
// pins what each surface says now, so a later sweep cannot put back "https
// only" or drop the other machine's localhost. No word of the second assistant
// is in this file, for the WP1 gate (the legacy-assistant manifest lists every
// file that names it).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { TOAST_WORDS } from '../../../src/renderer/lib/tab-toast-words'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const source = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const tipBody = (id: string): string => flat(TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary.body)
const entry = changelog.find((e) => e.version === '2.1.3-beta.42')!
const lines = entry.changes.map((c) => flat(c.description))

describe('a link in a terminal (#788), as the surfaces say it', () => {
  it('the beta.42 entry says http opens, what never opens, the toast words and the other machine\'s localhost; CHANGELOG.md carries it', () => {
    const line = lines.find((l) => l.includes('A click on an http link in a terminal now opens it in your browser'))!
    expect(line).toBeTruthy()
    for (const part of [
      'a click on http://localhost:3000, the address a dev server prints, did nothing and said nothing',
      'An address the app finds in the text and one a program marks open the same way',
      'an address that is not http or https (a file, a script, another program\'s) never opens',
      'An http address with a user name or a password in it opens nothing',
      'a different scheme only (https shown, http behind) counts as another address',
      'now says Not opened in the tab\'s toast, where it was silent',
      'A link that names the computer it is read on (localhost or its loopback address) in a session on another machine is that machine\'s own address, so it opens nothing and the toast says On the other machine',
      // What works after a forward: the click still opens nothing there, the address is opened by hand.
      'On the other machine; forward its port to this computer, then open the address in your browser (right-click the link, Copy link address)',
      // The one removal of something that worked (and with a forwarded port worked well): said, not left to be found.
      'An https link of that kind used to open on this computer and now opens nothing as well.',
      'A sign-in tab still opens https addresses only',
    ]) {
      expect(line, part).toContain(part)
    }
    expect(line).not.toContain('to open it here')
    expect(source('CHANGELOG.md')).toContain(line)
    // The beta.42 entry names no address (tests/unit/renderer/macp41-picture-copy.test.ts holds the rule for the whole entry).
    expect(line).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)
  })

  // 2.1.3-beta.42 (PARI42 PR 7, D11): which place says what, so the line is true of each. The pane's bar, a page button and a command's page
  // watch show the words in the tab; the agent's tools return their own sentence, which says that localhost is the app's computer.
  it('the beta.42 entry says which place says On the other machine and what the agent\'s tools say; CHANGELOG.md carries it', () => {
    const line = lines.find((l) => l.startsWith('An address of this computer\'s own no longer opens in a session on another machine.'))!
    expect(line).toBeTruthy()
    for (const part of [
      'A page button, the address bar of the browser pane and the page watch of a command now refuse localhost and the other forms of this computer\'s own address for a tab on a machine you added, and say On the other machine',
      'The agent\'s browser tools (open_in_app_browser and vision_navigate) refuse the same addresses for a session on a machine and tell the agent that localhost is the app\'s computer',
    ]) {
      expect(line, part).toContain(part)
    }
    expect(source('CHANGELOG.md')).toContain(line)
    expect(line).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)
  })

  it('the toast says the words the surfaces name', () => {
    expect(TOAST_WORDS.linkNotOpened).toBe('Not opened')
    expect(TOAST_WORDS.linkOtherMachine).toBe('On the other machine')
  })

  it('the Feature Guide: http and https, what never opens, Not opened, the other machine\'s localhost, the sign-in tab; and not "https only" for a link', () => {
    const shortcuts = section('shortcuts')
    for (const part of [
      'A click on a link in a terminal opens it in your browser: an http or an https address',
      'whether the app found it in the text or a program marked it in its output',
      'so does one with a different scheme from the one it shows',
      'No other kind of address opens, whatever the text says (a file, a script, another program\'s address)',
      'neither does an http address with a user name or a password in it',
      'A link that did not open says Not opened in the tab\'s toast',
      'A link to localhost, 127.0.0.1 or [::1] in a session on another machine is that machine\'s own address, so it opens nothing and the toast says On the other machine; see Known issues',
      'A sign-in tab opens https addresses only: an http address there opens nothing and the tab says Not opened',
    ]) {
      expect(shortcuts, part).toContain(part)
    }
    expect(shortcuts).not.toContain('opens when you click it, https only')
  })

  it('Known issues: the other machine\'s localhost has its workaround', () => {
    const known = section('known-issues')
    expect(known).toContain('A link to localhost, 127.0.0.1 or [::1] that a session on another machine prints, such as a dev server there, opens nothing, and the tab says On the other machine')
    expect(known).toContain('Workaround: forward the port to this computer (for example ssh -L 3000:localhost:3000 with the machine\'s address)')
    // 2.1.3-beta.42 (PARI42 PR 7, D11): the machine's own tab refuses the address in its browser pane, so the workaround does not send the reader there.
    expect(known).toContain('then open the same address on this computer, in your own browser by hand or in the browser pane of a tab on this computer (the pane of the machine\'s own tab refuses it)')
  })

  it('the tip: http and https, a dev server\'s address, the other machine\'s localhost; no "https-only by design"', () => {
    const tip = tipBody('tip.terminal-links')
    expect(tip).toContain('**Click an http or https link** to open it in your default browser')
    expect(tip).toContain('a dev server\'s http://localhost address')
    expect(tip).toContain('A localhost link printed on another machine is that machine\'s own, so it opens nothing (the tab says **On the other machine**); forward its port to this computer, then open the address in your browser (right-click the link, **Copy link address**). Only http and https addresses open.')
    expect(tip).not.toContain('to open it here')
    expect(tip).not.toContain('https-only by design')
    expect(tip).not.toContain('http links are still copyable')
  })
})
