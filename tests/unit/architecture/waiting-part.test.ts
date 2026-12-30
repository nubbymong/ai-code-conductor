// The net under the one waiting part (#823, WAIT42 PR 3, 2.1.3-beta.42).
//
// A user who waits sees ONE thing: a moving line and the word the place has (ui/Waiting.tsx:
// WaitCover, WaitColumn, WaitEdge). This test reads every .tsx file of src/renderer (one
// @babel/parser pass, waiting-scan.ts) and fails for each WAIT that still draws itself:
//
//   word         a text that starts with a waiting word ("Loading windows...", "Checking for X",
//                "Please wait") or ends a first word in -ing with an ellipsis, drawn anywhere but
//                in the part's own props or children. A text kept in a const, or returned by a
//                function of the file, is judged at each use of the name that draws it.
//   cover        a DialogOverlay, or a fixed or absolute inset-0 element, with text in it and no
//                button, handler or form of the part. What else the component draws does not count.
//   placeholder  an aria-hidden skeleton, shimmer or pulse with no text, and any Tailwind animate-.
//
// Waits are counted one by one: GlobalLogsView, App and LogsSettings hold several each,
// and a right wait beside a still one must not excuse it (cases below). The exceptions are
// waiting-exceptions.ts: (file, exact text, count, why), and an entry that matches nothing fails.
//
// What a parser cannot see (a branch that never runs, a word from another file or from the main
// process) is for waiting-places.test.tsx, which names and renders each place.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseSource, sourceFiles, RENDERER, ROOT } from './renderer-scan'
import { isWaitingText, judgeWaits, scanWaits, type Finding } from './waiting-scan'
import { THE_EIGHT_THAT_STAY, WAIT_EXCEPTIONS } from './waiting-exceptions'

const PART_FILE = 'src/renderer/components/ui/Waiting.tsx'
/** The element a button's own busy word is drawn in: a button, or a component named for one (DialogButton, RowButton). */
const BUTTON_ELEMENT = /^(?:button|[A-Za-z]*Button)$/

const parsed = new Map<string, ReturnType<typeof parseSource>>()
/** The one step into a mounted component: its file, read from the path it is imported by. */
function read(from: string, importPath: string) {
  if (!importPath.startsWith('.')) return null
  const base = resolve(ROOT, dirname(from), importPath)
  for (const candidate of [`${base}.tsx`, `${base}.ts`, join(base, 'index.tsx')]) {
    if (!existsSync(candidate)) continue
    if (!parsed.has(candidate)) parsed.set(candidate, parseSource(readFileSync(candidate, 'utf8'), candidate))
    return parsed.get(candidate)!
  }
  return null
}

let scanned: Finding[] | null = null
/** Every wait of the renderer that does not use the part, by file (read once). */
function scanRenderer(): Finding[] {
  if (scanned) return scanned
  const all: Finding[] = []
  for (const full of sourceFiles(RENDERER)) {
    if (!full.endsWith('.tsx')) continue
    const file = relative(ROOT, full).split(sep).join('/')
    if (file === PART_FILE) continue
    all.push(...scanWaits(readFileSync(full, 'utf8'), file, { read }))
  }
  scanned = all
  return all
}

const scan = (source: string, file = 'src/renderer/components/Case.tsx', options = { read }) => scanWaits(source, file, options)
const words = (fs: Finding[]) => fs.filter((f) => f.kind === 'word').map((f) => f.text)

