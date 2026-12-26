// The paste route's side of the one request for a picture (lane MACP41, stage 2 of the first lane of
// 2.1.3-beta.42, issue 813; the design's sections 2.2 to 2.3 and 7): src/main/paste/helper-route.ts,
// against a fake tab whose `put` gives the one-use press (src/main/session-helper/picture-press.ts)
// and a fake door, with a clock that is passed in (no test waits for a real deadline).
//  - The machine's turn is taken (`busy` at put): asked again every 500 ms, up to 10 s, then
//    "Not pasted: machine busy" (reason machine-busy), nothing typed; any other refusal answers at
//    once, and a free turn goes on as before.
//  - The closed answers of the holder, each its own row: `signed-out`, `no-reader` (with its closed
//    word, which picks the hover sentence), `wrong-type` (too large for a JPEG, else not pasted).
//    None carries the holder's own text.
//  - The key goes through the press: the door is handed it; once the door has answered the route
//    settles it (a key not yet written is withdrawn), and ends the picture's turn with `file.done`
//    only as the design's table says: key never sent, placeholder showed (placeholder, sent,
//    sentence-not-sent), or a key the app cannot send (at file.stored).
//  - A door that says the link changed before the key: "Not pasted: not connected".
import { describe, it, expect, beforeEach } from 'vitest'
import type { NativeImage } from 'electron'
import { HolderError } from '../../../src/main/session-helper/connection'
import type { PictureKey } from '../../../src/main/session-helper/picture-press'
import { PICTURE_NO_READER_WHYS } from '../../../src/main/session-helper/protocol'
import {
  HELPER_NO_READER_NOTES, MACHINE_BUSY_RETRY_MS, MACHINE_BUSY_WAIT_MS,
  helperPasteRoute, type HelperRouteDeps, type HelperTabPaste,
} from '../../../src/main/paste/helper-route'
import { PICTURE_ROWS } from '../../../src/shared/picture-words'
// The sentences of a tab on another machine (the table's).
const HELPER_TOO_LARGE_NOTE = PICTURE_ROWS['too-large-to-send'].note
const HELPER_NOT_CONNECTED_NOTE = PICTURE_ROWS['not-connected'].note
const HELPER_NOT_SENT_NOTE = PICTURE_ROWS['not-written'].noteThere!
const HELPER_NO_KEY_NOTE = PICTURE_ROWS['no-key'].noteThere!
import { notPasted } from '../../../src/shared/clipboard-paste'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const JPG = Buffer.from([0xff, 0xd8, 0xff, 9, 9])
const picture = (png = PNG, jpg = JPG) => ({ isEmpty: () => png.length === 0, toPNG: () => png, toJPEG: () => jpg }) as unknown as NativeImage
const ESC_V = '\u001bv'

/** A press that records what the route does with it. `left`: the key had left when the door answered. */
function fakePress(left: boolean) {
  const calls: string[] = []
  const press: PictureKey = {
    press: async () => 'sent',
    settle: () => { calls.push('settle'); return left },
    done: () => { calls.push('done') },
  }
  return { calls, press }
}

let held: ReturnType<typeof fakePress>
let putErrors: Array<Error | null>
let puts: number
let doorCalls: Array<{ key: string; sentence: string | null; press: PictureKey | undefined }>
let doorAnswer: { outcome: string; why?: string } | Error
let clock: number
let slept: number[]
let tab: HelperTabPaste

beforeEach(() => {
  held = fakePress(true)
  putErrors = []
  puts = 0
  doorCalls = []
  doorAnswer = { outcome: 'placeholder' }
  clock = 1_000
  slept = []
  tab = {
    standIn: true,
    key: { bytes: ESC_V, chord: 'alt+v', from: 'default' },
    put: async (_bytes, kind) => {
      puts++
      const err = putErrors.shift()
      if (err) throw err
      return { name: `paste-${puts}.${kind}`, sha256: 'a'.repeat(64), press: held.press }
    },
  }
})

