// @vitest-environment jsdom
/**
 * The config window, and the texts read from a session's options, as they are
 * recorded in tests/fixtures/config-options. For each assistant and a plain
 * terminal, on this computer, on a machine and in a container: every element
 * the window draws, in order, with its classes, labels, hovers, ids, controls,
 * choices and states, and what Save hands on. Then the choices of the Model
 * and Effort menus, the tabs switched to and fro, a value changed on every row
 * of each assistant, and what each assistant's descriptor says of a session's
 * options.
 *
 * The model registry and the Codex model list are fixtures of their own, so a
 * new model changes nothing here. A change that is meant to change the window
 * takes the record again with CCC_WRITE_RECORD=1, and the difference is read.
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { act } from 'react'
import { mountEditor, stubBridge, resetStores, buildBox, type Mounted } from '../../helpers/config-editor'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { getRendererProvider } from '../../../src/renderer/providers/core'
import { useRegistryStore } from '../../../src/renderer/stores/registryStore'
import { buildLaunchSession } from '../../../src/renderer/hooks/useLaunchConfig'
import type { TerminalConfig } from '../../../src/renderer/stores/configStore'
import type { Session, SessionModelControl } from '../../../src/renderer/stores/sessionStore'

vi.mock('../../../resources/codex-model-catalogue.json', async () => {
  const disk = await import('fs')
  return { default: JSON.parse(disk.readFileSync('tests/fixtures/config-options/codex-model-catalogue.json', 'utf8')) }
})

composeRendererProviders()
const FIXTURES = path.resolve(process.cwd(), 'tests/fixtures/config-options')
const REGISTRY = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'model-registry.json'), 'utf8'))

/** Holds `text` to the recorded file of this name. */
function held(name: string, text: string): void {
  const file = path.join(FIXTURES, 'record', name)
  if (process.env.CCC_WRITE_RECORD === '1') { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }
  expect(text, name).toBe(fs.readFileSync(file, 'utf8'))
}
const show = (v: unknown): string => JSON.stringify(v, (_k, x) => (x === undefined ? '<undefined>' : x), 1)

// ── The window as lines: each block and row of it once, and each case as the ones it draws ──

const BLOCKS = '.ce-head, .ce-pair, [data-ux-id="field-machine"], [data-ux-id="field-folder"], [data-ux-id="field-account"], .ce-two, details[data-ux-id^="group-"], [data-ux-id="footer"], .cb-mrow'
/** The text of a block, by its number; the same text is one block. */
const blocks = new Map<string, number>()
/** The ids React makes up, numbered in the order a text names them. */
function steadyIds(text: string): string {
  const seen = new Map<string, string>()
  return text.replace(/«r[0-9a-z]+»|:r[0-9a-z]+:|_r_[0-9a-z]+_/g, (id) => {
    if (!seen.has(id)) seen.set(id, `made-id-${seen.size + 1}`)
    return seen.get(id)!
  })
}
function linesOf(node: Element, depth: number, out: string[]): void {
  const pad = ' '.repeat(depth)
  const attrs = [...node.attributes].map((a) => `${a.name}=${JSON.stringify(a.value)}`).sort()
  if (node instanceof HTMLInputElement) attrs.push(`{value=${JSON.stringify(node.value)}}`, ...(node.checked ? ['{checked}'] : []))
  if (node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement) attrs.push(`{value=${JSON.stringify(node.value)}}`)
  out.push(`${pad}<${[node.tagName.toLowerCase(), ...attrs].join(' ')}>`)
  let words = ''
  const say = () => { if (words) out.push(`${pad} ${JSON.stringify(words)}`); words = '' }
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) { words += child.textContent; continue }
    if (!(child instanceof Element)) continue
    say()
    if (child.matches(BLOCKS)) out.push(`${pad} ${blockOf(child)}`)
    else linesOf(child, depth + 1, out)
  }
  say()
}
/** One block of the text of `node`, by its number. */
function blockOf(node: Element): string {
  const own: string[] = []
  linesOf(node, 0, own)
  const text = steadyIds(own.join('\n'))
  if (!blocks.has(text)) blocks.set(text, blocks.size + 1)
  return `[block ${blocks.get(text)}]`
}
function drawn(node: Element): string {
  const out: string[] = []
  linesOf(node, 0, out)
  return steadyIds(out.join('\n'))
}

// ── The cases ──

