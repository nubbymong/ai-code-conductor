import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'
import { createHash } from 'crypto'

/** The typed form the probe measured: the app's local prompt at the time,
 *  imageTransfer.ts composeLocalPathPrompt (the sentence, a space, the path).
 *  That line went with the path route in 2.1.3-beta.22 (ADR-032,
 *  aicc_planning#459), so its form is written out here. */
const typedLine = (path: string, sentence: string): string => `${sentence} ${path}`

/**
 * The parts of probe P11 (helper/probes/p11-probe.cjs and its stand-in model,
 * p11-model-stand-in.cjs; ADR-030, plan 2.1.3-beta.16 section X1) that decide
 * something without a real program: how the stand-in finds an image in a
 * Claude Code or Codex request and names the picture, what each form types,
 * each run's outcome, each form's verdict over the runs (the decision lines in
 * the probe's header, each shown able to fail) and what the verdicts mean for
 * X1.2. The probe itself is a measurement, run on the Windows test machine,
 * not here. Since 2.1.3-beta.21 (plan 6.3's CI line), also the stand-in's one
 * scripted turn for the review check (tests/live/remote-review.live.ts): which
 * request is the call and which the answer, and the two replies, read from
 * the stand-in served on this process's own loopback.
 *
 * Not checked here: the CLIs themselves, the screens the probe answers on its
 * way to a prompt, the stand-in as a running server for an image turn, and the
 * process clean-up (p19-record.cjs's code, tested in probe-p19-record.test.ts).
 */

const PROBES = resolve(__dirname, '../../../helper/probes')
const req = createRequire(join(PROBES, 'p11-probe.cjs'))
type Img = { way?: string; kind?: string; width?: number | null; height?: number | null; sha256?: string; bytes?: number; unreadable?: string }
type Look = { rows: string[]; placeholder: boolean; fileNameShown: boolean }
type Reading = {
  turn: { images: Img[]; pathInText?: boolean } | null
  looks?: Record<string, Look>
  bracketedPaste?: boolean | null
  enters?: number
  why?: string | null
}
type Form = { id: string; how: string; folder: string; verdict: boolean; quoted?: boolean; runs?: number }
const P = req('./p11-probe.cjs') as {
  FORMS: Form[]
  PICTURE: Buffer
  PICTURE_INFO: Required<Img>
  appPictureName: (d: Date) => string
  writesFor: (form: Form, picturePath: string, sentence: string) => Array<{ what: string; data: string; afterMs: number; look: string }>
  samePicture: (img: Img | null) => string | null
  outcomeOf: (r: Reading) => string
  formVerdict: (form: Form, readings: Reading[], runs: number) => { verdict: string; outcomes: string[]; summary: string }
  forX12: (claude: Record<string, { verdict: string }> | undefined) => string
  sanitizer: (pairs: Array<[string, string]>) => (v: unknown) => unknown
  RULES: Record<string, Array<{ label: string; re: RegExp; keys: string[] | ((text: string) => string[]) }>>
  READY: Record<string, RegExp>
}
const S = req('./p11-model-stand-in.cjs') as {
  classify: (path: string, body: unknown) => { api: string; kind: string; run: string | null; images: Img[]; text: string | null } | null
  pictureInfo: (buf: Buffer) => Img
  urlPicture: (url: string) => Img
}

const form = (id: string): Form => P.FORMS.find((f) => f.id === id) as Form
const b64 = P.PICTURE.toString('base64')
const three = <T>(x: T): T[] => [x, x, x]
const attached: Reading = { turn: { images: [{ ...P.PICTURE_INFO }] } }
const notAttached: Reading = { turn: { images: [] } }
const noTurn: Reading = { turn: null, why: 'no turn reached the stand-in within 20 s of either Enter' }

