/**
 * The judges of tests/e2e/codex-setup-rows.spec.ts (a setup with Codex and no
 * Claude Code; rows 1, 23 and 48 of the Codex qualification): each passes a
 * reading that is as the row says, and fails each way the row can be broken.
 * With them, what the spec stands on that can run without the app: the words it
 * reads from the source, the account it seeds, the PATH without Claude Code and
 * the stand-in model's answers. The file they serve runs only on a runner;
 * these run everywhere.
 *
 * Writes only inside folders this file makes (its own prefix, directly in the
 * temp folder), removed by that prefix and parent alone.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { basename, delimiter, dirname, join } from 'path'
import { tmpdir } from 'os'
import type { Server } from 'http'
import { checkRegistryInvariants, parseRegistryDoc } from '../../src/shared/providers'
import { AGENT_TOOL_ROWS } from '../../src/main/conductor-tools-groups'
import { createPlainStandIn } from '../integration/codex-plain-stand-in.mjs'
import {
  unansweredFaults, lastAssistantFaults, codexOnlyFaults, ownSignInFaults, offFaults, toolList, toolListFaults, isClaudeRun, isCodexRun, unwrapped,
  type CodexOnlyReading, type LastPress, type Moment, type OffReading, type OwnSignInReading, type ProcessRow, type StartRead, type UnansweredReading,
} from '../e2e/helpers/codex-setup-judges'
import { setupWords } from '../e2e/helpers/codex-setup-words'
import { OWN_ACCOUNT, seedOwnSignIn, claudeFoldersOn, pathWithoutClaude, claudeHeld, folderHolds, keptVersionAnswer } from '../e2e/helpers/codex-setup'
import { seedCleanConfig } from '../e2e/helpers/electron-app'
import { CODEX_ACCOUNT, seedCodexAccount } from '../e2e/helpers/codex-mode'

const PREFIX = 'ccc-test-codex-setup-'
const made: string[] = []
const scratch = (): string => {
  const d = mkdtempSync(join(tmpdir(), PREFIX))
  made.push(d)
  return d
}
afterEach(() => {
  for (const d of made.splice(0)) if (dirname(d) === tmpdir() && basename(d).startsWith(PREFIX)) rmSync(d, { recursive: true, force: true })
})

const words = setupWords()
const row = (name: string, args = name, pid = 7): ProcessRow => ({ pid, name, args })
const quiet: Moment[] = [{ when: 'at the start', processes: [row('electron', '/x/electron /x/main.js')] }]
const same = (a: string, b: string) => a === b

/** Each change of a passing reading must be refused with a sentence that holds `text`. */
function refuses<R>(judge: (r: R) => string[], passing: () => R, cases: Array<[string, (r: R) => void, string]>): void {
  expect(judge(passing())).toEqual([])
  for (const [name, change, text] of cases) {
    const reading = passing()
    change(reading)
    expect(judge(reading).join('\n'), name).toContain(text)
  }
}

describe('the words read from the source', () => {
  it('each is there, and none is empty', () => {
    for (const [name, value] of Object.entries(words)) expect(String(value).length, name).toBeGreaterThan(0)
    expect(Number.isInteger(words.askArmMs) && words.askArmMs > 0).toBe(true)
    expect(words.offTab).toContain(words.offTitle.slice(0, words.offTitle.indexOf('.')))
  })
})

describe('what counts as Claude Code and as Codex running', () => {
  it('Claude Code is its program, its package or a shell told to run it, and no folder or script that only holds the word', () => {
    for (const p of [row('claude'), row('claude.exe'), row('node', 'node /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js'), row('bash', '/bin/bash -lc claude --version'),
      row('cmd.exe', 'cmd /c claude.cmd --version'), row('node', 'node /usr/local/bin/claude'), row('pwsh', 'pwsh -c "C:\\tools\\claude.exe" --version')]) expect(isClaudeRun(p), p.args).toBe(true)
    for (const p of [row('codex'), row('node', 'node /r/scripts/claude-multi-statusline.js'), row('sh', 'cat /home/u/.claude/settings.json'), row('electron', '/x/electron --flag=/a/.claude')]) expect(isClaudeRun(p), p.args).toBe(false)
  })
  it('Codex is its program, its package or one of the installs given', () => {
    const installs = ['/opt/codex-minimum/bin/codex']
    for (const p of [row('codex'), row('codex.exe'), row('node', 'node /p/node_modules/@openai/codex/bin/codex.js'), row('sh', 'sh /opt/codex-minimum/bin/codex --version')]) expect(isCodexRun(p, installs), p.args).toBe(true)
    expect(isCodexRun(row('node', 'node tests/integration/codex-plain-stand-in.mjs url'), installs)).toBe(false)
  })
})