const ssh = { host: 'build-box', port: 22, username: 'builder', remotePath: '~/maps', detachable: true, remoteOs: 'unix' as const }
const PLACES = {
  here: { workingDirectory: 'C:\\work\\maps', sessionType: 'local' },
  machine: { workingDirectory: '~', sessionType: 'ssh', sshConfig: ssh },
  container: { workingDirectory: '~', sessionType: 'ssh', sshConfig: { ...ssh, runtime: { type: 'container', engine: 'docker', container: 'web', mode: 'exec', sudo: true } } },
} as const
type Place = keyof typeof PLACES

const claudeAll = { model: 'opus', effortLevel: 'high', permissionMode: 'plan', extraArgs: '--verbose --add-dir=shared', loggingEnabled: false, disableAutoMemory: true, legacyVersion: { enabled: true, version: '2.0.1' }, agentIds: ['agent-1'], enableCodexReview: true }
const codexAll = { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'unrestricted', extraArgs: '--search', loggingEnabled: false }
const VARIANTS: Record<string, Record<string, unknown>> = {
  'claude all': { provider: 'claude', claudeOptions: claudeAll },
  'claude none': { provider: 'claude' },
  'claude default': { provider: 'claude', claudeOptions: { model: '', permissionMode: 'default', extraArgs: '', loggingEnabled: true, disableAutoMemory: false } },
  'claude wrong': { provider: 'claude', claudeOptions: { model: 'no-such-model', effortLevel: 'turbo', permissionMode: 'yolo', extraArgs: 'a; rm -rf /', loggingEnabled: 'no', disableAutoMemory: 'yes' } },
  'claude wrong kinds': { provider: 'claude', claudeOptions: { model: 7, effortLevel: 3, permissionMode: true, extraArgs: 42, loggingEnabled: 0, disableAutoMemory: 1 } },
  'claude wrong kinds, its arguments text': { provider: 'claude', claudeOptions: { model: 7, effortLevel: 3, permissionMode: true, extraArgs: '--verbose', loggingEnabled: 0, disableAutoMemory: 1 } },
  'claude wrong kinds, its model and arguments text': { provider: 'claude', claudeOptions: { model: 'opus', effortLevel: 3, permissionMode: true, extraArgs: '--verbose', loggingEnabled: 0, disableAutoMemory: 1 } },
  'claude with both': { provider: 'claude', claudeOptions: { model: 'sonnet' }, codexOptions: codexAll },
  'codex all': { provider: 'codex', codexOptions: codexAll },
  'codex none': { provider: 'codex' },
  'codex default': { provider: 'codex', codexOptions: { model: '', reasoningEffort: 'none', permissionsPreset: 'default', extraArgs: '', loggingEnabled: true } },
  'codex wrong': { provider: 'codex', codexOptions: { model: '-x', reasoningEffort: 'turbo', permissionsPreset: 'root', extraArgs: '--model other', loggingEnabled: 'no' } },
  'codex wrong kinds': { provider: 'codex', codexOptions: { model: 7, reasoningEffort: false, permissionsPreset: 2, extraArgs: ['--search'], loggingEnabled: 0 } },
  'codex wrong kinds, its arguments text': { provider: 'codex', codexOptions: { model: 7, reasoningEffort: false, permissionsPreset: 2, extraArgs: '--search', loggingEnabled: 0 } },
  'codex with both': { provider: 'codex', claudeOptions: claudeAll, codexOptions: { permissionsPreset: 'plan' } },
  'terminal': { provider: 'claude', shellOnly: true, terminalOptions: { command: 'watch', args: '-n 5 status', elevated: true } },
  'terminal with options': { provider: 'codex', shellOnly: true, codexOptions: codexAll, claudeOptions: claudeAll },
}
const config = (variant: string, place: Place): Partial<TerminalConfig> => structuredClone({
  id: 'cfg-1', label: 'Maps', color: '#89B4FA', identityColorKey: 'slate-blue', ...PLACES[place], ...VARIANTS[variant],
}) as Partial<TerminalConfig>

