// @vitest-environment jsdom
/**
 * The Advanced Orchestration Preview in the app (2.1.3-beta.39): what the app's
 * own parts draw in the round 5 build's place, and the refinements the build's
 * review asked of the app lane. The pane draws mock data only, so every rule
 * below is read off what it draws:
 *
 *  - a harness is its pill (the app's HarnessPill, its data-harness) beside its
 *    name, and the data holds harness ids, never names to compare;
 *  - a weekly reading is the app's pie in the band the app's one rule gives its
 *    share (ragFor), with the hours in the Switch account format, never a bar;
 *  - a machine is the app's flat glyph for its system;
 *  - the eighth chapter is Status; the approval rule's view is headed Approval
 *    rule with one pin line; a session's usage is the pill; role lines are
 *    states; owner cards carry no scope line (F4, F5, F7, P1, P3);
 *  - model and effort stay on planned cards at every height (F2: the stylesheet
 *    hides that line for started cards only).
 */
import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { allByRole, byRole, cleanup, click as clickEl, mount } from './dom'
import { ragFor } from '../../../../src/renderer/components/usage-dots'
import { harnessName } from '../../../../src/renderer/components/sidebar/Badges'
import { INACTIVE_WIRE } from '../../../../src/renderer/components/orchestration-preview/layout'
import { accounts, hosts, models, roles, sessions, states, project, rulePin, resetLabel, ui } from '../../../../src/renderer/components/orchestration-preview/scenario'
import '../../../helpers/window-providers'

const { OrchestrationPreview } = await import('../../../../src/renderer/components/orchestration-preview/OrchestrationPreview')

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  // Nothing in jsdom lays a box out: the wires read the boxes' own rects, so give them some.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const lane = this.dataset.node
    if (lane) return new DOMRect(lane.startsWith('leo') ? 320 : 40, 50, 210, 65)
    return new DOMRect(10, 10, 960, 510)
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const render = () => mount(<OrchestrationPreview />)
const button = (name: RegExp) => allByRole(document.body, 'button', { name })[0]
const click = (name: RegExp) => clickEl(button(name))
const aside = () => byRole(document.body, 'complementary')
const all = (selector: string, scope: ParentNode = document) => [...scope.querySelectorAll<HTMLElement>(selector)]
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const ids = Object.keys(accounts) as Array<keyof typeof accounts>
const harnessIds = [...new Set(Object.values(accounts).map((a) => a.harness))]

describe('a harness is the app\'s pill beside its name', () => {
  it('draws one pill per session card, with the data\'s own harness id and the app\'s name for it', () => {
    render()
    click(/3.*Assignments/)
    expect(all('.nc-board .nc-platform')).toHaveLength(4)
    const cards = ['web', 'api', 'reviewer', 'verifier'] as const
    const want = cards.map((id) => accounts[sessions[id].account].harness)
    expect(all('.nc-board .nc-platform .hpill').map((p) => p.dataset.harness).sort()).toEqual([...want].sort())
    for (const p of all('.nc-board .nc-platform .hpill')) {
      expect(harnessIds).toContain(p.dataset.harness)
      expect(text(p.closest('.nc-harness'))).toBe(harnessName(p.dataset.harness!))
    }
  })

  it('draws the coordinator\'s harness on its card, and in the session inspector\'s Harness row', () => {
    render()
    click(/3.*Assignments/)
    const card = button(/^Coordinator/)
    expect(all('.hpill', card)).toHaveLength(1)
    expect(all('.hpill', card)[0].dataset.harness).toBe(accounts[sessions.coordinator.account].harness)
    clickEl(card)
    expect(all('.nc-harness .hpill', aside())).toHaveLength(1)
  })

  it('names no harness by a text of its own: the app\'s name for each, not the build\'s "Claude Code"', () => {
    render()
    for (const chapter of [/2.*Machines/, /3.*Assignments/, /7.*Verification/]) {
      click(chapter)
      expect(text(document.body)).not.toMatch(/Claude Code/)
    }
  })
})

describe('a weekly reading is the app\'s pie and the Switch account hours', () => {
  it('draws each reading as a pie in the band the app\'s one rule gives its share', () => {
    render()
    click(/2.*Machines/)
    const rows = all('.nc-board .nc-usage')
    expect(rows).toHaveLength(ids.length)
    const pies = rows.map((row) => all('svg[data-band]', row))
    for (const found of pies) expect(found).toHaveLength(1)
    const drawn = pies.map(([pie]) => [Number(pie.dataset.used), pie.dataset.band])
    const wanted = ids.map((id) => [accounts[id].usage, ragFor(accounts[id].usage)])
    expect(drawn.sort()).toEqual(wanted.sort())
    // The data has no band of its own to draw instead.
    expect(JSON.stringify(accounts)).not.toMatch(/band|success|warning/)
  })

  it('draws no bar and no gradient', () => {
    render()
    click(/2.*Machines/)
    expect(all('.nc-usage [role="progressbar"], .nc-usage meter, .nc-usage progress')).toHaveLength(0)
    expect(all('.nc-usage *').filter((el) => /gradient/i.test(el.getAttribute('style') ?? ''))).toHaveLength(0)
    expect(all('.nc-usage i')).toHaveLength(0)
  })

  it('draws the hours as one number, rounded up, with the app\'s unit, and says when it resets', () => {
    render()
    click(/2.*Machines/)
    for (const id of ids) {
      const row = all('.nc-board .nc-usage').find((r) => text(r).includes(String(accounts[id].usage) + '%') && text(r).includes(String(accounts[id].reset)))!
      expect(row, id).toBeTruthy()
      const hours = row.querySelector<HTMLElement>('[title^="Resets in"]')!
      expect(text(hours)).toBe(accounts[id].reset + 'h')
      expect(hours.title).toBe(states.reset + accounts[id].reset + ' h')
    }
  })
})