describe('row 1: a Codex never asked about', () => {
  const passing = (): UnansweredReading => ({
    installs: ['/opt/a/codex'], claudeLook: 'missing', codexLook: 'unchecked', codexPreference: 'undecided', codexSwitch: words.notSetUp,
    moments: structuredClone(quiet), account: { before: ['config.toml (1 bytes, x)'], after: ['config.toml (1 bytes, x)'] },
    own: { before: null, after: null }, keptVersion: false,
  })
  it('fails each way Codex can be started or written to, and when nothing was read', () => {
    refuses((r) => unansweredFaults(r, words), passing, [
      ['the start never looked', (r) => { r.claudeLook = 'unchecked' }, 'never looked for any assistant'],
      ['no answer read of the start', (r) => { r.claudeLook = null }, 'never looked for any assistant'],
      ['read as off', (r) => { r.codexPreference = 'off' }, 'not as never asked about'],
      ['looked for Codex', (r) => { r.codexLook = 'found' }, 'looked for a Codex it was never asked about'],
      ['the switch says Off', (r) => { r.codexSwitch = 'Off' }, 'the Codex switch reads "Off"'],
      ['a Codex program', (r) => { r.moments = [{ when: 'now', processes: [row('codex')] }] }, 'a Codex never asked about is running now'],
      ['one of the installs', (r) => { r.moments = [{ when: 'now', processes: [row('sh', 'sh /opt/a/codex')] }] }, 'is running now'],
      ['no moment read', (r) => { r.moments = [] }, 'never read'],
      ['an empty reading', (r) => { r.moments = [{ when: 'now', processes: [] }] }, 'no process at all was read now'],
      ['nothing to compare', (r) => { r.account = { before: [], after: [] } }, 'held nothing before the start'],
      ['a file added', (r) => { r.account.after = [...r.account.after, 'log.txt (1 bytes, y)'] }, 'new or changed log.txt'],
      ['a file changed', (r) => { r.account.after = ['config.toml (2 bytes, z)'] }, 'gone or changed config.toml'],
      ['the default folder made', (r) => { r.own.after = ['auth.json (1 bytes, a)'] }, 'was made, holding auth.json'],
      ['the default folder written', (r) => { r.own = { before: [], after: ['log/'] } }, 'was written to'],
      ['a version kept', (r) => { r.keptVersion = true }, 'kept a version answer'],
    ])
  })
})

describe('row 1: the last assistant on', () => {
  it('fails when the switch says other words, turns off or is saved off', () => {
    const passing = (): LastPress => ({ name: 'Codex', error: words.lastAssistant, switchText: 'On', savedOn: true })
    refuses((r) => lastAssistantFaults(r, words), passing, [
      ['nothing said', (r) => { r.error = null }, 'says null'],
      ['the in-use words', (r) => { r.error = 'Codex is in use (1).' }, 'says "Codex is in use (1)."'],
      ['turned off', (r) => { r.switchText = 'Off' }, 'switch reads Off'],
      ['saved off', (r) => { r.savedOn = false }, 'was saved off'],
    ])
  })
})