const deps = (): HelperRouteDeps => ({
  tab: () => tab,
  readPicture: async () => picture(),
  readCopiedImage: async () => ({ error: 'no-image' }),
  write: async () => 'written',
  door: async (_sid, key, sentence, press) => {
    doorCalls.push({ key, sentence, press })
    if (doorAnswer instanceof Error) throw doorAnswer
    return doorAnswer as never
  },
  now: () => clock,
  sleep: async (ms) => { slept.push(ms); clock += ms },
})
const paste = (focused = false) => helperPasteRoute(deps()).paste('h1', { press: { sessionId: 'h1', chord: 'image', focused } })
const busy = () => new HolderError('busy', 'another picture is being taken')

describe('the machine\'s turn is taken: asked again every 500 ms for up to 10 s, then said', () => {
  it('the wait is 500 ms and 10 s', () => {
    expect(MACHINE_BUSY_RETRY_MS).toBe(500)
    expect(MACHINE_BUSY_WAIT_MS).toBe(10_000)
  })

  it('a turn that frees after three tries goes on: the picture is sent, the key pressed through the press, nothing else said', async () => {
    putErrors = [busy(), busy(), busy()]
    expect(await paste()).toEqual({ outcome: 'pasted' })
    expect(puts).toBe(4)
    expect(slept).toEqual([500, 500, 500])
    expect(doorCalls).toHaveLength(1)
  })

  it('a turn that stays taken for 10 s: "machine busy", the key never pressed and the door never asked, a try every 500 ms', async () => {
    putErrors = Array.from({ length: 200 }, busy)
    expect(await paste()).toEqual({ outcome: 'not-pasted', reason: 'machine-busy', note: PICTURE_ROWS['machine-busy'].note })
    expect(doorCalls).toEqual([])
    expect(slept.every((ms) => ms === 500)).toBe(true)
    // From the first try (at 0) to the one at 10 s: 21 tries, 20 waits.
    expect(puts).toBe(21)
    expect(slept).toHaveLength(20)
    expect(clock - 1_000).toBe(10_000)
  })

  it('any other refusal during the wait answers at once', async () => {
    putErrors = [busy(), busy(), new HolderError('not-connected', 'x')]
    expect(await paste()).toEqual({ outcome: 'not-pasted', reason: 'not-connected', note: HELPER_NOT_CONNECTED_NOTE })
    expect(puts).toBe(3)
    expect(doorCalls).toEqual([])
  })

  // Left from the review of stage 2: a tab that closed while the route waited for the machine's turn is no
  // longer there to be told "not connected, try again once it is back".
  it('busy, then "not connected", with the tab gone by then: the session is gone (the tab is asked again)', async () => {
    putErrors = [busy(), busy(), new HolderError('not-connected', 'x')]
    let asked = 0
    const route = helperPasteRoute({ ...deps(), tab: () => { asked++; return puts >= 3 ? null : tab } })
    expect(await route.paste('h1', { press: { sessionId: 'h1', chord: 'image', focused: false } })).toEqual(notPasted('session-gone'))
    expect(puts).toBe(3)
    expect(asked).toBeGreaterThan(1)
    expect(doorCalls).toEqual([])
  })

  it('busy, then "not connected", with the tab still there: "not connected, try again" as before', async () => {
    putErrors = [busy(), new HolderError('not-connected', 'x')]
    const route = helperPasteRoute({ ...deps(), tab: () => tab })
    expect(await route.paste('h1', { press: { sessionId: 'h1', chord: 'image', focused: false } })).toEqual({ outcome: 'not-pasted', reason: 'not-connected', note: HELPER_NOT_CONNECTED_NOTE })
  })
})