describe('the one waiting part: every wait of src/renderer uses it', () => {
  it('no wait still draws its own word, cover or placeholder, but those the list names', () => {
    const problems = judgeWaits(scanRenderer(), WAIT_EXCEPTIONS)
    expect(problems).toEqual([])
  })

  it('the list of exceptions is well formed: a kind, a reason, a count, a file that exists, no entry twice', () => {
    const kinds = new Set(['BUTTON', 'HOVER', 'NOWAIT', 'STAYS', 'SIGNAL'])
    const seen = new Set<string>()
    const bad: string[] = []
    for (const e of WAIT_EXCEPTIONS) {
      const id = `${e.file} ${JSON.stringify(e.text)}`
      if (!kinds.has(e.kind)) bad.push(`${id}: kind ${e.kind}`)
      if (e.why.trim().length < 12) bad.push(`${id}: no reason`)
      if (!Number.isInteger(e.count) || e.count < 1) bad.push(`${id}: count ${e.count}`)
      if (!existsSync(join(ROOT, e.file))) bad.push(`${id}: no such file`)
      if (seen.has(id)) bad.push(`${id}: twice (give one entry a count)`)
      seen.add(id)
    }
    expect(bad).toEqual([])
  })

  it('a BUTTON exception is a text drawn in a button: it is the press\'s own busy word, never a screen\'s', () => {
    // A screen that waits says so with the part. A button that changes to its busy word is a press answered.
    // Each finding the entry excuses is read where it is drawn: the nearest element must be a button.
    const notButtons: string[] = []
    for (const e of WAIT_EXCEPTIONS.filter((x) => x.kind === 'BUTTON')) {
      const drawn = scanRenderer().filter((f) => f.kind === 'word' && f.file === e.file && f.text === e.text)
      if (drawn.length === 0) notButtons.push(`${e.file} ${JSON.stringify(e.text)}: nothing of the file draws it`)
      for (const f of drawn) if (!BUTTON_ELEMENT.test(f.owner ?? '')) notButtons.push(`${e.file}:${f.line} ${JSON.stringify(e.text)}: drawn in <${f.owner ?? '?'}>, not a button`)
    }
    expect(notButtons).toEqual([])
  })

  it('the reader names the element a text is drawn in, so the BUTTON entries can be held to buttons', () => {
    const button = scan('export const A = ({ b }: { b: boolean }) => <button>{b ? \'Saving...\' : \'Save\'}</button>')
    expect(button.map((f) => f.owner)).toEqual(['button'])
    const dialog = scan('export const A = () => <DialogButton>Deleting…</DialogButton>')
    expect(dialog.map((f) => f.owner)).toEqual(['DialogButton'])
    const span = scan('export const A = () => <div><span className="x">Saving…</span></div>')
    expect(span.map((f) => f.owner)).toEqual(['span'])
    expect(BUTTON_ELEMENT.test('button')).toBe(true)
    expect(BUTTON_ELEMENT.test('RowButton')).toBe(true)
    expect(BUTTON_ELEMENT.test('span')).toBe(false)
    expect(BUTTON_ELEMENT.test('ItemMenu')).toBe(false)
  })

  it('the eight that stay still draw their one thing, by their mark', () => {
    const lost: string[] = []
    for (const e of THE_EIGHT_THAT_STAY) {
      const src = readFileSync(join(ROOT, e.file), 'utf8')
      if (!src.includes(e.mark)) lost.push(`${e.file}: ${e.mark}`)
    }
    expect(lost).toEqual([])
    expect(THE_EIGHT_THAT_STAY).toHaveLength(8)
  })

  it('the part is mounted in exactly the places that were converted: 58 mounts in 38 files (one taken out, or one added, is seen)', () => {
    const mounts = new Map<string, number>()
    for (const full of sourceFiles(RENDERER)) {
      if (!full.endsWith('.tsx')) continue
      const file = relative(ROOT, full).split(sep).join('/')
      if (file === PART_FILE) continue
      const n = (readFileSync(full, 'utf8').match(/<Wait(?:Cover|Column|Edge)\b/g) ?? []).length
      if (n > 0) mounts.set(file, n)
    }
    // 2.1.3-beta.42 (#825): the Restoring cover is a place (one WaitCover, the cover's own word). 2.1.3-beta.43: the old resume card's refresh went with it.
    // 2.1.3-beta.44: the setup token row waits on the browser (one WaitEdge).
    // 2.1.3-beta.45: Ask Conductor's answer in place, while it is being answered (one WaitEdge).
    // 2.1.3-beta.45: the old setup window and pages went, with their seven waits (the one short setup draws none of them).
    // 2.1.3-beta.45: the old pages of an update went with their two; the delete of old logs on the new page has one, and so has that page's main button
    // while a press waits for a read.
    // 2.1.3-beta.45: the picture of the Restoring cover on the page after an update is the cover's own part, held at its end (one WaitCover).
    // And the line at the foot of an assistant's card while it signs in there, which has no figure.
    // 2.2.0: the card of an account being added on the Accounts page has one (one WaitEdge).
    expect(mounts.size).toBe(38)
    const total = [...mounts.values()].reduce((a, b) => a + b, 0)
    expect(total).toBe(58)
  })
})