describe('a setup with Codex only', () => {
  const passing = (): CodexOnlyReading => ({
    claudeOnPath: [], claudeInShell: '', claudeSwitch: 'Off', claudeSavedOff: true, expectedVersion: '0.155.1', version: '0.155.1',
    accountHome: '/r/realm', ownHome: '/r/home/.codex', running: [{ pid: 9, name: 'codex', codexHome: '/r/realm' }], answered: true,
    conversations: [{ said: ['ROWS-A1'] }], prompt: 'ROWS-A1', moments: structuredClone(quiet),
    claudeFolder: { exists: true, holds: [] }, claudeJson: false, claudeAccounts: 0, claudeProfiles: 0, sameFolder: same,
  })
  it('fails each way Claude Code can be there, and each way Codex did not run in its own folder', () => {
    refuses(codexOnlyFaults, passing, [
      ['claude on the PATH', (r) => { r.claudeOnPath = ['/usr/bin'] }, "a claude program is on the app's PATH (/usr/bin)"],
      ['claude in the shell', (r) => { r.claudeInShell = '/usr/bin/claude' }, 'the login shell finds a claude program'],
      ['the switch on', (r) => { r.claudeSwitch = 'On' }, 'Claude Code is not switched off'],
      ['saved on', (r) => { r.claudeSavedOff = false }, 'saved on'],
      ['another version', (r) => { r.version = null }, 'the app found Codex null'],
      ['nothing running', (r) => { r.running = [] }, "no running Codex was read with the account's own folder"],
      ['the own folder', (r) => { r.running = [{ pid: 9, name: 'codex', codexHome: '/r/realm' }, { pid: 10, name: 'codex', codexHome: '/r/home/.codex' }] }, "was given this computer's own folder"],
      ['a folder not read', (r) => { r.running = [...r.running, { pid: 11, name: 'codex', codexHome: null, unreadable: 'denied' }] }, 'was not read: denied'],
      ['not answered', (r) => { r.answered = false }, 'was not answered'],
      ['no conversation', (r) => { r.conversations = [] }, 'holds 0 conversations'],
      ['another conversation', (r) => { r.conversations = [{ said: ['hello'] }] }, 'does not hold ROWS-A1'],
      ['a claude process', (r) => { r.moments = [{ when: 'later', processes: [row('claude')] }] }, 'Claude Code is running later'],
      ['something in the Claude folder', (r) => { r.claudeFolder.holds = ['settings.json (1 bytes, a)'] }, "the run's .claude folder holds settings.json"],
      ['a .claude.json', (r) => { r.claudeJson = true }, 'a .claude.json was written'],
      ['a Claude account', (r) => { r.claudeAccounts = 1 }, 'holds 1 Claude accounts'],
      ['a Claude account folder', (r) => { r.claudeProfiles = 1 }, 'holds 1 accounts'],
    ])
  })
})

describe("row 23: this computer's own sign-in", () => {
  const own = { pid: 4, name: 'codex', codexHome: '/own' }
  const start = (how: string, answer: 'Start' | 'Cancel'): StartRead => ({
    how, asked: true, title: `${words.askStart} Rows own?`, account: `${words.ownName} (~/.codex)`, state: words.askState, answer, closed: true,
    running: answer === 'Start' ? [{ ...own }] : [{ pid: 5, name: 'codex', codexHome: '/realm' }],
    screen: answer === 'Cancel' ? words.notConfirmed.replace(' be asked', ' be\n  asked') : 'composer', answered: answer === 'Start',
  })
  const passing = (): OwnSignInReading => ({
    label: 'Rows own', menuRow: `${words.ownName} (~/.codex) - ${words.confirmAtStart}`, held: true, heldState: words.confirmState, openAfterTick: true,
    created: { running: [{ ...own }], answered: true },
    starts: [start('first', 'Cancel'), start('second', 'Start'), start('third', 'Cancel')],
    ownHome: '/own', said: ['ROWS-B1', 'ROWS-B2'], prompts: ['ROWS-B1', 'ROWS-B2'], sameFolder: same,
  })
  const at = (r: OwnSignInReading, i: number) => r.starts[i] as StartRead

  it('fails when the sign-in is not confirmed, at the create or at a start', () => {
    refuses((r) => ownSignInFaults(r, words), passing, [
      ['another row picked', (r) => { r.menuRow = 'E2E Codex' }, 'does not name'],
      ['no confirm words', (r) => { r.menuRow = words.ownName }, `does not say "${words.confirmAtStart}"`],
      ['Create open', (r) => { r.held = false }, 'Create was not held'],
      ['held for another reason', (r) => { r.heldState = 'Needs attention' }, 'the editor says Needs attention'],
      ['still held', (r) => { r.openAfterTick = false }, 'stayed held'],
      ['the create in another folder', (r) => { r.created.running = [{ pid: 1, name: 'codex', codexHome: '/realm' }] }, 'did not run Codex'],
      ['a folder not read at the create', (r) => { r.created.running = [{ ...own }, { pid: 2, name: 'codex', codexHome: null }] }, 'the create: the folder of the Codex 2 was not read'],
      ['the create unanswered', (r) => { r.created.answered = false }, 'did not answer its prompt'],
      ['not asked', (r) => { at(r, 0).asked = false }, 'first: no confirmation was asked'],
      ['another title', (r) => { at(r, 1).title = 'Start Rows?' }, 'second: the confirmation is titled "Start Rows?"'],
      ['another account', (r) => { at(r, 2).account = 'E2E Codex' }, 'third: the confirmation does not name'],
      ['another state', (r) => { at(r, 0).state = 'not verified' }, 'says "not verified" of the sign-in'],
      ['the question stayed', (r) => { at(r, 1).closed = false }, 'stayed after Start'],
      ['Cancel started it', (r) => { at(r, 0).running = [{ ...own }] }, 'cancelled, yet Codex 4 runs'],
      ['no word after Cancel', (r) => { at(r, 2).screen = '' }, 'the cancelled tab does not say'],
      ['Start started nothing', (r) => { at(r, 1).running = [] }, 'gone on, yet no Codex runs'],
      ['Start unanswered', (r) => { at(r, 1).answered = false }, 'second: the session did not answer'],
      ['no Cancel', (r) => { r.starts = [start('a', 'Start'), start('b', 'Start')] }, 'no start was cancelled'],
      ['no Start', (r) => { r.starts = [start('a', 'Cancel')] }, 'no start was gone on with'],
      ['asking again not read', (r) => { r.starts = [start('a', 'Cancel'), start('b', 'Start')] }, 'asking again is not proven'],
      ['no prompt', (r) => { r.prompts = [] }, 'no prompt was typed'],
      ['the conversation elsewhere', (r) => { r.said = ['ROWS-B1'] }, 'no conversation with ROWS-B2'],
    ])
  })
})