describe('the closed answers of the holder, each its own row, none with the holder\'s text', () => {
  it('a Mac whose clipboard another program took that moment: not pasted, try again; any other "io" answer says it was not sent', async () => {
    putErrors = [new HolderError('io', 'the pasteboard refused the picture')]
    expect(await paste()).toEqual({ outcome: 'not-pasted', reason: 'not-written', note: 'Another program took that machine\'s clipboard in the same moment, so nothing was pasted.' })
    putErrors = [new HolderError('io', 'the clipboard mode did not put the picture')]
    expect(await paste()).toEqual({ outcome: 'not-pasted', reason: 'not-written', note: HELPER_NOT_SENT_NOTE })
    expect(Object.keys(PICTURE_ROWS)).not.toContain('mac-refused')
    expect(doorCalls).toEqual([])
  })

  it('signed-out: "Nobody signed in there", the sentence for the hover', async () => {
    putErrors = [new HolderError('signed-out', 'secret text of the machine /Users/x')]
    const r = await paste()
    expect(r).toEqual({ outcome: 'not-pasted', reason: 'signed-out', note: PICTURE_ROWS['signed-out'].note })
    expect(JSON.stringify(r)).not.toMatch(/secret|Users/)
    expect(PICTURE_ROWS['signed-out'].note).toBe('Image paste needs this account signed in on that machine\'s own screen.')
    expect(PICTURE_ROWS['machine-busy'].note).toBe('Another image is being pasted on that machine.')
    expect(doorCalls).toEqual([])
  })

  it('no-reader with each closed word: not available, the sentence of that word, no text of the machine', async () => {
    for (const why of PICTURE_NO_READER_WHYS) {
      putErrors = [new HolderError('no-reader', 'text of the machine /tmp/aicc-1000', why)]
      const r = await paste()
      expect(r, why).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: `Image paste is not available in this tab: ${HELPER_NO_READER_NOTES[why]}.` })
      expect(JSON.stringify(r)).not.toMatch(/aicc-1000|text of the machine/)
    }
    expect(Object.keys(HELPER_NO_READER_NOTES).sort()).toEqual([...PICTURE_NO_READER_WHYS].sort())
    expect(doorCalls).toEqual([])
  })

  it('no-reader with no closed word: the paste module\'s own "not available"', async () => {
    putErrors = [new HolderError('no-reader', 'whatever')]
    expect(await paste()).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: PICTURE_ROWS['not-available'].note })
  })

  it('wrong-type: a JPEG says too large (the PNG was over 20 MiB), a PNG says not pasted', async () => {
    putErrors = [new HolderError('wrong-type', 'x')]
    expect(await paste()).toEqual({ outcome: 'not-pasted', reason: 'not-written', note: HELPER_NOT_SENT_NOTE })
    const big = Buffer.alloc(20 * 1024 * 1024 + 1, 1)
    const r = helperPasteRoute({ ...deps(), readPicture: async () => picture(big, JPG) })
    putErrors = [new HolderError('wrong-type', 'x')]
    expect(await r.paste('h1', { press: { sessionId: 'h1', chord: 'image', focused: false } })).toEqual({ outcome: 'not-pasted', reason: 'too-large-to-send', note: HELPER_TOO_LARGE_NOTE })
  })
})

describe('a picture that did not show in a tab on a Mac that asks: one sentence more in the hover, as something to check', () => {
  const CHECK = 'If macOS asked on that Mac, accept it there. The setting is in System Settings, Privacy and Security, Paste from Other Apps.'
  it.each([[false], [true]])('its placeholder did not show (png only: %s)', async (pngOnly) => {
    doorAnswer = { outcome: 'no-placeholder' }
    tab = { ...tab, pngOnly }
    const elsewhere = (await paste()) as { note: string }
    tab = { ...tab, asksFirst: true }
    expect(await paste()).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: `${elsewhere.note} ${CHECK}` })
  })
  it.each([[{ outcome: 'busy' }], [{ outcome: 'sentence-not-sent' }], [{ outcome: 'not-connected' }], [{ outcome: 'prompt-on-screen' }]])('no other answer says it: %j', async (answer) => {
    doorAnswer = answer
    tab = { ...tab, asksFirst: true }
    expect(JSON.stringify(await paste())).not.toContain('macOS')
  })
})