describe('P11: the probe picture and how the stand-in names a picture', () => {
  it('the embedded picture is the 96 by 64 JPEG the header names, by its SHA-256', () => {
    expect(P.PICTURE_INFO).toMatchObject({ kind: 'jpeg', width: 96, height: 64, bytes: P.PICTURE.length })
    expect(createHash('sha256').update(P.PICTURE).digest('hex')).toBe('96cd0bda2e11e97a24180b9f967a3dbecb46f3bb8579c19e234497a44657bef6')
    expect(P.PICTURE_INFO.sha256).toBe('96cd0bda2e11e97a24180b9f967a3dbecb46f3bb8579c19e234497a44657bef6')
  })
  it('reads a PNG and a GIF header for the size, and names anything else unknown with no size', () => {
    const png = Buffer.alloc(33)
    png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(0x0d0a1a0a, 4); png.writeUInt32BE(96, 16); png.writeUInt32BE(64, 20)
    expect(S.pictureInfo(png)).toMatchObject({ kind: 'png', width: 96, height: 64 })
    const gif = Buffer.from('GIF89a\u0060\u0000\u0040\u0000', 'latin1')
    expect(S.pictureInfo(gif)).toMatchObject({ kind: 'gif', width: 96, height: 64 })
    expect(S.pictureInfo(Buffer.from('not a picture'))).toMatchObject({ kind: 'unknown', width: null, height: null })
  })
  it('a data URL is decoded; a web address is named as one, never fetched', () => {
    expect(S.urlPicture(`data:image/jpeg;base64,${b64}`)).toMatchObject({ way: 'data url', mediaType: 'image/jpeg', sha256: P.PICTURE_INFO.sha256, width: 96 })
    expect(S.urlPicture('https://example.invalid/x.jpg')).toEqual({ way: 'url' })
  })
})

describe('P11: which request is the turn, and the images it carries', () => {
  const text = 'p11 probe claude-paste-2: please view the image.'
  const anthropic = (extra: Record<string, unknown>) => ({ stream: true, tools: [{ name: 'Read' }], ...extra })
  it('Claude Code: a streamed request with tools whose user text names a run is the turn, with its image blocks', () => {
    const c = S.classify('/v1/messages', anthropic({ messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64 } }, { type: 'text', text }] }] }))
    expect(c).toMatchObject({ api: 'anthropic', kind: 'turn', run: 'claude-paste-2' })
    expect(c!.images).toHaveLength(1)
    expect(P.samePicture(c!.images[0])).toBe('the same bytes')
  })
  it('Claude Code: no stream, no tools or no run named is not the turn; text alone carries no image', () => {
    expect(S.classify('/v1/messages', { stream: false, tools: [{}], messages: [{ role: 'user', content: text }] })!.kind).toBe('ok')
    expect(S.classify('/v1/messages', { stream: true, tools: [], messages: [{ role: 'user', content: text }] })!.kind).toBe('ok')
    expect(S.classify('/v1/messages', anthropic({ messages: [{ role: 'user', content: 'hello' }] }))!.kind).toBe('ok')
    expect(S.classify('/v1/messages', anthropic({ messages: [{ role: 'user', content: `${text} C:\\x\\shot.jpg` }] }))!.images).toEqual([])
  })
  it('Claude Code: an image inside a tool result counts; one given by URL is named by its way', () => {
    const c = S.classify('/v1/messages', anthropic({ messages: [{ role: 'user', content: [{ type: 'tool_result', content: [{ type: 'image', source: { type: 'url', url: 'https://x.invalid' } }] }, { type: 'text', text }] }] }))
    expect(c!.images).toEqual([{ way: 'url' }])
  })
  it('Codex: a request with tools whose user item names a run is the turn, its input_image read from the data URL', () => {
    const c = S.classify('/v1/responses', { tools: [{ name: 'shell' }], input: [{ role: 'user', content: [{ type: 'input_text', text: '<environment_context/>' }] }, { role: 'user', content: [{ type: 'input_image', image_url: `data:image/jpeg;base64,${b64}` }, { type: 'input_text', text: 'p11 probe codex-typed-1: please view the image.' }] }] })
    expect(c).toMatchObject({ api: 'responses', kind: 'turn', run: 'codex-typed-1' })
    expect(c!.images[0]).toMatchObject({ way: 'data url', sha256: P.PICTURE_INFO.sha256 })
    expect(S.classify('/v1/responses', { tools: [], input: [{ role: 'user', content: 'p11 probe codex-typed-1: x' }] })!.kind).toBe('ok')
  })
  it('records only the text part that names the run, not a block of the CLI\'s own before it (Claude Code 2.1.330)', () => {
    const typed = `${text} C:\\T\\p11-x\\shot.jpg`
    const c = S.classify('/v1/messages', anthropic({ messages: [{ role: 'user', content: [{ type: 'text', text: `<system-reminder>\n${'x'.repeat(500)}\n</system-reminder>` }, { type: 'text', text: typed }] }] }))
    expect(c).toMatchObject({ kind: 'turn', run: 'claude-paste-2', text: typed })
    const r = S.classify('/v1/responses', { tools: [{}], input: [{ role: 'user', content: [{ type: 'input_text', text: '<environment_context/>' }, { type: 'input_text', text: typed }] }] })
    expect(r!.text).toBe(typed)
  })
  it('an assistant message is not read for images or the run', () => {
    const c = S.classify('/v1/messages', anthropic({ messages: [{ role: 'assistant', content: [{ type: 'image', source: { type: 'base64', data: b64 } }, { type: 'text', text }] }] }))
    expect(c).toMatchObject({ kind: 'ok', run: null, images: [] })
  })
})