describe('row 1: Codex switched off', () => {
  const shown = () => ({ tag: words.offTag, title: words.offTitle })
  const passing = (): OffReading => ({
    installs: ['/opt/a/codex'], switchText: 'Off', savedOff: true, atSwitch: shown(), savedAtQuit: true, chipState: words.offTag,
    restored: { screen: words.offTab.replace('Settings, ', 'Settings,\n'), resumeList: false },
    config: { ...shown(), idle: true, tabsBefore: 1, tabsAfter: 1 }, moments: structuredClone(quiet),
  })
  it('fails each way a config or a restored tab can still start, or say other words', () => {
    refuses((r) => offFaults(r, words), passing, [
      ['still on', (r) => { r.switchText = 'On' }, 'Codex is not off after its switch'],
      ['saved on', (r) => { r.savedOff = false }, 'saved on'],
      ['no tag', (r) => { r.atSwitch.tag = null }, 'tagged null after the switch'],
      ['another hover', (r) => { r.config.title = 'off' }, "hover says \"off\" after the relaunch"],
      ['the tab not saved', (r) => { r.savedAtQuit = false }, 'did not save the Codex tab'],
      ['no word in the resume window', (r) => { r.chipState = null }, 'the Resume sessions window says null'],
      ['the tab silent', (r) => { r.restored.screen = 'Not started.' }, 'the restored tab does not say'],
      ['something started', (r) => { r.restored.resumeList = true }, 'drew the resume list'],
      ['the config can start', (r) => { r.config.idle = false }, 'not read as one that cannot start'],
      ['a tab opened', (r) => { r.config.tabsAfter = 2 }, 'changed the tabs from 1 to 2'],
      ['a Codex running', (r) => { r.moments = [{ when: 'after the press', processes: [row('codex.exe')] }] }, 'is running after the press'],
    ])
  })
})

describe("row 48: the tools Codex's tool search lists", () => {
  const wanted = AGENT_TOOL_ROWS.canvas
  const listing = (ns: string, names: readonly string[]) => `\u2022 listed: ${names.map((n) => `${ns}/${n}`).join(' ; ')} ; end`
  it('reads the last listing off a wrapped screen', () => {
    const screen = `\u2022 listed: a/b ; end\n  ROWS-TOOLS\n${listing('mcp__conductor', ['canvas_render', 'canvas_complete']).replace('render', 'ren\n  der')}`
    expect(toolList(screen)).toEqual(['mcp__conductor/canvas_render', 'mcp__conductor/canvas_complete'])
    expect(toolList('no listing here')).toBeNull()
    expect(unwrapped(' a \n b ')).toBe('ab')
  })
  it("fails a listing that lacks one of the app's tools, or holds it under another server", () => {
    expect(wanted.length).toBeGreaterThan(3)
    expect(toolListFaults(toolList(listing('mcp__conductor', wanted)), wanted)).toEqual([])
    expect(toolListFaults(toolList(listing('mcp__conductor__', wanted)), wanted)).toEqual([])
    expect(toolListFaults(toolList(listing('mcp__conductor', wanted.slice(1))), wanted).join()).toContain(`lacks ${wanted[0]}`)
    expect(toolListFaults(toolList(listing('mcp__other', wanted)), wanted).join()).toContain(`lacks ${wanted.join(', ')}`)
    expect(toolListFaults(null, wanted)).toEqual(["row 48: no listing of Codex's tool search was read"])
    expect(toolListFaults([], [])).toEqual(['row 48: no tool was looked for'])
  })
})