describe('a machine is the app\'s flat glyph for its system', () => {
  it('draws one glyph per machine, of its own kind, and none of the build\'s drawn paths', () => {
    render()
    click(/2.*Machines/)
    const glyphs = all('.nc-machine [data-testid="machine-glyph"]')
    expect(glyphs.map((g) => g.dataset.kind)).toEqual(Object.values(hosts).map((h) => h.kind))
    expect(all('.nc-machine svg[aria-hidden="true"] path').filter((p) => /^M3 5l18-3/.test(p.getAttribute('d') ?? ''))).toHaveLength(0)
  })

  it('is a picture beside the name that says the system, so a screen reader hears each machine once', () => {
    render()
    click(/2.*Machines/)
    const glyphs = all('.nc-machine [data-testid="machine-glyph"]')
    expect(glyphs).toHaveLength(Object.keys(hosts).length)
    for (const glyph of glyphs) expect(glyph.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(allByRole(document.body, 'button', { name: new RegExp(hosts.local.name) }).length).toBeGreaterThan(0)
  })
})

describe('what the build\'s review asked of the app lane', () => {
  it('P1: the eighth chapter is Status, and nothing in any chapter is called Mission control', () => {
    render()
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
      click(new RegExp('^' + n + '\\b'))
      expect(text(document.body), 'chapter ' + n).not.toMatch(/Mission control/i)
    }
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain('Status')
  })

  it('F4: the approval rule\'s view is headed Approval rule, with the one pin line, and no note', () => {
    render()
    click(/8.*Status/)
    click(/^Messages$/)
    clickEl(all('.nc-decision[data-origin="decision"]', aside())[0])
    const view = aside()
    expect(all('h4', view).map(text)).toEqual(['Approval rule'])
    expect(text(view).match(/Pinned by/g)).toHaveLength(1)
    expect(text(view)).toContain(rulePin)
    expect(rulePin).toBe('Pinned by Maya · 09:00')
    // The note sits in shared memory and on its own task, not on the rule.
    expect(text(view)).not.toContain('I added an empty response')
  })

  it('F5: a session\'s weekly usage is the pill under its account row, and no sentence about its holder', () => {
    render()
    click(/3.*Assignments/)
    clickEl(button(/^Session · Builder · API/))
    const view = aside()
    expect(text(view)).not.toMatch(/Account holder|used this week/)
    const pill = all('.nc-usage', view)
    expect(pill).toHaveLength(1)
    const api = accounts[sessions.api.account]
    expect(text(pill[0])).toContain(api.usage + '%')
    expect(all('svg[data-band]', pill[0])[0].dataset.band).toBe(ragFor(api.usage))
    // The account row comes first, then the board's own overline, then the pill.
    const rows = all('.nc-pair', view)
    const account = rows.find((r) => text(r).startsWith('Account'))!
    const head = account.nextElementSibling!
    expect(head.classList.contains('nc-overline')).toBe(true)
    expect(text(head)).toBe(states.usage)
    expect(head.nextElementSibling).toBe(pill[0])
  })

  it('F7: a role line and the runner\'s are states, in the inspector as in the data', () => {
    render()
    click(/3.*Assignments/)
    clickEl(button(/^Coordinator/))
    expect(text(aside())).toContain(roles.Coordinator)
    expect(text(aside())).not.toMatch(/Routes assignments/)
    click(/7.*Verification/)
    clickEl(button(/^Hosted CI runner|CI runner/))
    expect(text(aside())).toContain(states.runnerRole)
    expect(text(aside())).not.toMatch(/returns the results/)
  })

  it('F7: a task\'s view has no purpose sentence', () => {
    render()
    click(/4.*First gate/)
    click(/^Task 1.1/)
    expect(text(aside())).toContain('Data format')
    expect(text(aside())).not.toMatch(/Agree the response fields|Return the fields specified/)
  })

  it('P3: the owners\' duty cards carry no scope line; the approver\'s card keeps hers', () => {
    render()
    const lines = all('.nc-duty p').map(text)
    expect(lines).toEqual(['Independent review · passing checks'])
    expect(text(document.body)).not.toMatch(/Owns 1\.1|Owns 2\.1/)
  })

  it('P2: the Reviewer is labelled as the other harness, once, in the data', () => {
    render()
    click(/3.*Assignments/)
    clickEl(button(/^Session · Reviewer/))
    expect(text(aside())).toContain('Review · other harness')
    expect(roles.Reviewer).toBe('Review · other harness')
  })

  it('Q1: the sample project is called Sample project, in the one line of data', () => {
    render()
    expect(project.name).toBe('Sample project')
    expect(text(document.body)).toContain('Sample project')
  })
})