describe('P11: what each form types', () => {
  const path = 'C:\\T\\p11-x\\claude-paste-1\\localappdata\\AI Code Conductor\\resources\\screenshots\\screenshot-2026-11-23-221500.jpg'
  const sentence = 'p11 probe claude-paste-1: please view the image.'
  it('names the picture as Snap names one', () => {
    expect(P.appPictureName(new Date('2026-11-23T22:15:00.123Z'))).toBe('screenshot-2026-11-23-221500.jpg')
  })
  it('paste: the path in bracketed paste markers, then a space and the sentence, each its own write', () => {
    expect(P.writesFor(form('paste'), path, sentence).map((w) => w.data)).toEqual([`\u001b[200~${path}\u001b[201~`, ` ${sentence}`])
    expect(P.writesFor(form('paste-quoted'), path, sentence)[0].data).toBe(`\u001b[200~"${path}"\u001b[201~`)
  })
  it("typed: one write that is the local prompt of its day (imageTransfer.ts composeLocalPathPrompt, deleted in 2.1.3-beta.22), with no Enter in it", () => {
    const w = P.writesFor(form('typed'), path, sentence)
    expect(w).toHaveLength(1)
    expect(w[0].data).toBe(typedLine(path, sentence))
    expect(w[0].data).not.toMatch(/[\r\n\u001b]/)
  })
  it('the verdict forms are paste and typed; the plain and quoted paths are recorded once each', () => {
    expect(P.FORMS.filter((f) => f.verdict).map((f) => f.id)).toEqual(['paste', 'typed'])
    expect(P.FORMS.filter((f) => !f.verdict).map((f) => [f.id, f.runs])).toEqual([['paste-plain', 1], ['paste-quoted', 1]])
  })
})

