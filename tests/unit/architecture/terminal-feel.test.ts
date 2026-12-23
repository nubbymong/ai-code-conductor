// ADR-045 (changed 2.1.3-beta.43, #874): how a terminal feels is part of what a harness answers for. Every registered
// assistant answers here for the wheel, the right press and the copy keys, with the facts its renderer package states.
// "None" is an answer: the terminal's own way. A new assistant is red until its answers are written here, and a fact
// changed in a package is red until it is changed here too.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import { parse } from '@babel/parser'
import '../../../src/renderer/providers/compose-at-load'
import { listRendererProviders, ASSISTANT_TERMINAL_SETTINGS, EVERY_TERMINAL_SETTINGS } from '../../../src/renderer/providers/core'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { walk, type N } from './renderer-scan'

const FEEL: Record<string, { wheelScroll?: unknown; rightPress?: unknown; copyKeys?: unknown }> = {
  // Its default screen is the terminal's own history, so the wheel, the right press and the copy are the terminal's.
  // In its own fullscreen (classic copy and paste off) it takes the wheel itself; how far it moves for a report has
  // not been read, so none is stated.
  claude: {},
  codex: {
    // 0.157.1 to 0.161.0 move three rows a report themselves, about a notch already: only from 0.162.0 is it one.
    wheelScroll: { rowsPerReport: 1, from: '0.162.0' },
    rightPress: { copiesFrom: '0.156.0', pastes: { from: '0.158.0', platforms: ['win32', 'linux'] } },
    copyKeys: ['o'],
  },
}

describe('how a terminal feels, per assistant', () => {
  it('every registered assistant has an answer', () => {
    expect(Object.keys(FEEL).sort()).toEqual([...PROVIDER_IDS].sort())
    expect(listRendererProviders().map((d) => d.id).sort()).toEqual([...PROVIDER_IDS].sort())
  })

  it.each(Object.keys(FEEL))('%s: its package states what is written here', (id) => {
    const d = listRendererProviders().find((p) => p.id === id)!
    expect({ wheelScroll: d.wheelScroll, rightPress: d.rightPress, copyKeys: d.copyKeys })
      .toEqual({ wheelScroll: undefined, rightPress: undefined, copyKeys: undefined, ...FEEL[id] })
  })
})

// #875: and the switches of Settings, Terminal (General, and Font's Terminal part). They are one list (providers/core): each package answers for each of the
// switches that act on a session's start or screen, and the page says from the answers which assistants a switch reaches.
// A new assistant is red until it answers; a new control in the section is red until its setting is on the list.
const REACHES: Record<string, Record<string, boolean>> = {
  claude: { classicTerminalCopyPaste: true, clickableQuestions: true, disableBackgroundTasks: true, startClaudeInPowerShell: true },
  codex: { classicTerminalCopyPaste: false, clickableQuestions: false, disableBackgroundTasks: false, startClaudeInPowerShell: false },
}

const root = resolve(__dirname, '../../..')
const descriptor = (id: string) => listRendererProviders().find((p) => p.id === id)!

/** Every source file of an assistant's main package. */
function mainPackageSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? mainPackageSources(join(dir, e.name)) : e.name.endsWith('.ts') ? [readFileSync(join(dir, e.name), 'utf8')] : [])
}

/** Does the code of this source name the setting: as an identifier or a whole string? Comments are left out. A type's
 *  field counts too, so this does not show that a launch still acts on the value. */
function namesIt(source: string, setting: string): boolean {
  let named = false
  walk(parse(source, { sourceType: 'module', plugins: ['typescript'] }).program as unknown as N, (n) => {
    const name = n.type === 'Identifier' ? n.name : n.type === 'StringLiteral' ? n.value : n.type === 'TemplateElement' ? n.value.cooked : undefined
    if (name === setting) named = true
  })
  return named
}

