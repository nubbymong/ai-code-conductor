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

describe('the question about saved sessions', () => {
  const said = (component: string, key: string): string => {
    const value = new RegExp(`^  ${key}: '([^']+)',$`, 'm').exec(read(`src/renderer/components/${component}.tsx`))?.[1]
    if (!value) throw new Error(`${component}.tsx no longer words ${key} as this test reads it`)
    return value
  }
  const WINDOW = () => said('ResumeWindow', 'title')
  // The card of every version up to 2.1.3-beta.42, which an update can start from.
  const CARD = 'Resume previous sessions?'

  it('is known by the window, and by the card of the versions before it', () => {
    expect(J.asksAboutSavedSessions([`${WINDOW()}2savedWeb ShopShellDon't openResume`])).toBe(true)
    expect(J.asksAboutSavedSessions([`${CARD}2Web ShopShell`])).toBe(true)
  })

  it('is not the Keep running dialog, nor a page that speaks of the window', () => {
    for (const title of [said('KeepRunningDialog', 'update'), said('KeepRunningDialog', 'close')]) {
      expect(J.asksAboutSavedSessions([`${title}2runningCancelKeep runningClose all`]), title).toBe(false)
    }
    expect(J.asksAboutSavedSessions([`What's NewBuild: todayWhen the app opens again, a ${WINDOW()} window lists your saved sessions`])).toBe(false)
    expect(J.asksAboutSavedSessions([])).toBe(false)
  })

  it('is read off the window by that one judge in the update spec', () => {
    const spec = read('tests/e2e/update-keeps-sessions.spec.ts')
    expect(spec).toContain('asksAboutSavedSessions(read.dialogs)')
    expect(spec).not.toMatch(/\/Resume [^\n/]*sessions\/i/i)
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

describe('what the window shows with no click, and what a first showing tells a session', () => {
  const card = (o: Partial<{ percent: string | null; pill: string | null; needGlow: boolean }> = {}) => ({ percent: '12%', pill: 'Idle', needGlow: false, ...o })
  const tab = (o: Partial<J.NoClickTab> = {}): J.NoClickTab => ({ label: 'Codex rest', before: card(), after: card(), inFront: true, rows: 30, lastShown: true, questionOpen: false, ...o })
  const judge = (t: J.NoClickTab, promised = true) => J.noClickFaults([t], promised)
  const hidden = (o: Partial<J.NoClickTab> = {}): J.NoClickTab => tab({ label: 'Claude rest', inFront: false, rows: 0, lastShown: false, ...o })

  it('passes a card with its status and percentage, the front terminal with its last answer, and a question that shows Needs you', () => {
    expect(judge(tab())).toEqual([])
    expect(judge(tab({ before: card({ percent: '' }), after: card({ percent: '' }) })), 'no percentage before, none owed').toEqual([])
    expect(judge(tab({ questionOpen: true, after: card({ needGlow: true }) }))).toEqual([])
  })

  it('judges every tab, each against its own card before the update', () => {
    expect(judge(tab({ after: null }))).toEqual(['update: the card of Codex rest shows no status 60 s after the window is back, with no click', 'update: the card of Codex rest showed 12% before the update and no percentage after it, with no click'])
    expect(judge(tab({ after: card({ percent: '' }) }))).toEqual(['update: the card of Codex rest showed 12% before the update and no percentage after it, with no click'])
    expect(judge(tab({ after: card({ percent: '', pill: null }), before: card({ percent: '' }) }))).toEqual(['update: the card of Codex rest shows no status 60 s after the window is back, with no click'])
    expect(judge(tab({ questionOpen: true }))).toEqual(['R7: the question left open shows no Needs you 60 s after the update, with no click'])
  })

  it('judges the screen of the tab in front by its own last answer, not by any text on it', () => {
    expect(judge(tab({ rows: 30, lastShown: false }))).toEqual(['update: the terminal of Codex rest, in front, does not show its last answer 60 s after the window is back, with no click'])
  })

  it('writes a hidden tab\'s rows down and judges them at its first show, its card still judged here', () => {
    expect(J.noClickFaults([tab(), hidden()], true), 'a terminal not on screen does not paint').toEqual([])
    expect(J.noClickFaults([tab(), hidden({ after: null })], true)).toEqual(['update: the card of Claude rest shows no status 60 s after the window is back, with no click', 'update: the card of Claude rest showed 12% before the update and no percentage after it, with no click'])
    expect(J.noClickFaults([hidden()], true), 'no terminal judged is not a pass').toEqual(['update: no session\'s terminal is in front 60 s after the window is back, so no screen was judged (not proven)'])
  })

  it('knows what stands last on each tab\'s screen, for a session kept and for one the update started again', () => {
    const done = { prompt: 'say', leave: 'done' as const, answer: 'said' }
    const work = { prompt: 'hold', leave: 'working' as const, answer: 'held' }
    const asked = { prompt: 'approve', leave: 'asked' as const }
    expect([J.lastOnScreen(done, false), J.lastOnScreen(work, false), J.lastOnScreen(asked, false)]).toEqual(['said', 'held', 'Would you like to run the following command?'])
    expect([J.lastOnScreen(done, true), J.lastOnScreen(work, true), J.lastOnScreen(asked, true)]).toEqual(['said', 'hold', 'approve'])
  })

  it('writes down and does not judge for a version that does not promise it', () => {
    expect(judge(tab({ after: null, lastShown: false, questionOpen: true }), false)).toEqual([])
    expect(J.firstShowFaults('Codex rest', 2, false)).toEqual([])
  })

  it('faults a first showing that tells the session a size', () => {
    expect(J.firstShowFaults('Codex rest', 0, true)).toEqual([])
    expect(J.firstShowFaults('Codex rest', 2, true)).toEqual(['update: showing Codex rest for the first time told its session a size (2 sizes), so its screen was drawn anew'])
  })
})

describe('what the old version said before the update, what the new one says after it, and what comes back', () => {
  const TABS = [{ label: 'Codex rest', ends: true }, { label: 'Claude rest', ends: false }]
  const chips = (restKept: boolean, claudeKept: boolean, summary: string): J.DialogRead => ({ summary, sessions: [{ name: 'Codex rest', kept: restKept }, { name: 'Claude rest', kept: claudeKept }] })

  it('passes a dialog that counts them, names each once and marks none that will end', () => {
    expect(J.dialogFaults(chips(false, false, '2 running1 kept'), TABS), 'a kind with one that ends lights none of its chips').toEqual([])
    expect(J.dialogFaults(chips(false, true, '2 running1 kept'), TABS)).toEqual([])
    expect(J.dialogFaults(chips(true, true, '2 running2 kept'), TABS.map((t) => ({ ...t, ends: false })))).toEqual([])
    expect(J.dialogFaults(chips(false, false, '2 running'), TABS.map((t) => ({ ...t, ends: true })))).toEqual([])
  })

  it('faults a wrong count, a missing or doubled name, a mark on a session that ends and none on one that lives', () => {
    expect(J.dialogFaults(chips(false, false, '3 running2 kept'), TABS)).toEqual(['R5a: the dialog counts 3 running of 2 sessions', 'R5a: the dialog says 2 kept, and 1 of the sessions will not end with the update'])
    expect(J.dialogFaults(chips(true, false, '2 running1 kept'), TABS)).toEqual(['R5a: the dialog marks Codex rest kept, and it ends with the update'])
    expect(J.dialogFaults({ summary: '2 running1 kept', sessions: [{ name: 'Claude rest', kept: false }, { name: 'Claude rest', kept: false }] }, TABS)).toEqual(['R5a: the dialog names Codex rest 0 times', 'R5a: the dialog names Claude rest 2 times'])
    expect(J.dialogFaults(chips(false, true, '2 running2 kept'), TABS.map((t) => ({ ...t, ends: false })))).toEqual(['R5a: the dialog does not mark Codex rest kept, and it lives through the update'])
    expect(J.dialogFaults(null, TABS)).toEqual(['R5a: the Keep running dialog was not read (not proven)'])
  })

  it('faults a notice after the update that names a session, ended or kept', () => {
    expect(J.noticeFaults([], TABS)).toEqual([])
    expect(J.noticeFaults(['The update is installed.', ''], TABS)).toEqual([])
    expect(J.noticeFaults(['Could not be kept: Codex rest', 'Could not be kept: Codex rest'], TABS)).toEqual(['R5c: the notice after the update names Codex rest, which the update ended: the notice says nothing of a session that could not be kept'])
    expect(J.noticeFaults(['Lost: Claude rest'], TABS)).toEqual(['R5c: the notice after the update names Claude rest, which lived through it'])
  })

  it('wants an ended session back on its one conversation, the new message in it once', () => {
    const c = (id: string, said: string[]) => ({ id, said })
    const judge = (all: Array<{ id: string; said: string[] }>) => J.backFaults('Codex rest', all, 'p11 probe say-before-1', 'p11 probe back-1')
    expect(judge([c('a', ['p11 probe say-before-1', 'p11 probe back-1'])])).toEqual([])
    expect(judge([c('a', ['p11 probe say-before-1']), c('b', ['p11 probe back-1'])])).toEqual(['R5b: the message sent to Codex rest after the update is in its earlier conversation 0 times'])
    expect(judge([c('a', ['p11 probe say-before-1', 'p11 probe back-1', 'p11 probe back-1'])])).toEqual(['R5b: the message sent to Codex rest after the update is in its earlier conversation 2 times'])
    expect(judge([c('a', ['p11 probe say-before-1', 'p11 probe back-1']), c('b', ['p11 probe say-before-1'])])).toEqual(['R5b: the first message of Codex rest is in 2 conversations'])
  })
})

describe('the turn held at the model over the update', () => {
  it('is proven only when the old app\'s end let it go and Codex had not given it up', () => {
    expect(J.heldTurnFaults({ at: 90, by: 'the old app ended' }, false)).toEqual([])
    expect(J.heldTurnFaults({ at: 90, by: 'the timer' }, false)).toEqual(['R10: not proven, the turn ended before the old app did (the timer let it go at 90 s)'])
    expect(J.heldTurnFaults(null, false)).toEqual(['R10: not proven, the held turn was never let go'])
    expect(J.heldTurnFaults({ at: 90, by: 'the old app ended' }, true)).toEqual(['R10: not proven, Codex gave the held turn up by itself before the model answered'])
  })
})

describe('the approval and sandbox of a turn after the update', () => {
  const mode = { approval: 'on-request', sandbox: 'workspace-write' }
  const rollout = (o: Partial<J.Rollout> = {}): J.Rollout => ({ file: 'rollout-a.jsonl', mode, runs: ['say-before-1'], turns: 1, ...o })
  const after = (o: Partial<J.Rollout> = {}) => rollout({ runs: ['say-before-1', 'say-after-1'], turns: 2, ...o })
  const judge = (before: J.Rollout | undefined, now: J.Rollout[]) => J.restFaults(before, now, 'say-after-1')

  it('passes the same ones, read before the update and in the later turn of the same conversation', () => {
    expect(judge(rollout(), [after()])).toEqual([])
  })

  it('faults another approval or sandbox', () => {
    expect(judge(rollout(), [after({ mode: { approval: 'never', sandbox: 'workspace-write' } })])).toEqual(['R6: the turn after the update has another approval or sandbox (["on-request","workspace-write"] then, ["never","workspace-write"] now)'])
  })

  it('is not proven, not passed, without the reading before the update or a turn of its own after it', () => {
    expect(judge(undefined, [after()])).toEqual(['R6: not proven, the approval and sandbox before the update were not read'])
    expect(judge(rollout({ mode: null }), [after()])).toEqual(['R6: not proven, the approval and sandbox before the update were not read'])
    expect(judge(rollout({ mode: { approval: 'on-request' } }), [after()])).toEqual(['R6: not proven, the approval and sandbox before the update were not read'])
    expect(judge(rollout(), [after({ turns: 1 })])).toEqual(['R6: not proven, the turn after the update wrote no approval and sandbox of its own'])
    expect(judge(rollout(), [after({ mode: null })])).toEqual(['R6: not proven, the turn after the update wrote no approval and sandbox of its own'])
    expect(judge(rollout(), [rollout({ file: 'rollout-b.jsonl', runs: ['say-after-1'] }), rollout()])).toEqual(['R6: the message sent after the update is not in the conversation it was before'])
  })
})