describe('what the setup spec seeds and reads', () => {
  it("adds this computer's own sign-in to the seeded registry as one the app keeps", () => {
    const dataDir = scratch()
    seedCleanConfig(dataDir)
    seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
    seedOwnSignIn(dataDir)
    const read = parseRegistryDoc(JSON.parse(readFileSync(join(dataDir, 'resources', 'providers', 'registry.json'), 'utf8')))
    if (!read.ok) throw new Error(JSON.stringify(read))
    expect(checkRegistryInvariants(read.doc)).toEqual([])
    expect(read.doc.accounts.map((a) => [a.id, a.identityAssurance])).toEqual([[CODEX_ACCOUNT.accountId, 'user-asserted'], [OWN_ACCOUNT.accountId, 'realm-only']])
    expect(read.doc.realms.find((r) => r.id === OWN_ACCOUNT.realmId)?.ownership).toBe('external-default')
    expect(claudeHeld(dataDir)).toEqual({ accounts: 0, profiles: 0 })
    expect(keptVersionAnswer(dataDir)).toBe(false)
  })

  it('takes every folder that holds a claude program off the PATH, and no other', () => {
    const d = scratch()
    const [clean, withClaude] = [join(d, 'clean'), join(d, 'with')]
    mkdirSync(clean)
    mkdirSync(withClaude)
    writeFileSync(join(withClaude, process.platform === 'win32' ? 'claude.cmd' : 'claude'), '')
    const path = [withClaude, clean].join(delimiter)
    expect(claudeFoldersOn(path)).toEqual([withClaude])
    expect(pathWithoutClaude(path)).toBe(clean)
  })

  it('reads a folder as a line for each file, so that any write shows', () => {
    const d = scratch()
    expect(folderHolds(join(d, 'not there'))).toEqual([])
    mkdirSync(join(d, 'log'))
    writeFileSync(join(d, 'log', 'a.txt'), 'one')
    const before = folderHolds(d)
    expect(before).toHaveLength(2)
    expect(before[0]).toBe('log/')
    writeFileSync(join(d, 'log', 'a.txt'), 'two')
    expect(folderHolds(d)).not.toEqual(before)
    expect(existsSync(join(d, 'log', 'a.txt'))).toBe(true)
  })
})

describe('the stand-in model, for the tools prompt and the two accounts', () => {
  let server: Server | null = null
  afterEach(async () => {
    const s = server
    server = null
    if (s) await new Promise<void>((done) => { s.close(() => done()); s.closeAllConnections() })
  })
  const listen = async (): Promise<string> => {
    server = createPlainStandIn() as Server
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', () => done()))
    return `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/responses`
  }
  const user = (text: string) => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] })
  const post = async (url: string, body: Record<string, unknown>) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'm', ...body }) })
  const item = async (res: Response): Promise<Record<string, unknown>> => {
    const done = (await res.text()).split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)) as { type: string; item?: Record<string, unknown> })
    return done.find((e) => e.type === 'response.output_item.done')!.item!
  }

  it("asks the CLI's tool search first, then names what it found", async () => {
    const url = await listen()
    const search = await item(await post(url, { input: [user('ROWS-TOOLS')], tools: [{ type: 'tool_search' }] }))
    expect(search).toMatchObject({ type: 'tool_search_call', execution: 'client', arguments: { query: 'canvas' } })
    const found = { type: 'tool_search_output', tools: [{ type: 'namespace', name: 'mcp__conductor', tools: AGENT_TOOL_ROWS.canvas.map((name) => ({ type: 'function', name })) }] }
    const said = await item(await post(url, { input: [user('ROWS-TOOLS'), search, found], tools: [{ type: 'tool_search' }] }))
    const text = (said.content as Array<{ text: string }>)[0].text
    expect(toolListFaults(toolList(text), AGENT_TOOL_ROWS.canvas)).toEqual([])
    const none = await item(await post(url, { input: [user('ROWS-TOOLS')], tools: [] }))
    expect(JSON.stringify(none)).toContain('no tool search was offered')
  })

  it("sends each account's answers that account's own allowance, and no other answer any", async () => {
    const url = await listen()
    const read = async (tag: string) => {
      const res = await post(url, { input: [user(`ROWS-${tag}`)] })
      await res.text()
      return [res.headers.get('x-codex-primary-used-percent'), res.headers.get('x-codex-secondary-used-percent'), res.headers.get('x-codex-primary-window-minutes'), res.headers.get('x-codex-secondary-window-minutes')]
    }
    expect(await read('A1')).toEqual(['11', '31', '300', '10080'])
    expect(await read('A2')).toEqual(['11', '31', '300', '10080'])
    expect(await read('B1')).toEqual(['22', '42', '300', '10080'])
    expect(await read('OWN')).toEqual([null, null, null, null])
  })
})