describe('P11: each run and each form (the decision lines)', () => {
  it('a run attaches when the turn carries the picture, by its bytes or, encoded again, by its size', () => {
    expect(P.outcomeOf(attached)).toBe('attached')
    expect(P.outcomeOf({ turn: { images: [{ kind: 'png', width: 96, height: 64, sha256: 'ff' }] } })).toBe('attached')
    expect(P.samePicture({ kind: 'png', width: 96, height: 64, sha256: 'ff' })).toBe('its size (png)')
  })
  it('a turn with no image is not; with only another picture is other image; no turn is no turn', () => {
    expect(P.outcomeOf(notAttached)).toBe('not')
    expect(P.outcomeOf({ turn: { images: [{ kind: 'jpeg', width: 1920, height: 1080, sha256: 'aa' }] } })).toBe('other image')
    expect(P.outcomeOf({ turn: { images: [{ way: 'url' }] } })).toBe('other image')
    expect(P.outcomeOf(noTurn)).toBe('no turn')
  })
  it('ATTACHES only in 3 of 3: one run without the picture makes it NO VERDICT', () => {
    expect(P.formVerdict(form('paste'), three(attached), 3).verdict).toBe('ATTACHES')
    expect(P.formVerdict(form('paste'), [attached, attached, notAttached], 3).verdict).toBe('NO VERDICT')
    expect(P.formVerdict(form('paste'), [attached, attached, noTurn], 3).verdict).toBe('NO VERDICT')
  })
  it('NOT only in 3 of 3: one run that attached makes it NO VERDICT', () => {
    expect(P.formVerdict(form('typed'), three(notAttached), 3).verdict).toBe('NOT')
    expect(P.formVerdict(form('typed'), [notAttached, attached, notAttached], 3).verdict).toBe('NO VERDICT')
    expect(P.formVerdict(form('typed'), three({ turn: { images: [{ way: 'url' }] } }), 3).verdict).toBe('NO VERDICT')
  })
  it('CANNOT MEASURE only when no run reached a turn; it names why', () => {
    const v = P.formVerdict(form('paste'), three(noTurn), 3)
    expect(v.verdict).toBe('CANNOT MEASURE')
    expect(v.summary).toContain('why no turn: no turn reached the stand-in within 20 s of either Enter')
    expect(P.formVerdict(form('paste'), [noTurn, noTurn, notAttached], 3).verdict).toBe('NO VERDICT')
  })
  it('any count but 3 is a CHECK RUN; a recorded form gives no verdict', () => {
    expect(P.formVerdict(form('paste'), [attached], 1).verdict).toBe('CHECK RUN (attaches in 1 runs)')
    expect(P.formVerdict(form('paste'), [attached, attached], 3).verdict).toMatch(/^CHECK RUN/)
    expect(P.formVerdict(form('paste-plain'), [attached], 3).verdict).toBe('RECORDED')
  })
  it('the summary counts bracketed paste, the placeholder, the file name in the text and a second Enter', () => {
    const look = (placeholder: boolean): Look => ({ rows: [], placeholder, fileNameShown: !placeholder })
    const r = (bp: boolean, ph: boolean, inText: boolean, enters = 1): Reading => ({ turn: { images: [{ ...P.PICTURE_INFO }], pathInText: inText }, bracketedPaste: bp, looks: { afterPaste: look(ph), beforeEnter: look(ph) }, enters })
    const s = P.formVerdict(form('paste'), [r(true, true, false), r(true, true, false), r(false, false, true, 2)], 3).summary
    expect(s).toContain('bracketed paste asked for by the CLI in 2 of 3')
    expect(s).toContain('a placeholder after the paste in 2 of 3')
    expect(s).toContain("the file name in the turn's text in 1 of 3")
    expect(s).toContain('matched by the same bytes')
    expect(s).toContain('a second Enter in 1')
  })
})

describe('P11: the screens a CLI shows before its prompt', () => {
  const offer = (marked: 1 | 2) => `  Meet GPT-6 Sol\n${marked === 1 ? '›' : ' '} 1. Try new model\n${marked === 2 ? '›' : ' '} 2. Use existing model\n  enter/esc confirm · ctrl+c quit`
  it("Codex's new model offer is answered by keeping the model the run started with", () => {
    const rule = P.RULES['codex'].find((r) => r.label === 'new model offer')!
    expect(rule.re.test(offer(1))).toBe(true)
    expect((rule.keys as (t: string) => string[])(offer(1))).toEqual(['\u001b[B'])
    expect((rule.keys as (t: string) => string[])(offer(2))).toEqual(['\r'])
  })
  it("Codex is ready at its composer with the model's name in the footer, written in capitals as 0.157.1 writes it", () => {
    // The test machine's screen in the P11 run of 2026-11-23 (the folder shortened).
    const screen = ['› Ask Codex to do anything', '  GPT-5.5 default · ~\\AppData\\Local\\Temp\\p11-x\\codex-paste-1\\work', '  ? for shortcuts'].join('\n')
    const ready = P.READY['codex']
    expect(ready.test(screen)).toBe(true)
    // The composer alone (the session not yet ready) is not enough.
    expect(ready.test('› Ask Codex to do anything\n  ? for shortcuts')).toBe(false)
  })
})

