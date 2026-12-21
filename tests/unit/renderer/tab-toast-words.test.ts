/**
 * 2.1.3-beta.32, lane L19: review fix round 1: the words of
 * a tab's toast (src/renderer/lib/tab-toast-words.ts) are a state and at
 * most three words of action, the owner's rule: no
 * sentence, no full stop, nothing over 60 characters.
 *
 * Pinned here:
 *  - every sentence the app hands the paste hint store (main's paste
 *    answers, this computer's and the session helper's, a remote tab's "not
 *    available in this tab" with each why; Snap's; the terminal's) is read as
 *    a state and at most three words, with the sentence kept on the title
 *    (review MAJOR: before, all but two were drawn as their whole sentence);
 *  - every list of the toast's own words keeps the rule: TOAST_WORDS,
 *    PARTNER_NOT_TYPED, MISS_WORDS, and the words the counts make (review
 *    NIT: the rule test covered TOAST_WORDS only).
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import {
  TOAST_WORDS, PARTNER_NOT_TYPED, MISS_WORDS, LAUNCH_WORDS, wordsOfNote, hintText, missHint, sentTo, typedInto, sentAndTyped, partnerNotTyped,
  notDeliveredTo, sentWithout, someSentWithout, alreadySent, DECISION_HINTS, DECISION_WORDS, decisionName, decisionSent, decisionToastWords,
  type MissCause, type ToastWords,
} from '../../../src/renderer/lib/tab-toast-words'
import { DECISION_FAILURE_REASONS, DECISION_WAITING_REASONS, decisionNoticeText } from '../../../src/shared/canvas-decision-notice'
import { approvalMarkerLineFor, reviewMarkerLineFor } from '../../../src/shared/canvas-marker-line'
import { PASTE_NOTES, PASTE_MAY_BE_SENT_NOTE, PASTE_MAY_BE_SENT_WHY, PASTE_COPIED_IMAGE_MAX_BYTES, noteForPlatform, notPasted, type PasteNotPastedReason } from '../../../src/shared/clipboard-paste'
import { PASTE_PICTURE_MAX, PICTURE_NO_READER_WHYS } from '../../../src/main/session-helper/protocol'
import { PICTURE_OLD_HOLDER } from '../../../src/main/remote-helper/session'
import { CLAUDE_NOT_READY_WORDS } from '../../../src/shared/claude-screen'
import { SNAP_NO_DESKTOP_TEXT } from '../../../src/shared/snap-engine'
import * as helperRoute from '../../../src/main/paste/helper-route'
import { carryNote } from '../../../src/renderer/utils/launchNote'
import { LEFT_OUT_LEAD } from '../../../src/shared/extra-args-marks'
import { claudeExtraArgsProblem } from '../../../src/shared/extra-args'

const ROOT = path.resolve(__dirname, '../../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')
/** A single-quoted literal of a source file, as the program reads it. */
const unquote = (s: string) => s.replace(/\\'/g, '\'')

/** Words: what a word counts as in a hint ("press Alt+V" is two). */
const wordCount = (s: string) => s.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length

/** The rule every line of the toast keeps. */
function expectState(w: { text: string; hint?: string }, hintWords = 3) {
  for (const line of [w.text, w.hint ?? '']) {
    expect(line.length).toBeLessThanOrEqual(60)
    expect(line.trim().endsWith('.')).toBe(false)
  }
  expect(w.text.length).toBeLessThanOrEqual(32)
  expect(wordCount(w.hint ?? '')).toBeLessThanOrEqual(hintWords)
}

const plain = (w: ToastWords) => ({ text: w.text, hint: w.hint ? hintText(w.hint) : undefined })

// ---- Every sentence the app hands the store -----------------------------

