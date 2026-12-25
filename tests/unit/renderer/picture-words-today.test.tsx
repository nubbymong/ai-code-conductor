// @vitest-environment jsdom
/**
 * Lane MACP43 (issues 813 and 814): the words a person sees when a picture is not pasted, for every reason main can
 * answer, in a tab on this computer and in a tab on another machine, with the image paste key as each system names it
 * (Alt+V; Option+V on a Mac). The list was written from the code as it was before the words moved into one table
 * (src/shared/picture-words.ts) and it passed on it, so a word that changes shows here.
 *
 * What main sends is made by main's own code: notPasted (a tab here) and the helper tab's route (a tab there), then
 * noteForPlatform, as main/paste's logged() applies it. It is drawn by the real toast (components/TabToast.tsx) and
 * read by the same function the paste e2e reads it with.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/sessionStore', async () => {
  const { create: make } = await import('zustand')
  return { useSessionStore: make(() => ({ sessions: [{ id: 's1', createdAt: 1 }] })) }
})
vi.mock('../../../src/renderer/stores/paneOcclusionStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/stores/paneOcclusionStore')>()),
  useMenuOccludesNativePanes: () => {},
}))
vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: () => {} }))

const { TabToast } = await import('../../../src/renderer/components/TabToast')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { applyPasteResult } = await import('../../../src/renderer/utils/imagePaste')
const { notPasted, noteForPlatform, imagePasteKeyName } = await import('../../../src/shared/clipboard-paste')
const { CLAUDE_NOT_READY_WORDS } = await import('../../../src/shared/claude-screen')
const { helperPasteRoute, HELPER_NO_READER_NOTES } = await import('../../../src/main/paste/helper-route')
const { PICTURE_NO_READER_WHYS, PASTE_PICTURE_MAX } = await import('../../../src/main/session-helper/protocol')
const { PICTURE_OLD_HOLDER, PICTURE_NO_ASK } = await import('../../../src/main/remote-helper/session')
const { readToast } = await import('../../e2e/helpers/paste-toast-words')
import type { PasteKeyResult } from '../../../src/shared/clipboard-paste'
import type { HelperTabPaste, HelperRouteDeps } from '../../../src/main/paste/helper-route'
import type { ClipboardPasteDoorResult } from '../../../src/main/session-input'

type Seen = { text: string; hint: string; title: string }
type Case = { name: string; answer: () => Promise<PasteKeyResult> | PasteKeyResult; seen: (key: string) => Seen }

// ── The helper tab's route with fakes: one tab, one door answer ──
const BIG = Buffer.alloc(PASTE_PICTURE_MAX + 1, 1)
const picture = (png = Buffer.from('png'), jpg = Buffer.from('jpg')) => ({ isEmpty: () => false, toPNG: () => png, toJPEG: () => jpg })
const tab = (over: Partial<HelperTabPaste> & Record<string, unknown> = {}): HelperTabPaste => ({
  standIn: true, key: { bytes: '\u001bv' } as HelperTabPaste['key'],
  put: async () => ({ name: 'paste-1.png', sha256: 'a'.repeat(64) }), ...over,
})
const refusing = (code: string, why?: string) => async (): Promise<never> => { throw Object.assign(new Error(code), { code, ...(why ? { why } : {}) }) }

async function there(o: { tab?: HelperTabPaste; door?: ClipboardPasteDoorResult | 'throws'; picture?: ReturnType<typeof picture> | null; copied?: 'no-image' | 'too-large' } = {}): Promise<PasteKeyResult> {
  let clock = 0
  const deps: HelperRouteDeps = {
    tab: () => o.tab ?? tab(),
    readPicture: async () => (o.picture === null || o.copied ? null : (o.picture ?? picture())) as never,
    readCopiedImage: async () => ({ error: o.copied ?? 'no-image' }),
    write: async () => 'written',
    door: async () => { if (o.door === 'throws') throw new Error('gone'); return o.door ?? { outcome: 'placeholder' } },
    now: () => clock,
    sleep: async (ms) => { clock += ms },
  }
  return helperPasteRoute(deps).paste('s1', { press: { sessionId: 's1', chord: 'image', focused: false } })
}

// ── The words, as they are ──
const seen = (text: string, hint: string, title: string): Seen => ({ text, hint, title })
const NO_PICTURE = (k: string) => seen('No image in clipboard', 'copy an image', `No image in clipboard: copy an image or an image file, then press ${k}.`)
const TOO_LARGE = () => seen('Image too large', 'max 10 MB', 'Image too large to paste (max 10 MB).')
const TOO_LARGE_TO_SEND = () => seen('Image too large', 'max 20 MB', 'Image too large to send to the session\'s machine (max 20 MB).')
const SENTENCE_NOT_SENT = () => seen('Image not sent', 'press Enter', 'The picture is at the prompt and was not sent. Press Enter in the session to send it.')
const PROMPT_UP = () => seen('Image not sent', 'question on screen', 'The session is asking a question, so the picture was not sent. Answer the question in the session first; the picture may still be at its prompt.')
const NOT_RUNNING = () => seen('Not pasted: session not running', '', 'This session is not running, so nothing was pasted.')
const NOT_AVAILABLE_YET = () => seen('Image paste not available here', '', 'Image paste into this session is not available yet.')
const NOT_CONNECTED = () => seen('Not pasted: not connected', 'retry once back', 'This tab is not connected to its machine right now, so nothing was pasted. Try again once it is back.')
const NOT_SENT = () => seen('Image not pasted', 'try again', 'The picture could not be sent to the session\'s machine, so nothing was pasted.')
const NO_KEY_THERE = () => seen('Image ready', 'press paste key', 'The picture was sent to the session\'s machine. Press Claude Code\'s image paste key in the session to paste it.')
const SIGNED_OUT = () => seen('Nobody signed in there', 'sign in there', 'Image paste needs this account signed in on that machine\'s own screen.')
const MACHINE_BUSY = () => seen('Not pasted: machine busy', 'try again', 'Another image is being pasted on that machine.')
const inTab = (why: string): string => `Image paste is not available in this tab: ${why}.`

const HERE: Case[] = [
  { name: 'no-picture', answer: () => notPasted('no-picture'), seen: NO_PICTURE },
  { name: 'too-large', answer: () => notPasted('too-large'), seen: TOO_LARGE },
  { name: 'no-placeholder', answer: () => notPasted('no-placeholder'), seen: (k) => seen('Image not shown', `press ${k}`, `The picture is on the clipboard, but the session did not show it. Press ${k} in the session to paste it.`) },
  { name: 'no-placeholder, with why', answer: () => notPasted('no-placeholder', 'blocking-row'), seen: (k) => seen('Image not shown', `press ${k}`, `The picture is on the clipboard, but the session did not show it. Press ${k} in the session to paste it. The app could not see it because ${CLAUDE_NOT_READY_WORDS['blocking-row']}.`) },
  { name: 'sentence-not-sent', answer: () => notPasted('sentence-not-sent'), seen: SENTENCE_NOT_SENT },
  { name: 'prompt-on-screen', answer: () => notPasted('prompt-on-screen'), seen: PROMPT_UP },
  { name: 'busy', answer: () => notPasted('busy'), seen: (k) => seen('Not pasted: session busy', `press ${k}`, `The session was busy, so nothing was pasted. The picture is on the clipboard: press ${k} in the session.`) },
  { name: 'no-key', answer: () => notPasted('no-key'), seen: () => seen('Image ready', 'press paste key', 'The picture is on the clipboard. Press Claude Code\'s image paste key in the session to paste it.') },
  { name: 'no-clipboard-tool', answer: () => notPasted('no-clipboard-tool'), seen: (k) => seen('Clipboard tool missing', 'install xclip / wl-clipboard', `The picture is on the clipboard, but Claude Code cannot read it here: on Linux it reads the clipboard with xclip (X11) or wl-paste (Wayland), and the one this desktop needs is not installed. Install xclip (on Wayland, wl-clipboard), then press ${k} in the session.`) },
  { name: 'not-written', answer: () => notPasted('not-written'), seen: () => seen('Image not pasted', 'try again', 'The picture could not be put on the clipboard, so nothing was pasted.') },
  { name: 'not-available', answer: () => notPasted('not-available'), seen: NOT_AVAILABLE_YET },
  { name: 'session-gone', answer: () => notPasted('session-gone'), seen: NOT_RUNNING },
  { name: 'signed-out', answer: () => notPasted('signed-out'), seen: SIGNED_OUT },
  { name: 'machine-busy', answer: () => notPasted('machine-busy'), seen: MACHINE_BUSY },
]

const THERE: Case[] = [
  { name: 'no picture and no copied file', answer: () => there({ picture: null }), seen: NO_PICTURE },
  { name: 'a copied file over its limit', answer: () => there({ copied: 'too-large' }), seen: TOO_LARGE },
  { name: 'a picture over the limit to send', answer: () => there({ picture: picture(BIG, BIG) }), seen: TOO_LARGE_TO_SEND },
  { name: 'the holder says too large', answer: () => there({ tab: tab({ put: refusing('too-large') }) }), seen: TOO_LARGE_TO_SEND },
  { name: 'the link is down at the put', answer: () => there({ tab: tab({ put: refusing('not-connected') }) }), seen: NOT_CONNECTED },
  { name: 'the link changes before the key', answer: () => there({ door: { outcome: 'not-connected' } as ClipboardPasteDoorResult }), seen: NOT_CONNECTED },
  { name: 'the holder cannot store it', answer: () => there({ tab: tab({ put: refusing('io') }) }), seen: NOT_SENT },
  { name: 'the holder takes no such type', answer: () => there({ tab: tab({ put: refusing('wrong-type') }) }), seen: NOT_SENT },
  { name: 'a picture that cannot be encoded', answer: () => there({ picture: picture(Buffer.alloc(0)) }), seen: NOT_SENT },
  { name: 'a holder with no paste', answer: () => there({ tab: tab({ put: refusing('unknown-type') }) }), seen: NOT_AVAILABLE_YET },
  { name: 'nobody signed in', answer: () => there({ tab: tab({ put: refusing('signed-out') }) }), seen: SIGNED_OUT },
  { name: 'the machine busy for 10 s', answer: () => there({ tab: tab({ put: refusing('busy') }) }), seen: MACHINE_BUSY },
  ...PICTURE_NO_READER_WHYS.map((why): Case => ({ name: `no reader: ${why}`, answer: () => there({ tab: tab({ put: refusing('no-reader', why) }) }), seen: () => seen('Image paste not available here', '', inTab(HELPER_NO_READER_NOTES[why])) })),
  { name: 'a holder from an earlier version', answer: () => there({ tab: tab({ standIn: false, notAvailable: inTab(PICTURE_OLD_HOLDER), oldHolder: true }) }), seen: () => seen('Image paste not available here', 'restart tab', inTab(PICTURE_OLD_HOLDER)) },
  { name: 'a launch that could not ask', answer: () => there({ tab: tab({ standIn: false, notAvailable: inTab(PICTURE_NO_ASK) }) }), seen: () => seen('Image paste not available here', '', inTab(PICTURE_NO_ASK)) },
  { name: 'a tab that takes none', answer: () => there({ tab: tab({ standIn: false }) }), seen: NOT_AVAILABLE_YET },
  { name: 'a launch that gave no key', answer: () => there({ tab: tab({ key: undefined }) }), seen: NOT_AVAILABLE_YET },
  { name: 'a key the app cannot send', answer: () => there({ tab: tab({ key: { bytes: null } as HelperTabPaste['key'] }) }), seen: NO_KEY_THERE },
  { name: 'the door refuses the key', answer: () => there({ door: { outcome: 'refused-key' } as ClipboardPasteDoorResult }), seen: NO_KEY_THERE },
  { name: 'no placeholder', answer: () => there({ door: { outcome: 'no-placeholder' } }), seen: (k) => seen('Image not shown', `press ${k}`, `The picture was sent to the session's machine, but the session did not show it. Press ${k} in the session to paste it.`) },
  { name: 'no placeholder, with why', answer: () => there({ door: { outcome: 'no-placeholder', why: 'blocking-row' } }), seen: (k) => seen('Image not shown', `press ${k}`, `The picture was sent to the session's machine, but the session did not show it. Press ${k} in the session to paste it. The app could not see it because ${CLAUDE_NOT_READY_WORDS['blocking-row']}.`) },
  { name: 'no placeholder, a PNG-only holder', answer: () => there({ tab: tab({ pngOnly: true }), door: { outcome: 'no-placeholder' } }), seen: (k) => seen('Image not shown', `press ${k}`, `The picture was sent to the session's machine, but Codex did not show it within 10 seconds, so nothing more was typed. A command Codex is running may be reading its clipboard there: press ${k} again once it finishes.`) },
  { name: 'the session busy', answer: () => there({ door: { outcome: 'busy' } as ClipboardPasteDoorResult }), seen: (k) => seen('Not pasted: session busy', `press ${k}`, `The session was busy, so nothing was pasted. Press ${k} in the session to try again.`) },
  { name: 'the sentence not sent', answer: () => there({ door: { outcome: 'sentence-not-sent' } as ClipboardPasteDoorResult }), seen: SENTENCE_NOT_SENT },
  { name: 'a question up', answer: () => there({ door: { outcome: 'prompt-on-screen' } as ClipboardPasteDoorResult }), seen: PROMPT_UP },
  { name: 'the session gone', answer: () => there({ door: 'throws' }), seen: NOT_RUNNING },
]

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  ;(window as any).matchMedia = (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })
  delete (window as any).electronAPI
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  ;(window as any).electronPlatform = undefined
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
})

describe.each(['win32', 'darwin'])('the words of a picture not pasted, on %s', (platform) => {
  const key = imagePasteKeyName(platform)
  it.each([...HERE.map((c) => ({ ...c, where: 'here' })), ...THERE.map((c) => ({ ...c, where: 'there' }))])('a tab $where: $name', async (c) => {
    ;(window as any).electronPlatform = platform
    const answered = await c.answer()
    expect(answered.outcome).toBe('not-pasted')
    const sent = answered.outcome === 'not-pasted' ? { ...answered, note: noteForPlatform(answered.note, platform) } : answered
    act(() => { root.render(React.createElement(TabToast, { key: 's1', sessionId: 's1' })) })
    act(() => { applyPasteResult('s1', sent, { focused: false, textChord: false }) })
    const toast = container.ownerDocument.body.querySelector('[role="status"]')
    expect(toast).not.toBeNull()
    const read = readToast(toast!)
    expect({ text: read.text, hint: read.hint ?? '', title: read.title }).toEqual(c.seen(key))
  })
})