describe('the reader: a wait is judged by itself, on small sources', () => {
  it('a right wait beside a still one does not excuse it', () => {
    const fs = scan(`export function A({ a }: { a: boolean }) {
      return <div>{a ? <WaitColumn word="Loading" /> : <p>Loading...</p>}</div>
    }`)
    expect(words(fs)).toEqual(['Loading...'])
  })

  it('two still ones beside one right one are two findings', () => {
    const fs = scan(`export function A() {
      return <div><WaitEdge word="Loading" /><p>Loading older</p><p>Loading newer</p></div>
    }`)
    expect(words(fs)).toEqual(['Loading older', 'Loading newer'])
  })

  it('the same text in one file twice is two findings, and a list that excuses one still fails on the second', () => {
    const fs = scan(`export const A = () => <><p>Loading...</p><p>Loading...</p></>`)
    expect(words(fs)).toEqual(['Loading...', 'Loading...'])
    const f = (file: string) => fs.map((x) => ({ ...x, file }))
    expect(judgeWaits(f('a.tsx'), [{ file: 'a.tsx', text: 'Loading...', count: 2 }])).toEqual([])
    expect(judgeWaits(f('a.tsx'), [{ file: 'a.tsx', text: 'Loading...', count: 1 }])).toHaveLength(1)
    expect(judgeWaits(f('a.tsx'), [])).toHaveLength(2)
  })

  it('an exception that matches nothing fails, and one that names more than the file has fails', () => {
    expect(judgeWaits([], [{ file: 'a.tsx', text: 'Loading...', count: 1 }])).toHaveLength(1)
    const one = scan(`export const A = () => <p>Loading...</p>`).map((x) => ({ ...x, file: 'a.tsx' }))
    expect(judgeWaits(one, [{ file: 'a.tsx', text: 'Loading...', count: 3 }])).toHaveLength(1)
    expect(judgeWaits(one, [{ file: 'b.tsx', text: 'Loading...', count: 1 }])).toHaveLength(2)
  })

  it('a template with a hole is a wait by its first piece, and passes only inside the part', () => {
    const still = scan('export const A = ({ name }: { name: string }) => <p>{`Starting ${name}...`}</p>')
    expect(words(still)).toEqual(['Starting ${…}...'])
    const right = scan('export const A = ({ name }: { name: string }) => <WaitColumn word={`Starting ${name}`} />')
    expect(right).toEqual([])
    const notWait = scan('export const A = ({ verb }: { verb: string }) => <p>{`${verb} the thing`}</p>')
    expect(notWait).toEqual([])
  })

  it('a const used twice is judged at each use: two draws are two findings', () => {
    const fs = scan(`const WORD = 'Loading'
    export const A = () => <><p>{WORD}</p><p>{WORD}</p></>`)
    expect(words(fs)).toEqual(['Loading', 'Loading'])
  })

  it('a const used once in the part and once as text is one finding', () => {
    const fs = scan(`const WORD = 'Loading'
    export const A = () => <><WaitColumn word={WORD} /><p>{WORD}</p></>`)
    expect(words(fs)).toEqual(['Loading'])
  })

  it('a const that is only compared, guarded or tested is not drawn: no finding', () => {
    const fs = scan(`const WORD = 'Loading'
    export function A({ s }: { s: string }) {
      if (s === WORD) return null
      return <p>{s !== WORD && 'ok'}</p>
    }`)
    expect(fs).toEqual([])
  })

  it('a const that goes into another const is followed to where that one is drawn', () => {
    const fs = scan(`const WORD = 'Checking for it'
    export function A({ on }: { on: boolean }) {
      const shown = on ? WORD : null
      return <p>{shown}</p>
    }`)
    expect(words(fs)).toEqual(['Checking for it'])
  })

  it('a function of the file that returns a waiting word is judged at the places that draw its call', () => {
    const fs = scan(`function sayWait() { return 'Please wait' }
    export const A = () => <p>{sayWait()}</p>`)
    expect(words(fs)).toEqual(['Please wait'])
  })

  it('a word given as a title, an aria name or a placeholder is drawn: it is found', () => {
    const fs = scan(`export const A = () => <button title="Loading windows" aria-label="Checking">go</button>`)
    expect(words(fs)).toEqual(['Loading windows', 'Checking'])
  })

  it('a word that is a class, a key, an id or a test id is no text: it is not found', () => {
    const fs = scan(`export const A = () => <div className="Loading" id="Loading" data-testid="Loading" key="Loading" />`)
    expect(fs).toEqual([])
  })

  it('what is matched, compared, logged or keyed is not drawn', () => {
    const fs = scan(`const MAP = { Loading: 1, 'Checking': 2 }
    export function A({ s }: { s: string }) {
      console.log('Loading...')
      if (s.startsWith('Checking') || s === 'Installing' || ['Loading'].includes(s)) return null
      switch (s) { case 'Updating': return null }
      return null
    }`)
    expect(fs).toEqual([])
  })

  it('the first word is a whole word: Loaded, Loader and Loadings are no wait, Please wait is', () => {
    expect(isWaitingText('Loaded')).toBe(false)
    expect(isWaitingText('Loader')).toBe(false)
    expect(isWaitingText('Loadings')).toBe(false)
    expect(isWaitingText('Loading')).toBe(true)
    expect(isWaitingText('Loading, one moment')).toBe(true)
    expect(isWaitingText('Please wait')).toBe(true)
    expect(isWaitingText('Waiting on you')).toBe(true)
    // A job under way that the page names in its own words: Discarding is a wait word, with or without an ellipsis.
    expect(isWaitingText('Discarding now')).toBe(true)
  })

  it('a first word that ends in -ing with an ellipsis at the end is a wait; the same words with no ellipsis are not', () => {
    expect(isWaitingText('Injecting statusline (host)...')).toBe(true)
    expect(isWaitingText('Injecting statusline (host)')).toBe(false)
    expect(isWaitingText('Something went wrong...')).toBe(false)
    expect(isWaitingText('Saving\u2026')).toBe(true)
    expect(isWaitingText('Sing a song...')).toBe(false)
  })

  it('a cover with only text is found, with a form of the part is not', () => {
    const text = scan(`export const A = () => <DialogOverlay><p>Shutting down</p></DialogOverlay>`)
    expect(text.map((f) => f.kind)).toEqual(['cover'])
    const part = scan(`export const A = () => <DialogOverlay><WaitCover word="Closing" /></DialogOverlay>`)
    expect(part).toEqual([])
  })

  it('a cover among buttons is a dialog, not a cover: a button, a handler or a footer settles it', () => {
    const button = scan(`export const A = () => <DialogOverlay><p>Delete this note</p><button>Yes</button></DialogOverlay>`)
    expect(button).toEqual([])
    const handler = scan(`export const A = ({ f }: { f: () => void }) => <DialogOverlay><p>Delete this note</p><span onClick={f}>Yes</span></DialogOverlay>`)
    expect(handler).toEqual([])
    const footer = scan(`export const A = () => <DialogOverlay><p>Delete this note</p><DialogFooter>x</DialogFooter></DialogOverlay>`)
    expect(footer).toEqual([])
  })

  it('a wait that sits beside buttons in a cover is not excused by them: its own subtree is read', () => {
    // The overlay holds a button in ANOTHER branch of the file; this one holds only text.
    const fs = scan(`export function A({ closing }: { closing: boolean }) {
      return <>
        <DialogOverlay><button>Cancel</button></DialogOverlay>
        {closing && <DialogOverlay><p>Closing the window</p></DialogOverlay>}
      </>
    }`)
    expect(fs.filter((f) => f.kind === 'cover')).toHaveLength(1)
    expect(words(fs)).toEqual(['Closing the window'])
  })

  it('a fixed inset-0 element with only text is found; with no text it is a backdrop; with pointer-events-none it covers nothing', () => {
    expect(scan(`export const A = () => <div className="fixed inset-0 z-50"><p>Working on it</p></div>`).map((f) => f.kind)).toEqual(['cover'])
    expect(scan(`export const A = () => <div className="fixed inset-0 z-50" />`)).toEqual([])
    expect(scan(`export const A = () => <div className="absolute inset-0 pointer-events-none"><p>Working on it</p></div>`)).toEqual([])
    expect(scan(`export const A = () => <div className="relative inset-0"><p>Working on it</p></div>`)).toEqual([])
  })

  it('a component mounted inside a cover is read one step, in its own file', () => {
    const inner = (body: string) => () => parseSource(body, 'Inner.tsx')
    const withPart = scan(`import { Inner } from './Inner'
    export const A = () => <DialogOverlay><Inner /></DialogOverlay>`, 'src/renderer/components/Case.tsx',
    { read: inner(`export const Inner = () => <WaitColumn word="Loading" />`) })
    expect(withPart).toEqual([])
    const plain = scan(`import { Inner } from './Inner'
    export const A = () => <DialogOverlay><Inner /></DialogOverlay>`, 'src/renderer/components/Case.tsx',
    { read: inner(`export const Inner = () => <p>one moment</p>`) })
    expect(plain.map((f) => f.kind)).toEqual(['cover'])
  })

  it('a skeleton, shimmer or pulse that is aria-hidden with no text is a placeholder; a Tailwind animate- class is one anywhere', () => {
    expect(scan(`export const A = () => <div aria-hidden className="row-skeleton" />`).map((f) => f.kind)).toEqual(['placeholder'])
    expect(scan(`export const A = () => <span aria-hidden="true" className="shimmer-bar" />`).map((f) => f.kind)).toEqual(['placeholder'])
    expect(scan(`export const A = () => <div className="h-3 animate-pulse" />`).map((f) => f.text)).toEqual(['animate-pulse'])
    expect(scan('export const A = ({ on }: { on: boolean }) => <div className={`h-3 ${on ? "animate-spin" : ""}`} />').map((f) => f.text)).toEqual(['animate-spin'])
    expect(scan(`export const A = () => <div className="h-3 animate-none" />`)).toEqual([])
    expect(scan(`export const A = () => <div className="h-3 text-sm" aria-hidden />`)).toEqual([])
    expect(scan(`export const A = () => <div aria-hidden className="row-skeleton">some words</div>`)).toEqual([])
  })

  it('a component whose own name says skeleton is a placeholder where it is mounted', () => {
    expect(scan(`export const A = () => <RowSkeleton />`).map((f) => f.kind)).toEqual(['placeholder'])
  })

  it('a word given to the part in its step or its children is the part\'s own: not found', () => {
    expect(scan(`export const A = () => <WaitCover word="Closing" step="Please wait" />`)).toEqual([])
    expect(scan(`export const A = () => <WaitColumn word="Starting"><i>Loading</i></WaitColumn>`)).toEqual([])
  })
})