/** The paste module's own, by reason, as Windows and Linux name the key. */
const PASTE_WORDS: Record<PasteNotPastedReason, { text: string; hint?: string }> = {
  'no-picture': { text: 'No image in clipboard', hint: 'copy an image' },
  'too-large': { text: 'Image too large', hint: 'max 10 MB' },
  'no-placeholder': { text: 'Image not shown', hint: 'press Alt+V' },
  'sentence-not-sent': { text: 'Image not sent', hint: 'press Enter' },
  'prompt-on-screen': { text: 'Image not sent', hint: 'question on screen' },
  busy: { text: 'Not pasted: session busy', hint: 'press Alt+V' },
  'no-key': { text: 'Image ready', hint: 'press paste key' },
  'no-clipboard-tool': { text: 'Clipboard tool missing', hint: 'install xclip / wl-clipboard' },
  'not-written': { text: 'Image not pasted', hint: 'try again' },
  'not-available': { text: 'Image paste not available here' },
  'session-gone': { text: 'Not pasted: session not running' },
}

/** The session helper route's own (src/main/paste/helper-route.ts), by its
 *  constant's name. */
const HELPER_WORDS: Record<string, { text: string; hint?: string }> = {
  HELPER_TOO_LARGE_NOTE: { text: 'Image too large', hint: 'max 20 MB' },
  HELPER_NOT_CONNECTED_NOTE: { text: 'Not pasted: not connected', hint: 'retry once back' },
  HELPER_NOT_SENT_NOTE: { text: 'Image not pasted', hint: 'try again' },
  HELPER_NO_PLACEHOLDER_NOTE: { text: 'Image not shown', hint: 'press Alt+V' },
  HELPER_MAY_BE_SENT_NOTE: { text: 'May already be sent', hint: 'Look for [Image #N], else Alt+V' },
  HELPER_NO_KEY_NOTE: { text: 'Image ready', hint: 'press paste key' },
  HELPER_BUSY_NOTE: { text: 'Not pasted: session busy', hint: 'press Alt+V' },
}