describe('the tab is told a picture showed only when its placeholder was seen', () => {
  it.each([
    [{ outcome: 'placeholder' }, 1], [{ outcome: 'sent' }, 1], [{ outcome: 'sentence-not-sent' }, 1],
    [{ outcome: 'placeholder', unsure: true }, 0], [{ outcome: 'sentence-not-sent', unsure: true }, 0],
    [{ outcome: 'no-placeholder' }, 0], [{ outcome: 'busy' }, 0],
  ])('the door answers %j: told %i times', async (answer, times) => {
    let told = 0
    tab = { ...tab, shown: () => { told++ } }
    doorAnswer = answer
    await paste()
    expect(told).toBe(times)
  })
})

describe('the key goes through the press, and the turn ends as the design says', () => {
  it('the door is handed the press of the picture just stored, with the key and the sentence', async () => {
    await paste(false)
    expect(doorCalls).toHaveLength(1)
    expect(doorCalls[0].press).toBe(held.press)
    expect(doorCalls[0].key).toBe(ESC_V)
    expect(doorCalls[0].sentence).not.toBeNull()
  })

  it.each([['placeholder'], ['sent'], ['sentence-not-sent']])('key sent and the placeholder showed (%s): settled, then file.done', async (outcome) => {
    doorAnswer = { outcome }
    await paste()
    expect(held.calls).toEqual(['settle', 'done'])
  })

  it.each([['no-placeholder'], ['prompt-on-screen']])('key sent and no placeholder (%s): settled, and no file.done (the holder\'s 30 s)', async (outcome) => {
    doorAnswer = { outcome }
    await paste()
    expect(held.calls).toEqual(['settle'])
  })

  it.each([['busy'], ['not-connected'], ['no-placeholder'], ['prompt-on-screen']])('the key never left (%s): settled, then file.done at once', async (outcome) => {
    held = fakePress(false)
    doorAnswer = { outcome }
    await paste()
    expect(held.calls).toEqual(['settle', 'done'])
  })

  it('a door that throws: the session is gone; the press is settled, and the turn ends when the key never left', async () => {
    held = fakePress(false)
    doorAnswer = new Error('ports not registered')
    expect(await paste()).toMatchObject({ outcome: 'not-pasted', reason: 'session-gone' })
    expect(held.calls).toEqual(['settle', 'done'])
    held = fakePress(true)
    doorAnswer = new Error('ports not registered')
    await paste()
    expect(held.calls).toEqual(['settle'])
  })

  it('a key the app cannot send ("Image ready, press paste key"): the picture is stored, the turn ends at file.stored, the door is not asked', async () => {
    tab = { ...tab, key: { bytes: null, chord: 'ctrl+x ctrl+v', why: 'unexpressible' } }
    expect(await paste()).toEqual({ outcome: 'not-pasted', reason: 'no-key', note: HELPER_NO_KEY_NOTE })
    expect(doorCalls).toEqual([])
    expect(held.calls).toEqual(['settle', 'done'])
  })

  it('the door says the link changed before the key: "Not pasted: not connected"', async () => {
    doorAnswer = { outcome: 'not-connected' }
    held = fakePress(false)
    expect(await paste()).toEqual({ outcome: 'not-pasted', reason: 'not-connected', note: HELPER_NOT_CONNECTED_NOTE })
  })

  it('a tab whose put gives no press (an older package of the app, a test): the same route, nothing to settle', async () => {
    tab = { ...tab, put: async (_b, kind) => ({ name: `paste-1.${kind}`, sha256: 'a'.repeat(64) }) }
    expect(await paste()).toEqual({ outcome: 'pasted' })
    expect(doorCalls[0].press).toBeUndefined()
  })
})