let m: Mounted | null = null
async function mount(initial?: Partial<TerminalConfig>): Promise<Mounted> {
  m = await mountEditor({ initial, machines: [buildBox()] })
  ;(window as unknown as { electronAPI: Record<string, unknown> }).electronAPI.config = { save: async () => true }
  return m
}
const unmount = () => { m?.unmount(); m = null }
const click = (el: Element | null | undefined, what: string) => {
  if (!el) throw new Error(`no ${what}`)
  act(() => { (el as HTMLElement).click() })
}
/** What Save hands on, or that it is held. */
async function saved(n: Mounted): Promise<string> {
  n.onConfirm.mockClear()
  await n.save()
  return n.onConfirm.mock.calls.length ? `Save hands on ${show(n.onConfirm.mock.calls[0])}` : 'Save is held'
}
const shot = async (n: Mounted, title: string): Promise<string> => `== ${title}\n${drawn(n.el)}\n${await saved(n)}`
/** The rows of a Model or Effort menu, opened and closed again. */
function menuOf(n: Mounted, control: 'model-control' | 'effort-control'): string {
  const trigger = n.ux(control) as HTMLButtonElement | null
  if (!trigger || trigger.disabled) return `${control}: held`
  click(trigger, control)
  const menu = document.body.querySelector(`[data-testid="${control.replace('control', 'menu')}"]`)
  const text = menu ? blockOf(menu) : 'no menu'
  click(trigger, control)
  return `${control}: ${text}`
}
/** Opens a menu and picks its row of this place in it. */
function pick(n: Mounted, control: 'model-control' | 'effort-control', at: number): void {
  click(n.ux(control), control)
  const menu = document.body.querySelector(`[data-testid="${control.replace('control', 'menu')}"]`)
  click(menu?.querySelectorAll('[role="menuitemradio"]')[at], `${control} row ${at}`)
}
/** A mount that the window cannot draw is recorded as such. */
async function caseOf(title: string, run: () => Promise<string>): Promise<string> {
  try { return await run() } catch (err) { return `== ${title}\nthe window threw a ${(err as Error).constructor.name}` } finally { unmount() }
}
/** The cases as one text: each case, then the blocks the cases draw. */
function record(name: string, cases: readonly string[]): void {
  const text = [...cases, ...[...blocks.entries()].map(([block, n]) => `## block ${n}\n${block}`)].join('\n')
  blocks.clear()
  held(name, `${text}\n`)
}

beforeEach(() => {
  stubBridge()
  resetStores()
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  useRegistryStore.setState({ registry: structuredClone(REGISTRY) })
})
afterEach(() => { unmount(); vi.restoreAllMocks() })
afterAll(() => { blocks.clear() })

describe('the config window', () => {
  for (const place of Object.keys(PLACES) as Place[]) {
    it(`draws and saves each saved config ${place === 'here' ? 'on this computer' : `in the ${place} case`} as recorded`, async () => {
      const cases: string[] = []
      for (const variant of Object.keys(VARIANTS)) {
        const title = `${variant}, ${place}`
        cases.push(await caseOf(title, async () => {
          const n = await mount(config(variant, place))
          const menus = [menuOf(n, 'model-control'), menuOf(n, 'effort-control')]
          return `${await shot(n, title)}\n${menus.join('\n')}`
        }))
      }
      record(`window.${place}.txt`, cases)
    })
  }

  it('draws and saves a new config of each tab in each place as recorded', async () => {
    const cases: string[] = []
    for (const tab of ['claude', 'codex', 'terminal']) {
      for (const place of Object.keys(PLACES) as Place[]) {
        const title = `new ${tab}, ${place}`
        cases.push(await caseOf(title, async () => {
          const n = await mount()
          n.press(`tab-${tab}`)
          n.type('field-name', 'Maps')
          if (place === 'here') n.type('field-folder', 'C:\\work\\maps')
          else n.press('machine-dev-build')
          if (place === 'container') { n.press('container-runs-container'); n.type('container-name', 'web') }
          const menus = tab === 'terminal' ? [] : [menuOf(n, 'model-control'), menuOf(n, 'effort-control')]
          return `${await shot(n, title)}\n${menus.join('\n')}`
        }))
      }
    }
    record('window.new.txt', cases)
  })

  it('keeps and drops what it should as the tabs are switched, as recorded', async () => {
    const cases: string[] = []
    const switches: Array<[string, string[]]> = [
      ['claude all', ['codex']], ['claude all', ['terminal']], ['claude all', ['codex', 'claude']], ['claude none', ['codex']],
      ['claude with both', ['codex']], ['claude with both', ['terminal']],
      ['codex all', ['claude']], ['codex all', ['terminal']], ['codex all', ['claude', 'codex']], ['codex none', ['claude']],
      ['codex with both', ['claude']], ['terminal with options', ['claude']], ['terminal with options', ['codex']],
    ]
    for (const [variant, path_] of switches) {
      const title = `${variant}, then ${path_.join(', then ')}`
      cases.push(await caseOf(title, async () => {
        const n = await mount(config(variant, 'here'))
        for (const tab of path_) n.press(`tab-${tab}`)
        return shot(n, title)
      }))
    }
    record('window.switched.txt', cases)
  })

  it('writes what each row of an assistant is changed to, as recorded', async () => {
    const cases: string[] = []
    for (const [variant, permission] of [['claude all', 'acceptEdits'], ['claude none', 'bypassPermissions'], ['codex all', 'plan'], ['codex none', 'auto']] as const) {
      for (const place of ['here', 'machine'] as const) {
        const title = `${variant}, ${place}, every row changed`
        cases.push(await caseOf(title, async () => {
          const n = await mount(config(variant, place))
          n.type('permissions-mode', permission)
          n.press('session-logs')
          if (n.ux('session-auto-memory')) n.press('session-auto-memory')
          for (const remove of [...n.el.querySelectorAll('[data-ux-id="startup-arguments"] .cb-arg button')]) click(remove, 'argument')
          n.press('startup-arguments-add')
          n.type('startup-arguments-input', '--debug')
          n.press('startup-arguments-commit')
          pick(n, 'model-control', 1)
          pick(n, 'effort-control', 1)
          return shot(n, title)
        }))
      }
    }
    for (const place of ['here', 'machine'] as const) {
      const title = `terminal, ${place}, every row changed`
      cases.push(await caseOf(title, async () => {
        const n = await mount(config('terminal', place))
        if (n.ux('permissions-elevated')) n.press('permissions-elevated')
        if (n.ux('startup-command')) n.type('startup-command', 'top')
        if (n.ux('startup-arguments-add')) {
          n.press('startup-arguments-add')
          n.type('startup-arguments-input', '-d 5')
          n.press('startup-arguments-commit')
        }
        if (n.ux('startup-after-connecting')) n.type('startup-after-connecting', 'source env.sh')
        return shot(n, title)
      }))
    }
    record('window.changed.txt', cases)
  })
})