describe('the Terminal settings, per assistant', () => {
  it('reads a name in code only: a comment does not name it, a type field, a property or a string does', () => {
    const name = 'clickableQuestions'
    expect(namesIt(`// ${name}\n/** ${name} */\nconst a = 1 /* ${name} */`, name)).toBe(false)
    expect(namesIt(`const on = settings?.${name}`, name)).toBe(true)
    expect(namesIt(`interface Part { ${name}?: boolean }`, name)).toBe(true)
    expect(namesIt(`const keys = ['${name}']`, name)).toBe(true)
  })

  it('every registered assistant has an answer', () => {
    expect(Object.keys(REACHES).sort()).toEqual([...PROVIDER_IDS].sort())
  })

  it.each([...PROVIDER_IDS])('%s: answers for every switch of the list and no other, in a few plain words where it says no', (id) => {
    const answers = descriptor(id).terminalSettings
    expect(Object.keys(answers ?? {}).sort()).toEqual([...ASSISTANT_TERMINAL_SETTINGS].sort())
    for (const setting of ASSISTANT_TERMINAL_SETTINGS) {
      const answer = answers[setting]
      expect({ setting, reaches: answer === true }).toEqual({ setting, reaches: REACHES[id][setting] })
      if (answer === true) continue
      // What it does instead: it follows the assistant's name, and the page ends the sentence.
      expect(answer.instead.length).toBeGreaterThan(0)
      expect(answer.instead.length).toBeLessThanOrEqual(80)
      expect(answer.instead).not.toMatch(/\d+\.\d+|harness|provider|\.$/i)
    }
  })

  // The answer agrees with the launch's code: an assistant's main package names a switch where it says the switch reaches
  // it, and names none that it says does not (namesIt: names in code, comments left out, a type's field counted).
  it.each([...PROVIDER_IDS])('%s: its main package names exactly the switches it says reach it', (id) => {
    const sources = mainPackageSources(join(root, 'src/main/providers', id))
    for (const setting of ASSISTANT_TERMINAL_SETTINGS) {
      const named = sources.some((source) => namesIt(source, setting))
      expect({ setting, named }).toEqual({ setting, named: descriptor(id).terminalSettings[setting] === true })
    }
  })
})

describe('the Terminal sections of Settings hold the listed settings and no other', () => {
  const program = parse(readFileSync(join(root, 'src/renderer/components/SettingsPage.tsx'), 'utf8'), { sourceType: 'module', plugins: ['typescript', 'jsx'] }).program as unknown as N

  const tagOf = (el: N): string => el.openingElement.name.name ?? ''
  const attributeOf = (el: N, name: string): string | undefined =>
    el.openingElement.attributes.find((a: N) => a.type === 'JSXAttribute' && a.name.name === name)?.value?.value

  /** The settings the calls of `save` under `node` write (a `terminal` one by the key it sets). */
  function savedUnder(node: N): string[] {
    const out = new Set<string>()
    walk(node, (n) => {
      if (n.type !== 'CallExpression' || n.callee.name !== 'save') return
      const arg = n.arguments[0]
      if (arg?.type !== 'ObjectExpression') { out.add('(what is saved cannot be read)'); return }
      for (const p of arg.properties) {
        const key: string = p.key?.name ?? '(what is saved cannot be read)'
        if (key === 'terminal' && p.value.type === 'ObjectExpression') {
          for (const q of p.value.properties) if (q.type !== 'SpreadElement') out.add(q.key.name)
        } else out.add(key)
      }
    })
    return [...out].sort()
  }

  // Every section of the page titled Terminal.
  const sections: N[] = []
  walk(program, (n) => { if (n.type === 'JSXElement' && tagOf(n) === 'Section' && attributeOf(n, 'title') === 'Terminal') sections.push(n) })
  /** Every element and handler inside them, the sections themselves left out, and each node's parent. */
  const elements: N[] = []
  const handlers: N[] = []
  const parents = new Map<N, N | null>()
  for (const child of sections.flatMap((s) => s.children as N[])) {
    walk(child, (n, parent) => {
      parents.set(n, parent)
      if (n.type === 'JSXElement') elements.push(n)
      if (n.type === 'JSXAttribute' && /^on[A-Z]/.test(n.name.name)) handlers.push(n)
    })
  }

  it('every control of the sections writes through save, and what they save is the list', () => {
    expect(sections).toHaveLength(2)
    expect(handlers.length).toBeGreaterThan(0)
    for (const h of handlers) expect({ line: h.loc?.start.line, saves: savedUnder(h).length > 0 }).toEqual({ line: h.loc?.start.line, saves: true })
    expect([...new Set(sections.flatMap(savedUnder))].sort()).toEqual([...ASSISTANT_TERMINAL_SETTINGS, ...EVERY_TERMINAL_SETTINGS].sort())
  })

  it('draws no component of its own that could save a setting where this test does not look', () => {
    expect([...new Set(elements.map(tagOf).filter((t) => /^[A-Z]/.test(t)))].sort()).toEqual(['Field', 'SettingsRange', 'TerminalReach', 'Toggle'])
  })

  it('each switch an assistant answers for has, inside its own label, the line that says which assistants it reaches', () => {
    const lines = elements.filter((e) => tagOf(e) === 'TerminalReach')
    expect(lines.map((l) => attributeOf(l, 'setting')).sort()).toEqual([...ASSISTANT_TERMINAL_SETTINGS].sort())
    for (const line of lines) {
      let at: N | null | undefined = line
      while (at && !(at.type === 'JSXElement' && tagOf(at) === 'label')) at = parents.get(at)
      expect(at && savedUnder(at)).toEqual([attributeOf(line, 'setting')])
    }
  })
})