describe('what the build\'s second review asked of the app lane', () => {
  it('a chapter\'s lead names each harness as the app does, in every chapter: Claude, never the build\'s Claude Code', () => {
    render()
    const names = new Set(harnessIds.map(harnessName))
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
      click(new RegExp('^' + n + '\\b'))
      expect(text(document.body), 'chapter ' + n).not.toMatch(/Claude Code/)
    }
    click(/6.*Handoffs/)
    const lead = text(document.querySelector('.nc-intro p'))
    const handoff = /^(\w+) hands off to (\w+)\./.exec(lead)
    expect(handoff, lead).not.toBeNull()
    expect(names.has(handoff![1]) && names.has(handoff![2]), lead).toBe(true)
  })

  it('the project button is named by its label and its name, once: Project, a dot, Sample project', () => {
    render()
    expect(allByRole(document.body, 'button', { name: /project project/i })).toHaveLength(0)
    expect(allByRole(document.body, 'button', { name: 'Project · ' + project.name })).toHaveLength(1)
  })

  it('draws the pane as a div inside the app\'s own main, so a screen reader lists one main landmark', () => {
    render()
    expect(document.querySelectorAll('main')).toHaveLength(0)
    expect(document.querySelector('.nc-main')?.tagName).toBe('DIV')
  })

  it('a weekly reading has one spoken name: its harness, its share and when it resets', () => {
    render()
    click(/2.*Machines/)
    const pills = all('.nc-board .nc-usage')
    expect(pills.map((p) => p.getAttribute('role'))).toEqual(pills.map(() => 'img'))
    const said = pills.map((p) => p.getAttribute('aria-label')).sort()
    const want = ids.map((id) => harnessName(accounts[id].harness) + ' · ' + ui.weeklyUsage + ' ' + accounts[id].usage + '% · ' + resetLabel(id)).sort()
    expect(said).toEqual(want)
  })
})

describe('F2: model and effort stay on planned cards at every height', () => {
  it('a planned card carries them, marked as not started; a started card carries the pull request, marked as started', () => {
    render()
    click(/3.*Assignments/)
    const planned = all('.nc-unit .nc-model')
    expect(planned.length).toBeGreaterThan(0)
    for (const line of planned) expect(line.dataset.started).toBe('false')
    const api = all('.nc-unit').find((u) => text(u).includes('API'))!
    expect(text(api.querySelector('.nc-model'))).toContain(models[accounts[sessions.api.account].harness])
    click(/5.*Parallel work/)
    for (const line of all('.nc-unit .nc-model')) expect(line.dataset.started).toBe('true')
  })

  const css = readFileSync(resolve(__dirname, '../../../../src/renderer/components/orchestration-preview/orchestration-preview.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  /** Every rule block with its selector list and body, at any depth of @container. */
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2].trim() }))

  it('the stylesheet hides the model line for started cards only', () => {
    const hiding = rules.filter((r) => /\.nc-model/.test(r.selector) && /display:\s*none/.test(r.body))
    expect(hiding.length).toBeGreaterThan(0)
    for (const r of hiding) {
      for (const sel of r.selector.split(',').filter((s) => /\.nc-model/.test(s))) expect(sel, sel).toMatch(/\.nc-model\[data-started=true\]/)
    }
  })

  it('and where the short-pane grid places the card\'s lines, the model line spans the card too', () => {
    const grid = rules.find((r) => /grid-column:\s*1\/-1/.test(r.body) && /\.nc-work/.test(r.selector))!
    expect(grid.selector).toMatch(/\.nc-model/)
  })
})

describe('P4: one token for an inactive wire in both renderers', () => {
  it('the SVG fallback draws a wire that is not in its chapter\'s list in the shared token, and the review loop is not blue in Verification', () => {
    render()
    click(/7.*Verification/)
    const groups = all('svg.nc-wires > g')
    expect(groups.length).toBeGreaterThan(0)
    const blue = groups.filter((g) => g.getAttribute('stroke') === 'var(--brand)')
    const quiet = groups.filter((g) => g.getAttribute('stroke') === 'var(--' + INACTIVE_WIRE + ')')
    expect(blue.length + quiet.length).toBe(groups.length)
    // Verifier to runner, runner to Jess: the chapter's evidence. The review loop is drawn, neutral.
    expect(blue).toHaveLength(2)
    expect(quiet.length).toBeGreaterThan(0)
  })
})