describe('every sentence the paste hint store is handed is a state and at most three words (review MAJOR, fix round 1)', () => {
  it.each(Object.keys(PASTE_WORDS) as PasteNotPastedReason[])('the paste module\'s %s', (reason) => {
    const note = PASTE_NOTES[reason]
    const w = wordsOfNote(note)
    expect(plain(w)).toEqual(PASTE_WORDS[reason])
    expect(w.title).toBe(note)
    expectState(plain(w))
    // A Mac's spelling keeps the words, with its own key.
    const mac = wordsOfNote(noteForPlatform(note, 'darwin'))
    expect(mac.text).toBe(PASTE_WORDS[reason].text)
    expect(hintText(mac.hint)).toBe((PASTE_WORDS[reason].hint ?? '').replace('Alt+V', 'Option+V'))
  })

  it('a picture not shown keeps its words with every why the paste module adds after it', () => {
    for (const why of Object.keys(CLAUDE_NOT_READY_WORDS)) {
      const r = notPasted('no-placeholder', why)
      if (r.outcome !== 'not-pasted') throw new Error('not a refusal')
      const w = wordsOfNote(r.note)
      expect(['Image not shown', 'May already be sent']).toContain(w.text)
      expect(w.title).toBe(r.note)
      expectState(plain(w), w.text === 'May already be sent' ? 6 : 3)
    }
    const maybe = notPasted('no-placeholder', PASTE_MAY_BE_SENT_WHY)
    expect(maybe.outcome === 'not-pasted' && maybe.note).toBe(PASTE_MAY_BE_SENT_NOTE)
  })

  it('every note of the session helper\'s route has its words; a new one fails here until it has', () => {
    const notes = Object.entries(helperRoute).filter(([k, v]) => /^HELPER_\w+_NOTE$/.test(k) && typeof v === 'string') as Array<[string, string]>
    expect(notes.length).toBeGreaterThanOrEqual(Object.keys(HELPER_WORDS).length + 1)
    for (const [name, note] of notes) {
      const w = wordsOfNote(note)
      expect(w.title, name).toBe(note)
      // The mockup's own "May already be sent" hint is six words; every
      // other is at most three.
      expectState(plain(w), w.text === TOAST_WORDS.mayBeSent ? 6 : 3)
      if (name in HELPER_WORDS) expect(plain(w), name).toEqual(HELPER_WORDS[name])
      else expect(plain(w), name).toEqual({ text: 'Image not shown', hint: 'press Alt+V' })
    }
  })

  it('a remote tab\'s "not available in this tab", for each why its session gives (src/main/remote-helper/session.ts)', () => {
    const src = read('src', 'main', 'remote-helper', 'session.ts')
    expect(src).toContain('`Image paste is not available in this tab: ${why}.`')
    // Lane MACP41 (stage 4): the Windows branch's own old-helper reason is gone; a holder with no way to paste a picture
    // says the one reason of every system. Stage 6: the Linux socket sentences are gone with the app's own reads of the socket;
    // a launch that could not ask for a reader keeps its one line.
    expect(src.includes('HOST_CLIPBOARD_OLD_HELPER'), 'HOST_CLIPBOARD_OLD_HELPER').toBe(false)
    const old = unquote(/PICTURE_OLD_HOLDER = '((?:[^'\\]|\\.)*)'/.exec(src)![1])
    const noAsk = unquote(/PICTURE_NO_ASK = '((?:[^'\\]|\\.)*)'/.exec(src)![1])
    const whys = [old, noAsk]
    expect(src).not.toMatch(/'[^'\n]*\bsocket\b[^'\n]*'/)
    for (const why of whys) {
      const note = `Image paste is not available in this tab: ${why}.`
      const w = wordsOfNote(note)
      const hint = /Press Check on the Machines page/.test(why) ? 'update helper' : /start this tab again/.test(why) ? 'restart tab' : undefined
      expect(plain(w), why).toEqual({ text: 'Image paste not available here', hint })
      expect(w.title).toBe(note)
    }
  })

  // Lane MACP41 (stage 2, issue 813): the Mac's own sentence and "Not on Macs yet" are gone. A tab whose holder offers
  // no way to paste a picture (kept from before the update) says so by what the holder offers, in words that name no
  // system, and the toast reads it as "restart tab".
  it('an old holder\'s "not available in this tab" is the same words with the hint restart tab, and names no system', () => {
    const note = `Image paste is not available in this tab: ${PICTURE_OLD_HOLDER}.`
    const w = wordsOfNote(note)
    expect(plain(w)).toEqual({ text: 'Image paste not available here', hint: 'restart tab' })
    expect(w.title).toBe(note)
    expect(PICTURE_OLD_HOLDER).not.toMatch(/Mac|Windows|Linux|socket|clipboard|Check/i)
    // The Windows old-helper reason keeps its own hint.
    expect(plain(wordsOfNote(`Image paste is not available in this tab: the session helper there is old. Press Check on the Machines page.`)).hint).toBe('update helper')
  })

  it('nothing says "Not on Macs yet" any more: not the rules, not the session\'s sentences', () => {
    expect(read('src', 'renderer', 'lib', 'tab-toast-words.ts')).not.toMatch(/Not on Macs yet|does not paste pictures into a Mac/)
    expect(read('src', 'main', 'remote-helper', 'session.ts')).not.toMatch(/HOST_CLIPBOARD_MAC|does not paste pictures into a Mac/)
  })

  // Recheck item 3: `no-reader`'s closed word picks today's full sentence for the hover; its row gives NO hint (an update
  // or a restart would not help), where an old holder's row does.
  it('each `no-reader` sentence is "Image paste not available here" with no hint, the sentence on the hover', () => {
    for (const why of PICTURE_NO_READER_WHYS) {
      const note = `Image paste is not available in this tab: ${helperRoute.HELPER_NO_READER_NOTES[why]}.`
      const w = wordsOfNote(note)
      expect(plain(w), why).toEqual({ text: 'Image paste not available here', hint: undefined })
      expect(w.title).toBe(note)
    }
  })

  // Recheck item 2: the "too large" row has two limits and the code carries each (never a guess in words).
  it('"Image too large": 10 MB for a copied image file in any tab, 20 MB for any other picture into a remote tab, each from its constant', () => {
    expect(plain(wordsOfNote(PASTE_NOTES['too-large']))).toEqual({ text: 'Image too large', hint: `max ${PASTE_COPIED_IMAGE_MAX_BYTES / (1024 * 1024)} MB` })
    expect(PASTE_COPIED_IMAGE_MAX_BYTES).toBe(10 * 1024 * 1024)
    expect(plain(wordsOfNote(helperRoute.HELPER_TOO_LARGE_NOTE))).toEqual({ text: 'Image too large', hint: `max ${PASTE_PICTURE_MAX / (1024 * 1024)} MB` })
    expect(PASTE_PICTURE_MAX).toBe(20 * 1024 * 1024)
  })

  it('Snap\'s and the terminal\'s', () => {
    const imagePaste = read('src', 'renderer', 'utils', 'imagePaste.ts')
    const notRunning = unquote(/NOT_RUNNING_NOTE = '((?:[^'\\]|\\.)*)'/.exec(imagePaste)![1])
    const terminal = read('src', 'renderer', 'components', 'TerminalView.tsx')
    const nothing = Array.from(terminal.matchAll(/\.show\(sessionId, '((?:[^'\\]|\\.)*)'\)/g), (m) => unquote(m[1]))
    expect(nothing.length).toBeGreaterThanOrEqual(3)
    const cases: Array<[string, { text: string; hint?: string }]> = [
      [SNAP_NO_DESKTOP_TEXT, { text: 'Snap: no desktop' }],
      [notRunning, { text: 'Terminal not running' }],
      ...nothing.map((n) => [n, { text: 'Nothing to paste', hint: 'no text copied' }] as [string, { text: string; hint?: string }]),
    ]
    for (const [note, words] of cases) {
      const w = wordsOfNote(note)
      expect(plain(w), note).toEqual(words)
      expect(w.title).toBe(note)
      expectState(plain(w))
    }
  })

  // Lane L19 recheck MINOR 2: a start's notes, once a bar of sentences above
  // the terminal, are the tab's toast too (TerminalView sayStartNote).
  // Lane L15, second review round (the owner's rule): a
  // terminal the session helper lost and the app started again says nothing
  // when it worked, so no sentence of that start is read here; one lost again
  // within a minute is Disconnected with Reconnect, the sentence its hover.
  it('a start\'s notes: a terminal the session helper lost and the app started again says nothing; one lost again is a state and one word of action, with the sentence as its hover (utils/heldTerminalLost.ts)', () => {
    const lostSrc = read('src', 'renderer', 'utils', 'heldTerminalLost.ts')
    expect(lostSrc).not.toMatch(/LOST_TERMINAL_NOTES|takeLostTerminalNote|startNotes/)
    const block = /export const LOST_AGAIN_NOTES = \{([\s\S]*?)\} as const/.exec(lostSrc)![1]
    const sentences = Array.from(block.matchAll(/(\w+): '((?:[^'\\]|\\.)*)'/g), (m) => unquote(m[2]))
    expect(sentences).toHaveLength(2)
    const view = read('src', 'renderer', 'components', 'TerminalView.tsx')
    expect(view).not.toMatch(/takeLostTerminalNote|restartedNote/)
    expect(view).toMatch(/raiseDisconnected\(sessionId, lost\.note\)/)
    expect(view).toMatch(/text: TOAST_WORDS\.disconnected,\r?\n\s*title: sentence,/)
    // The toast's own words are the state and the action; no sentence in them.
    expectState({ text: TOAST_WORDS.disconnected, hint: TOAST_WORDS.reconnect })
    for (const sentence of sentences) expect(sentence).not.toBe(TOAST_WORDS.disconnected)
  })

  // Round F4n finding 6: lane L15 took the success notes away, so the words table
  // keeps no rule and no state for them (owner rule #565: no dead sentence).
  it('a start\'s notes: no rule and no state is left for the lost-terminal sentences nothing gives any more', () => {
    // The four sentences the old notes said, as a note given to the toast: no rule reads them, so each is its own text.
    for (const note of [
      'The session helper lost this session, so the app restarted it and resumed the same conversation.',
      'The session helper lost this session, so the app restarted it. Pick its conversation to go on.',
      'The session helper lost this session, so the app restarted it.',
      'The session helper lost this terminal, so the app started it again.',
    ]) expect(wordsOfNote(note), note).toEqual({ text: note })
    // The states of a start's notes are the three that something still gives (the usual SSH path's is gone with the path).
    expect(Object.keys(LAUNCH_WORDS)).toEqual(['notCarried', 'argsLeftOut', 'planModeOff'])
    for (const text of Object.values(LAUNCH_WORDS)) expectState({ text })
    expect(read('src', 'renderer', 'lib', 'tab-toast-words.ts')).not.toMatch(/lost this (session|terminal)|lostSession|lostTerminal/)
  })

  it('a start\'s notes: a Switch account whose conversation did not come along whole (utils/launchNote.ts carryNote)', () => {
    const cases: Array<[Parameters<typeof carryNote>[0], string]> = [
      [{ code: 'too-large', message: 'Too large.', resumed: false }, 'new conversation'],
      [{ code: 'in-use', message: 'Another open session is on this conversation, so it was not carried over.', resumed: true }, 'older copy resumed'],
      [{ code: 'conversation-differs', message: 'x', resumed: true }, 'account copy resumed'],
      [{ code: 'too-large', message: '', resumed: false }, 'new conversation'],
    ]
    for (const [notice, hint] of cases) {
      const note = carryNote(notice, 'Personal')
      const w = wordsOfNote(note)
      expect(plain(w), note).toEqual({ text: 'Conversation not carried', hint })
      expect(w.title).toBe(note)
      expectState(plain(w))
    }
  })

  it('a start\'s notes: saved arguments a start left out (said as a note of its own beside another of the same start: terminalview-held-terminal-lost.test.tsx)', () => {
    const note = `${LEFT_OUT_LEAD} ${claudeExtraArgsProblem('--plugin-dir=C:/work/plugin', { host: 'posix' })}`
    expect(note).toMatch(/drive path/)
    const w = wordsOfNote(note)
    expect(plain(w)).toEqual({ text: 'CLI arguments left out', hint: 'edit the config' })
    expect(w.title).toBe(note)
    expectState(plain(w))
  })

  // 2.1.3-beta.38 (the remote cutover, ADR-046): the usual SSH path's note
  // is read by its reason KEY (lib/routeStateToast.ts, route-states.test.ts),
  // no longer by its sentence here: a sentence no rule reads is its own text.
  it('a start\'s note of the usual SSH path is no longer read by its sentence', () => {
    const note = 'This tab took the usual SSH path, not the session helper, because it runs in a container.'
    expect(wordsOfNote(note)).toEqual({ text: note })
    expect(Object.keys(LAUNCH_WORDS)).not.toContain('usualPath')
  })

  it('a note already in words is shown as it was given, with no title of its own', () => {
    expect(wordsOfNote('Nothing to paste')).toEqual({ text: 'Nothing to paste' })
    expect(wordsOfNote(TOAST_WORDS.noSession)).toEqual({ text: TOAST_WORDS.noSession })
  })
})

