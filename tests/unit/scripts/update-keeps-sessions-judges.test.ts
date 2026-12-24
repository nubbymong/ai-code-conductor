/**
 * The judges of the update test (#871), on the shapes a run can give them. The
 * spec that reads those shapes from a real update runs on a GitHub runner only.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import * as J from '../../e2e/helpers/update-judges'

const ROOT = resolve(__dirname, '../../..')
const read = (file: string): string => readFileSync(resolve(ROOT, file), 'utf8').replace(/\r\n/g, '\n')

describe('the Restoring cover and the pages a new version opens with', () => {
  it('is watched by one helper in both update specs, with the sizes a window tells a session', () => {
    for (const spec of ['back-after-update.spec.ts', 'update-keeps-sessions.spec.ts']) {
      const src = read(`tests/e2e/${spec}`)
      expect(src, spec).toContain("from './helpers/restoring-cover'")
      expect(src, spec).toContain('watchCover')
      expect(src, spec).toContain('countSizesInMain')
      expect(src, spec).not.toMatch(/function watchCover\b|const countSizes\b|\.on\('pty:resize'/)
    }
  })

  it('faults a cover that never went and a page still standing, and nothing else', () => {
    const seenAndGone = { seen: true, gone: true, kept: [] }
    expect(J.coverFaults({ cover: seenAndGone, coverStillUp: false, pageStillUp: false })).toEqual([])
    expect(J.coverFaults({ cover: { seen: false, gone: false, kept: [] }, coverStillUp: false, pageStillUp: false }), 'not seen is a reading, not a fault').toEqual([])
    expect(J.coverFaults({ cover: null, coverStillUp: false, pageStillUp: false })).toEqual([])
    expect(J.coverFaults({ cover: { seen: true, gone: false, kept: [] }, coverStillUp: false, pageStillUp: false })).toEqual(['update: the Restoring cover never went'])
    expect(J.coverFaults({ cover: null, coverStillUp: true, pageStillUp: false })).toEqual(['update: the Restoring cover never went'])
    expect(J.coverFaults({ cover: seenAndGone, coverStillUp: false, pageStillUp: true })).toEqual(['update: a page the new version opened with still stands 60 s after the window is back'])
  })
})

describe('one process list after the update', () => {
  const at = (n: number) => `2026-12-24T00:00:0${n}.000Z`
  const proc = (pid: number, name: string, cmd = name, started = at(1), ppid = 1) => ({ pid, ppid, name, started, cmd })
  const ID = '01a2a62e-6f4e-7833-8a8f-6f1bbaec5a14'
  const tab = (o: Partial<J.TabProcs>): J.TabProcs => ({
    label: 'Codex rest', ended: false, records: 1,
    old: { cli: { pid: 10, started: at(1) }, holder: { pid: 9, started: at(1) }, tree: [{ pid: 10, started: at(1), name: 'codex.exe' }] },
    holderNow: { pid: 9, tree: [10] }, program: /^codex\.exe$/i, word: 'codex', conversation: ID, ...o,
  })
  const ended = (o: Partial<J.TabProcs> = {}) => tab({ ended: true, holderNow: { pid: 20, tree: [21] }, ...o })
  const faults = (all: J.ProcRead[], t: J.TabProcs) => J.processFaults(all, [t]).faults

  it('passes a kept tab whose programs are all under its holder, and an ended one whose old program and holder are gone', () => {
    expect(faults([proc(9, 'aicc-helper.exe'), proc(10, 'codex.exe', `codex.exe resume ${ID}`)], tab({}))).toEqual([])
    expect(faults([proc(20, 'aicc-helper.exe'), proc(21, 'codex.exe', `codex.exe resume ${ID}`, at(5))], ended())).toEqual([])
    expect(faults([proc(10, 'notepad.exe', 'notepad.exe', at(7)), proc(9, 'svchost.exe', 'svchost.exe', at(7))], ended()), 'the same ids, started another time, are other processes').toEqual([])
  })

  it('finds the old program and the old holder of an ended tab wherever they hang', () => {
    expect(faults([proc(10, 'codex.exe')], ended())).toEqual(['update: Codex rest was started through cmd.exe and its old program still runs (pid 10)'])
    expect(faults([proc(9, 'aicc-helper.exe')], ended())).toEqual(['update: Codex rest was started through cmd.exe and its old holder still runs (pid 9)'])
    expect(J.processFaults([proc(10, 'codex.exe')], [ended()]).read).toEqual([{ tab: 'Codex rest', oldLeft: ['codex.exe 10'], others: [] }])
  })

  it('counts one holder record for every tab, ended ones too', () => {
    expect(faults([], tab({ records: 2 }))).toEqual(['update: Codex rest has 2 holder records'])
    expect(faults([], ended({ records: 0 }))).toEqual(['update: Codex rest has 0 holder records'])
  })

  it('finds a second program on a kept tab\'s conversation outside its holder', () => {
    const second = proc(30, 'codex.exe', `C:\\x\\codex.exe resume ${ID}`, at(6))
    const launcher = proc(31, 'cmd.exe', `cmd.exe /d /s /c ""D:\\x\\codex.cmd" resume ${ID}"`, at(6))
    expect(faults([second], tab({}))).toEqual(['update: a second program runs the conversation of Codex rest outside its holder (codex.exe pid 30)'])
    expect(faults([launcher], tab({}))).toEqual(['update: a second program runs the conversation of Codex rest outside its holder (cmd.exe pid 31)'])
    expect(faults([proc(32, 'notepad.exe', `notepad.exe rollout-${ID}.jsonl`)], tab({}))).toEqual([])
    expect(faults([proc(33, 'node.exe', `node.exe tail.js ${ID}`)], tab({})), 'a launcher that does not name the program is not it').toEqual([])
  })

  it('is not proven, not passed, while a kept tab\'s conversation is unknown', () => {
    expect(faults([], tab({ conversation: null }))).toEqual(['update: the conversation of Codex rest was not found, so a second program on it was not looked for (not proven)'])
    expect(faults([], ended({ conversation: null }))).toEqual([])
  })
})