describe('P11: what the verdicts mean for X1.2', () => {
  it('builds only when Claude Code attaches the paste and not the typed form', () => {
    expect(P.forX12({ paste: { verdict: 'ATTACHES' }, typed: { verdict: 'NOT' } })).toMatch(/^BUILD - /)
  })
  it('no build when the typed form already attaches, or the paste does not, or either has no verdict', () => {
    expect(P.forX12({ paste: { verdict: 'ATTACHES' }, typed: { verdict: 'ATTACHES' } })).toMatch(/^NO BUILD - Claude Code already attaches/)
    expect(P.forX12({ paste: { verdict: 'NOT' }, typed: { verdict: 'NOT' } })).toMatch(/^NO BUILD - Claude Code paste NOT, typed NOT/)
    expect(P.forX12({ paste: { verdict: 'ATTACHES' }, typed: { verdict: 'NO VERDICT' } })).toMatch(/^NO BUILD/)
    expect(P.forX12({ paste: { verdict: 'CHECK RUN (attaches in 1 runs)' }, typed: { verdict: 'NOT' } })).toMatch(/^NO BUILD/)
    expect(P.forX12(undefined)).toMatch(/^NO BUILD - Claude Code paste not run, typed not run/)
  })
})

describe('P11: the record', () => {
  it('writes the temporary folder as a placeholder, in a path and in JSON-escaped text', () => {
    const clean = P.sanitizer([['C:\\Users\\U\\AppData\\Local\\Temp\\p11-ab12', '<temp>']])
    const out = clean({ picturePath: 'C:\\Users\\U\\AppData\\Local\\Temp\\p11-ab12\\claude-paste-1\\x.jpg', text: 'see C:\\\\Users\\\\U\\\\AppData\\\\Local\\\\Temp\\\\p11-ab12\\\\y' }) as Record<string, string>
    expect(out.picturePath).toBe('<temp>\\claude-paste-1\\x.jpg')
    expect(out.text).not.toContain('p11-ab12')
  })
})

// 2.1.3-beta.21 (plan 6.3's CI line, tests/live/remote-review.live.ts): the
// stand-in's one scripted turn, a review asked by real Claude Code. Its two
// requests are also sent to the stand-in served on this process's loopback.
type ReviewStep = { step: string; run: string; offered?: boolean; tools?: string[]; toolResult?: { toolUseId: string; isError: boolean; text: string } } | null
type Sse = Record<string, any>
const R = req('./p11-model-stand-in.cjs') as {
  reviewStep: (body: unknown, run: string | null, called: Set<string>) => ReviewStep
  REVIEW_TOOL: string
  REVIEW_INPUT: Record<string, unknown>
  REVIEW_DONE_TEXT: string
  createModelStandIn: (o: { onEvent: (e: Record<string, unknown>) => void }) => { listen(): Promise<number>; close(): Promise<void> }
}