describe('what an assistant says of a session\'s options', () => {
  it('is what is recorded: the card\'s model, the model control, and the rights of a start', () => {
    const cases: string[] = []
    // An answer that is long (a menu's rows) is written once and named after that.
    const long = new Map<string, number>()
    const once = (value: unknown): unknown => {
      const text = show(value)
      if (text === undefined || text.length < 120) return value
      if (!long.has(text)) long.set(text, long.size + 1)
      return `answer ${long.get(text)}`
    }
    for (const variant of Object.keys(VARIANTS)) {
      for (const place of ['here', 'machine'] as const) {
        const built = buildLaunchSession({ ...config(variant, place), id: 'cfg-1' } as TerminalConfig, { sessionId: 'tab-1' })
        if (!built || built.shellOnly) continue
        const provider = getRendererProvider(built.provider!)
        const control = provider.modelControl as SessionModelControl
        const said: Record<string, unknown> = {}
        const ask = (what: string, run: () => unknown) => {
          try { said[what] = once(run()) } catch (err) { said[what] = `threw a ${(err as Error).constructor.name}` }
        }
        for (const [state, session] of [['not started', { ...built, neverStarted: true }], ['running', { ...built, status: 'idle' }]] as Array<[string, Session]>) {
          ask(`${state}: card`, () => provider.cardModel?.(REGISTRY, session))
          ask(`${state}: current`, () => control.current(REGISTRY, session))
          ask(`${state}: models`, () => control.models(REGISTRY, session).map((x) => `${x.id}|${x.label}|${x.older}|${x.end ?? ''}`))
          ask(`${state}: levels`, () => control.levels(REGISTRY, session).map((x) => `${x.id}|${x.label}`))
          for (const id of ['', 'sonnet', 'gpt-5.5', 'a b']) ask(`${state}: pick model ${id || 'Default'}`, () => control.applyModel(REGISTRY, session, id))
          for (const id of ['', 'low', 'max', 'turbo']) ask(`${state}: pick level ${id || 'Default'}`, () => control.applyLevel(REGISTRY, session, id))
        }
        ask('kept rights', () => provider.restoredRights?.(built))
        ask('conversation rights', () => provider.conversationRights?.(built, false))
        ask('conversation rights of a list', () => provider.conversationRights?.(built, true))
        cases.push(`== ${variant}, ${place}\n${show(said)}`)
      }
    }
    held('texts.txt', `${[...cases, ...[...long.entries()].map(([text, n]) => `## answer ${n}\n${text}`)].join('\n')}\n`)
  })
})