// ---- The toast's own words ------------------------------------------------

describe('the toast\'s own words keep the rule (review NIT, fix round 1: TOAST_WORDS alone was held)', () => {
  it('TOAST_WORDS', () => {
    for (const w of Object.values(TOAST_WORDS)) expectState({ text: w })
  })

  it('PARTNER_NOT_TYPED: a state and its hint', () => {
    for (const w of Object.values(PARTNER_NOT_TYPED)) expectState(w)
  })

  // Command buttons v1 (ADR-040, PR 2), review fix round: a tab whose
  // session runs on another machine has two partners, so a Not typed names
  // the one it was for, as the toast's where chip; and a partner on this
  // computer that had not started by the cap has its own words, not the
  // session helper's "not started, see partner view".
  it('partnerNotTyped: the machine by its given name, or This computer, as the where chip; none on a tab with one partner', () => {
    expect(partnerNotTyped(PARTNER_NOT_TYPED.connecting, 'pi5')).toEqual({ text: 'Not typed: partner connecting', hint: ['sign in, retry'], where: 'pi5' })
    expect(partnerNotTyped(PARTNER_NOT_TYPED.notUp, 'This computer')).toEqual({ text: 'Not typed: partner not up', hint: ['press again'], where: 'This computer' })
    expect(partnerNotTyped(PARTNER_NOT_TYPED.notUp)).toEqual({ text: 'Not typed: partner not up', hint: ['press again'] })
    expect(partnerNotTyped(PARTNER_NOT_TYPED.notUp, '  ')).not.toHaveProperty('where')
    expect(PARTNER_NOT_TYPED.notUp.hint).not.toBe(PARTNER_NOT_TYPED.nothingStarted.hint)
    expect(PARTNER_NOT_TYPED.notUp.text).not.toBe(PARTNER_NOT_TYPED.nothingStarted.text)
  })

  it('MISS_WORDS: at most three words each, and every cause has its words', () => {
    for (const w of Object.values(MISS_WORDS)) {
      expect(wordCount(w)).toBeLessThanOrEqual(3)
      expect(w.endsWith('.')).toBe(false)
    }
    const all = Object.keys(MISS_WORDS) as MissCause[]
    expect(missHint(Object.fromEntries(all.map((c) => [c, 1])))).toBe(all.map((c) => `1 ${MISS_WORDS[c]}`).join(', '))
  })

  // Review MAJOR (fix round 1): a canvas decision not delivered is the
  // toast ("Review 1 not delivered", "agent busy").
  it('a canvas decision: every reason the record keeps has its words, at most three; the name is the line’s own', () => {
    for (const r of [...DECISION_FAILURE_REASONS, ...DECISION_WAITING_REASONS]) {
      expect(DECISION_HINTS[r], r).toBeDefined()
      expect(wordCount(DECISION_HINTS[r])).toBeLessThanOrEqual(3)
    }
    for (const w of Object.values(DECISION_WORDS)) expectState({ text: w })
    const review = reviewMarkerLineFor('R12', 2, 'abc123')
    expect(decisionName(review)).toBe('Review 12')
    expect(decisionSent(review)).toBe('Review 12 sent')
    expect(decisionName(approvalMarkerLineFor('v3', 'abc123'))).toBe('Approval v3')
    expect(decisionName('anything else')).toBe('Decision')
    const failed = { key: 'abc123:R12', line: review, reason: 'busy-timeout', ended: false }
    expect(decisionToastWords(failed)).toEqual({ text: 'Review 12 not delivered', hint: ['agent busy'], title: decisionNoticeText(failed), sendable: true })
    // 2.1.3-beta.37 (recheck round 4): the composer door's wait in a session whose
    // turn events are heard has its own reason, and a short label of its own.
    for (const [reason, hint] of [['busy-turn-end', 'input box busy'], ['question-turn-end', 'question on screen']] as const) {
      const waiting = { ...failed, reason }
      expect(DECISION_HINTS[reason]).toBe(hint)
      expect(decisionToastWords(waiting)).toEqual({ text: 'Review 12 not delivered', hint: [hint], title: decisionNoticeText(waiting), sendable: true })
    }
    expect(decisionToastWords({ ...failed, reason: 'gateway-off' })).toBeNull()
    expect(decisionToastWords({ ...failed, reason: 'a-word-not-known', ended: true })).toMatchObject({ hint: ['session ended'] })
    expect(decisionToastWords({ ...failed, reason: undefined, ended: true })).toMatchObject({ hint: ['session ended'] })
  })

  it('the words the counts make: no full stop, a state, nothing over 60 characters', () => {
    for (const n of [1, 2, 97, 1000]) {
      for (const line of [sentTo(n), typedInto(n), sentAndTyped(n, n), notDeliveredTo(n), sentWithout(n), someSentWithout(n, n), alreadySent(n)]) {
        expect(line.length).toBeLessThanOrEqual(60)
        expect(line.endsWith('.')).toBe(false)
        expect(wordCount(line)).toBeLessThanOrEqual(6)
      }
    }
    expect(sentTo(1)).toBe('Sent to 1 session')
    expect(notDeliveredTo(3)).toBe('Not delivered to 3 sessions')
    expect(someSentWithout(1, 2)).toBe('1 sent without 2 characters')
  })
})