describe('P11: the scripted review turn (a tool_use for the review tool, then fixed text)', () => {
  const ask = 'p11 probe review-tool-1: ask for a review of the working change.'
  const tools = (...names: string[]) => names.map((name) => ({ name, input_schema: { type: 'object' } }))
  const first = (offered = true) => ({ stream: true, tools: tools('Read', ...(offered ? ['mcp__conductor__codex_review'] : [])), messages: [{ role: 'user', content: [{ type: 'text', text: '<system-reminder>x</system-reminder>' }, { type: 'text', text: ask }] }] })
  const second = (id: string, content: unknown, isError?: boolean) => ({
    stream: true, tools: tools('Read', 'mcp__conductor__codex_review'),
    messages: [
      { role: 'user', content: [{ type: 'text', text: ask }] },
      { role: 'assistant', content: [{ type: 'tool_use', id, name: 'mcp__conductor__codex_review', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, ...(isError === undefined ? {} : { is_error: isError }) }] },
    ],
  })
  const runOf = (body: unknown) => S.classify('/v1/messages', body)!.run

  it('names the review tool as Claude Code names a conductor tool, and asks for mode working', () => {
    expect(R.REVIEW_TOOL).toBe('mcp__conductor__codex_review')
    expect(R.REVIEW_INPUT).toMatchObject({ mode: 'working' })
    expect(R.REVIEW_DONE_TEXT).toBe('p11 review received')
  })

  it('a turn whose last user message names a review run is the call, offered only when the request lists the tool', () => {
    expect(S.classify('/v1/messages', first())).toMatchObject({ kind: 'turn', run: 'review-tool-1' })
    expect(R.reviewStep(first(), runOf(first()), new Set())).toEqual({ step: 'call', run: 'review-tool-1', offered: true })
    expect(R.reviewStep(first(false), runOf(first(false)), new Set())).toEqual({ step: 'call', run: 'review-tool-1', offered: false, tools: ['Read'] })
    // Called once per run: a second ask of the same run is not a call again.
    expect(R.reviewStep(first(), 'review-tool-1', new Set(['review-tool-1']))).toEqual({ step: 'again', run: 'review-tool-1' })
  })

  it('the request that carries that tool_use\'s result is the answer, its text read from blocks or a string, its error flag kept', () => {
    const blocks = second('toolu_p11_3', [{ type: 'text', text: 'line one' }, { type: 'text', text: '---\nfooter' }])
    expect(runOf(blocks)).toBe('review-tool-1')
    expect(R.reviewStep(blocks, runOf(blocks), new Set(['review-tool-1']))).toEqual({ step: 'answer', run: 'review-tool-1', toolResult: { toolUseId: 'toolu_p11_3', isError: false, text: 'line one\n---\nfooter' } })
    expect(R.reviewStep(second('toolu_p11_4', 'all text', true), 'review-tool-1', new Set())!.toolResult).toEqual({ toolUseId: 'toolu_p11_4', isError: true, text: 'all text' })
  })

  // Claude Code 2.1.332 sends its own attachments as user messages of their
  // own after the prompt and after a tool result (remote-helper-e2e run
  // 46155764250: the prompt's request read as `other`): the latest user turn
  // is every user message after the last assistant message.
  it('reads the whole latest user turn: the prompt followed by user messages of the CLI\'s own is the call; a result followed by them is the answer', () => {
    const reminder = { role: 'user', content: [{ type: 'text', text: '<system-reminder>the CLI\'s own</system-reminder>' }] }
    const call = { ...first(), messages: [...first().messages, reminder, { role: 'user', content: 'more of its own' }] }
    expect(R.reviewStep(call, runOf(call), new Set())).toEqual({ step: 'call', run: 'review-tool-1', offered: true })
    const later = second('toolu_p11_5', 'the text')
    const answer = { ...later, messages: [...later.messages, reminder] }
    expect(R.reviewStep(answer, runOf(answer), new Set(['review-tool-1']))).toEqual({ step: 'answer', run: 'review-tool-1', toolResult: { toolUseId: 'toolu_p11_5', isError: false, text: 'the text' } })
    // The prompt before the assistant's tool_use is not the latest turn.
    const stale = { ...later, messages: [...later.messages.slice(0, 2), reminder] }
    expect(R.reviewStep(stale, runOf(stale), new Set())).toEqual({ step: 'other', run: 'review-tool-1' })
  })

  it('anything else is not the review: another run, no run, another tool_use id in a later message with no run named', () => {
    const other = { ...first(), messages: [{ role: 'user', content: 'p11 probe claude-paste-1: please view the image.' }] }
    expect(R.reviewStep(other, runOf(other), new Set())).toBeNull()
    expect(R.reviewStep(first(), null, new Set())).toBeNull()
    expect(R.reviewStep(second('toolu_other_1', 'x'), 'review-tool-1', new Set())).toEqual({ step: 'other', run: 'review-tool-1' })
  })

  it('served: the call is answered with a streamed tool_use of the review tool and its input, the result with the fixed text, and both recorded', async () => {
    const events: Array<Record<string, unknown>> = []
    const standIn = R.createModelStandIn({ onEvent: (e) => { events.push(e) } })
    const port = await standIn.listen()
    const post = async (body: unknown): Promise<Sse[]> => {
      const r = await fetch(`http://127.0.0.1:${port}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      expect(r.status).toBe(200)
      return (await r.text()).split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)) as Sse)
    }
    const textOf = (events: Sse[]) => events.filter((e) => e.type === 'content_block_delta').map((e) => e.delta.text).join('')
    try {
      const call = await post(first())
      expect(call.map((e) => e.type)).toEqual(['message_start', 'content_block_start', 'content_block_delta', 'content_block_stop', 'message_delta', 'message_stop'])
      const start = call.find((e) => e.type === 'content_block_start')!
      expect(start.content_block).toMatchObject({ type: 'tool_use', name: 'mcp__conductor__codex_review', input: {} })
      const id = String(start.content_block.id)
      expect(id).toMatch(/^toolu_p11_\d+$/)
      const delta = call.find((e) => e.type === 'content_block_delta')!.delta
      expect(delta.type).toBe('input_json_delta')
      expect(JSON.parse(delta.partial_json)).toEqual(R.REVIEW_INPUT)
      expect(call.find((e) => e.type === 'message_delta')!.delta.stop_reason).toBe('tool_use')
      const answer = await post(second(id, [{ type: 'text', text: 'the review\n\n---\nthe footer' }]))
      expect(textOf(answer)).toBe('p11 review received')
      expect(answer.find((e) => e.type === 'message_delta')!.delta.stop_reason).toBe('end_turn')
      // The same run asked again: plain text, no second call.
      expect(textOf(await post(first()))).toBe('p11 ok')
      // A step it does not script carries the request's shape: each message's role and part types, never its text.
      expect(events.filter((e) => e.ev === 'request').map((e) => e.script)).toEqual([
        { step: 'call', run: 'review-tool-1', offered: true, toolUse: { id, name: 'mcp__conductor__codex_review', input: R.REVIEW_INPUT } },
        { step: 'answer', run: 'review-tool-1', toolResult: { toolUseId: id, isError: false, text: 'the review\n\n---\nthe footer' } },
        { step: 'again', run: 'review-tool-1', shape: ['user:text+text'] },
      ])
    } finally {
      await standIn.close()
    }
  })

  it('served: a review run whose request does not list the tool gets text that says so, and no tool_use', async () => {
    const events: Array<Record<string, unknown>> = []
    const standIn = R.createModelStandIn({ onEvent: (e) => { events.push(e) } })
    const port = await standIn.listen()
    try {
      const r = await fetch(`http://127.0.0.1:${port}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(first(false)) })
      const text = await r.text()
      expect(text).not.toContain('tool_use')
      expect(text).toContain('p11 review: the review tool was not offered')
      expect(events.find((e) => e.ev === 'request')!.script).toEqual({ step: 'call', run: 'review-tool-1', offered: false, tools: ['Read'] })
    } finally {
      await standIn.close()
    }
  })

  it('a request with no review run carries no script and is answered as before', async () => {
    const events: Array<Record<string, unknown>> = []
    const standIn = R.createModelStandIn({ onEvent: (e) => { events.push(e) } })
    const port = await standIn.listen()
    try {
      const r = await fetch(`http://127.0.0.1:${port}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stream: true, tools: tools('Read'), messages: [{ role: 'user', content: 'p11 probe claude-paste-1: please view the image.' }] }) })
      expect(await r.text()).toContain('p11 ok')
      expect('script' in events.find((e) => e.ev === 'request')!).toBe(false)
    } finally {
      await standIn.close()
    }
  })
})
