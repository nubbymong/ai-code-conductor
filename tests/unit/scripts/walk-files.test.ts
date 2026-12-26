/**
 * [host] Where a walk of the Feature Guide goes, and how a part it names is found: a button's page, tab or window, a
 * part by file and test id (found on the map by those two, scripts/guide-walks/lib/map.cjs, so the recorder writes its
 * name), a section of a panel and a part of the drawing tool. The rules a walk itself has to keep are
 * tests/unit/architecture/guide-walks.test.ts's.
 */
import { describe, it, expect } from 'vitest'
import { GUIDE_NAMES, GUIDE_WALKS, type GuideOpens, type Walk } from '../../../src/shared/guide'
import { MAP, drawn, faults, mapIdOf, opensFaults, parts } from '../../helpers/guide-walk-rules'

describe('where a walk goes and what it names', () => {
  it('a button goes to a page, a tab of Settings or a window the app has', () => {
    expect(GUIDE_NAMES.flatMap((key) => opensFaults(GUIDE_WALKS[key].button.opens).map((f) => `${key}: ${f}`))).toEqual([])
  })

  it('the check finds a button that goes to a name that is not there', () => {
    for (const opens of [{ page: 'nowhere' }, { settings: 'nowhere' }, { popover: 'nowhere' }]) {
      expect(opensFaults(opens as unknown as GuideOpens), JSON.stringify(opens)).not.toEqual([])
    }
  })

  it('the check finds a part that is not there', () => {
    expect(faults({ file: 'src/renderer/components/TitleBar.tsx', testid: 'nothing-like-this' })).not.toEqual([])
    expect(faults({ map: 'no.such.part' })).not.toEqual([])
    expect(faults({ file: 'src/renderer/components/no-such-file.tsx', testid: 'x' })).not.toEqual([])
    expect(faults({ testid: 'x' })).not.toEqual([])
    expect(faults({ file: 'src/renderer/components/TitleBar.tsx', through: 'x' })).not.toEqual([])
    expect(drawn('testid={`${prefix}-menu-item`}', 'model-menu-item')).toBe(true)
    expect(drawn('key={`${a}-${b}`}', 'model-menu-item')).toBe(false)
  })

  it('the check reads every part of a ring round several', () => {
    const walk = { button: { opens: { page: 'logs' } }, steps: [{ acts: [], shows: [{ terminal: 'x', with: [{ map: 'no.such.part' }] }] }] } as unknown as Walk
    expect(parts(walk).flatMap(([, t]) => faults(t))).toEqual(['no.such.part is not on the feature map'])
  })
})

describe('a part named by its file and test id', () => {
  it('is found on the feature map, so its name is written', () => {
    const [id, element] = [...MAP].find(([, e]) => e.anchor.testid && !e.anchor.testid.endsWith('*'))!
    expect(mapIdOf(MAP, { file: element.files[0], testid: element.anchor.testid })).toBeTruthy()
    expect(MAP.get(mapIdOf(MAP, { file: element.files[0], testid: element.anchor.testid })!)!.anchor.testid).toBe(element.anchor.testid)
    expect(id).toBeTruthy()
  })

  it('is found by a map anchor that stands for a family of test ids', () => {
    const family = [...MAP.values()].find((e) => e.anchor.testid?.endsWith('*'))
    if (!family) return
    const testid = `${family.anchor.testid!.slice(0, -1)}one`
    expect(mapIdOf(MAP, { file: family.files[0], testid })).toBeTruthy()
  })

  it('is found when it is a session’s card, which a walk names by its session alone', () => {
    const file = 'src/renderer/components/sidebar/SessionRow.tsx'
    expect(mapIdOf(MAP, { file, session: 'any label' })).toBe('sidebar.cards.card')
    // A part of the card, or anything with a name of its own, is that part and not the card.
    expect(mapIdOf(MAP, { file, session: 'any label', testid: 'no-such-part' })).toBeNull()
    expect(mapIdOf(MAP, { file, session: 'any label', label: 'x' })).toBeNull()
    expect(mapIdOf(MAP, { file })).toBeNull()
  })

  it('is not found in another feature’s file, nor where nothing has that id', () => {
    const element = [...MAP.values()].find((e) => e.anchor.testid && !e.anchor.testid.endsWith('*'))!
    expect(mapIdOf(MAP, { file: 'src/renderer/nowhere.tsx', testid: element.anchor.testid })).toBeNull()
    expect(mapIdOf(MAP, { file: element.files[0], testid: 'no-such-test-id' })).toBeNull()
    expect(mapIdOf(MAP, { file: element.files[0] })).toBeNull()
  })
})

describe('a section of a panel as a part', () => {
  const file = 'src/renderer/components/github/sections/CISection.tsx'
  it('is one its file draws', () => {
    expect(faults({ file, section: 'ci' })).toEqual([])
    expect(faults({ file, section: 'nope' })).toEqual([`${file} draws no section nope`])
  })
})

describe('a part of the drawing tool', () => {
  const file = 'src/renderer/components/ExcalidrawModal.tsx'
  it('is a part where the file holds the drawing tool', () => {
    expect([faults({ file, sketch: 'canvas' }), faults({ file, sketch: 'rectangle' })]).toEqual([[], []])
    expect(faults({ file: 'src/renderer/components/CommandBar.tsx', sketch: 'canvas' })).toEqual(['src/renderer/components/CommandBar.tsx draws no sketch canvas'])
  })
})
