/**
 * Codex in an app without Claude Code, and rows 1 and 23 (its second half) of
 * docs/wp1/evidence/release-qualification.md section 4, with a REAL Codex CLI
 * (0.153.4 and 0.155.1), a made-up key for each folder and the loopback
 * stand-in model, in the built app. One run of each case per installed Codex
 * given.
 *
 *   - Row 1: an app that was never asked about Codex, the real Codex on its
 *     PATH, starts nothing of it and writes to no Codex folder.
 *   - Codex only: Claude Code switched off, no claude program on the PATH and
 *     no Claude account. A config made in the app starts the real Codex in its
 *     account's own folder and a prompt is answered; no claude process runs and
 *     nothing is put in the run's Claude folder. The switch of the last
 *     assistant that is on refuses (row 1), and a config on this computer's own
 *     sign-in asks at each start: Cancel starts nothing, Start runs Codex in
 *     that folder (row 23). With the pinned Codex, its tool search lists the
 *     canvas tools of the app's own tools server (row 48).
 *     The starts of row 23 are presses of the saved config, which is set to
 *     New conversation each time, so no list of conversations stands between
 *     the question and Codex. A tab's Restart is not one of them: once the app
 *     has read a newer Codex release, its Restart installs that release first.
 *   - Row 1: Codex switched off: its saved config and its restored tab do not
 *     start and say why, and the switch of Claude Code, then the last one on,
 *     refuses.
 *
 * It launches the app and a real CLI, and is skipped unless the run gives both:
 *   CCC_E2E_REAL_CODEX       the installs, `<version>=<absolute path>` joined by `;`;
 *   CCC_E2E_FAKE_MODEL_URL   the loopback stand-in model's base URL, already
 *                            running (tests/integration/codex-plain-stand-in.mjs).
 * .github/workflows/screen-tests.yml gives them on Windows, macOS and Linux.
 * Every folder it reads or writes is inside the run's data dir, and every
 * request of the CLI stays on the machine (a dead proxy for all but loopback).
 * The words it looks for are read from the app's source
 * (helpers/codex-setup-words.ts). What it read is printed as `rows:` lines and
 * kept as annotations of the report.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { HOME_FOLDERS, isolatedHomeDir } from './helpers/isolated-env'
import { clickOrRead } from './helpers/launch-stall'
import {
  CODEX_ACCOUNT, seedCodexAccount, openSession, activeSessionId, terminalRows, terminalText, openAccounts, flipCodex, codexSwitchText,
  savedSettings, savedSessions, relaunchAt, sameFolder, ptyWrite,
} from './helpers/codex-mode'
import {
  DEAD_PROXY, realmOf, ownCodexHome, writeCodexHome, pathFor, cliEnv, signIn, conversationsIn, createConfigFor, fillCodexConfig, quitKeepingSessions,
  readyComposer, ask, installsGiven,
} from './helpers/codex-rows'
import { editorSave, openEditorGroup, openEditorMore, saveEditor } from './helpers/config-editor'
import {
  OWN_ACCOUNT, seedOwnSignIn, claudeFoldersOn, pathWithoutClaude, claudeInShell, processesNow, codexGiven, folderHolds, claudeHeld, keptVersionAnswer,
  exitCodex, closeTab,
} from './helpers/codex-setup'
import {
  unansweredFaults, lastAssistantFaults, codexOnlyFaults, ownSignInFaults, offFaults, unwrapped, isClaudeRun, isCodexRun, toolList, toolListFaults,
  type Given, type LastPress, type Moment, type StartRead, type UnansweredReading,
} from './helpers/codex-setup-judges'
import { setupWords, type SetupWords } from './helpers/codex-setup-words'
import { resumeList, rowPrompt, shortId } from './helpers/codex-row-judges'
import { CODEX_PINNED_CLI_VERSION } from '../../src/main/providers/codex/cli-contract'
import { AGENT_TOOL_ROWS } from '../../src/main/conductor-tools-groups'

const MODEL_URL = (process.env.CCC_E2E_FAKE_MODEL_URL ?? '').trim()
const GIVEN = (process.env.CCC_E2E_REAL_CODEX ?? '').trim()
const INSTALLS = installsGiven(GIVEN)

const KEY_ACCOUNT = 'sk-e2e-fake-key-rows-a-not-real'
const KEY_OWN = 'sk-e2e-fake-key-rows-own-not-real'

function record(line: string): void {
  test.info().annotations.push({ type: 'rows', description: line })
  console.log(`rows: ${line}`)
}

/** The project folder of a case, by the long, linked-through name Codex and the app both record. */
function makeProject(dataDir: string, version: string): string {
  const made = path.join(dataDir, `rows-project-${version}`)
  fs.mkdirSync(made, { recursive: true })
  return fs.realpathSync.native(made)
}

/** Change the seeded settings before the app reads them. */
function editSettings(dataDir: string, change: (settings: Record<string, unknown>) => void): void {
  const settings = savedSettings(dataDir)
  change(settings)
  fs.writeFileSync(path.join(dataDir, 'resources', 'CONFIG', 'settings.json'), JSON.stringify(settings, null, 2))
}

/** A throwaway Codex folder for the stand-in model, signed in with a made-up key. */
function signedInHome(bin: string, dataDir: string, home: string, key: string, project: string): void {
  writeCodexHome(home, { modelUrl: MODEL_URL, project })
  signIn(bin, cliEnv(dataDir, home, bin), key, project)
}

interface Installation { providerId: string; preference: string; discoveryState: string; version?: string; inUse: number }

/** What the app says of each assistant now. */
const installationsOf = (page: Page): Promise<Record<string, Installation>> => page.evaluate(async () => {
  const api = (window as unknown as { electronAPI: { providerAccounts: { snapshot: () => Promise<{ providers: Installation[] } | null> } } }).electronAPI
  const snapshot = await api.providerAccounts.snapshot()
  return Object.fromEntries((snapshot?.providers ?? []).map((p) => [p.providerId, p]))
})

/** Wait until nothing holds an assistant: its switch refuses while something does, with other words. */
const nothingHolds = (page: Page, providerId: string): Promise<void> =>
  expect.poll(async () => (await installationsOf(page))[providerId]?.inUse ?? -1, { timeout: 60_000, message: `something still holds ${providerId}` }).toBe(0)

const look = async (moments: Moment[], when: string): Promise<void> => { moments.push({ when, processes: await processesNow() }) }

const textOf = async (page: Page, testId: string): Promise<string | null> => {
  const found = page.getByTestId(testId)
  return (await found.count()) ? ((await found.first().textContent()) ?? '').trim() : null
}

/** Press the switch of the only assistant that is on, and read what its row then says. */
async function pressLast(page: Page, dataDir: string, providerId: 'claude' | 'codex', words: SetupWords): Promise<LastPress> {
  const name = providerId === 'claude' ? 'Claude Code' : 'Codex'
  await nothingHolds(page, providerId)
  await page.getByTestId(`provider-switch-${providerId}`).click()
  // Whatever the row says, or nothing: the judge reads it.
  await page.getByTestId(`provider-error-${providerId}`).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {})
  const press: LastPress = {
    name,
    error: await textOf(page, `provider-error-${providerId}`),
    switchText: await textOf(page, `provider-switch-text-${providerId}`),
    savedOn: savedSettings(dataDir)[providerId === 'claude' ? 'claudeEnabled' : 'codexEnabled'] !== false,
  }
  record(`row 1, the last assistant on: pressing ${name} off says ${JSON.stringify(press.error)} (the app's words: ${JSON.stringify(words.lastAssistant)}); its switch reads ${String(press.switchText)}, saved ${press.savedOn ? 'on' : 'off'}`)
  return press
}

const folderName = (given: string | null, account: string, own: string): string => (given === null ? 'no folder read'
  : sameFolder(given, account) ? "the account's own folder"
    : sameFolder(given, own) ? "this computer's own folder" : `the folder ${path.basename(given)}`)

const said = (running: readonly Given[], account: string, own: string): string =>
  running.map((p) => `${p.name} ${p.pid} given ${folderName(p.codexHome, account, own)}`).join(', ') || 'none'

/** Type the tools prompt into the tab on screen, and read the listing the stand-in model answers with (null when none came). */
async function listedTools(page: Page, sid: string): Promise<string[] | null> {
  await ptyWrite(page, sid, rowPrompt('TOOLS'))
  await expect.poll(async () => (await terminalRows(page)).some((l) => l.includes(rowPrompt('TOOLS'))), { timeout: 10_000, message: 'the composer never showed the tools prompt' }).toBe(true)
  await page.waitForTimeout(300)
  await ptyWrite(page, sid, '\r')
  await expect.poll(async () => toolList(await terminalText(page)) !== null, { timeout: 60_000 }).toBe(true).catch(() => {})
  return toolList(await terminalText(page))
}

/** The tabs of the Running list, counted once the list has drawn: it draws after the press that selects it. A list that stays empty counts 0. */
async function runningTabs(page: Page): Promise<number> {
  await page.locator('[data-testid="panel-tab-running"]').click()
  await page.locator('.session-card').first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {})
  return page.locator('.session-card').count()
}

/** The row of a saved config. */
const configRow = (page: Page, label: string) => page.getByTestId('saved-tab').locator('[data-testid="config-row"]').filter({ hasText: label })

test.skip(!GIVEN || !MODEL_URL, 'needs CCC_E2E_REAL_CODEX (the installed Codex CLIs) and CCC_E2E_FAKE_MODEL_URL (the loopback stand-in model)')

// With no install given, one case stands for the run, so the report shows it
// skipped rather than nothing at all.
if (!GIVEN) test('Codex without Claude Code, and rows 1 and 23 (no real Codex CLI given)', () => { /* skipped above */ })

for (const { version, bin } of INSTALLS) {
  test.describe(`Codex without Claude Code, and rows 1 and 23, with Codex ${version} (${path.basename(bin)})`, () => {
    let ctx: IsolatedApp | undefined
    test.afterEach(async () => {
      test.setTimeout(120_000)
      const done = ctx
      ctx = undefined
      await closeIsolatedApp(done)
    })

    test('row 1: a Codex never asked about starts nothing and writes to no Codex folder', async () => {
      test.setTimeout(300_000)
      const words = setupWords()
      let accountBefore: string[] = []
      let ownBefore: string[] | null = null
      const holdsOrNull = (dir: string): string[] | null => (fs.existsSync(dir) ? folderHolds(dir) : null)
      ctx = await launchIsolatedApp({
        seedExtra: (dataDir) => {
          seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
          const realm = realmOf(dataDir, CODEX_ACCOUNT.realmId)
          signedInHome(bin, dataDir, realm, KEY_ACCOUNT, makeProject(dataDir, version))
          editSettings(dataDir, (s) => { delete s.codexEnabled; delete s.codexAnswered })
          accountBefore = folderHolds(realm)
          ownBefore = holdsOrNull(ownCodexHome(dataDir))
        },
        env: () => ({ PATH: pathFor(bin), ...DEAD_PROXY }),
      })
      const { page, dataDir } = ctx

      // The start looks for each assistant that is on: once it has, it has passed Codex by.
      await expect.poll(async () => (await installationsOf(page)).claude?.discoveryState ?? 'unchecked', { timeout: 90_000, message: 'the start never looked for an assistant' }).not.toBe('unchecked')
      const moments: Moment[] = []
      await look(moments, 'after the start had looked for its assistants')
      await openAccounts(page)
      const codexSwitch = await textOf(page, 'provider-switch-text-codex')
      await look(moments, 'with the Accounts page open')
      const found = await installationsOf(page)

      const reading: UnansweredReading = {
        installs: INSTALLS.map((i) => i.bin),
        claudeLook: found.claude?.discoveryState ?? null,
        codexLook: found.codex?.discoveryState ?? null,
        codexPreference: found.codex?.preference ?? null,
        codexSwitch,
        moments,
        account: { before: accountBefore, after: folderHolds(realmOf(dataDir, CODEX_ACCOUNT.realmId)) },
        own: { before: ownBefore, after: holdsOrNull(ownCodexHome(dataDir)) },
        keptVersion: keptVersionAnswer(dataDir),
      }
      record(`row 1, never asked, Codex ${version} on PATH on ${process.platform}: the app reads Codex as ${String(reading.codexPreference)}, its look for it ${String(reading.codexLook)} (for Claude Code ${String(reading.claudeLook)}), the Accounts switch ${String(reading.codexSwitch)}; `
        + `processes of Codex: ${moments.map((m) => `${m.processes.filter((p) => isCodexRun(p, reading.installs)).length} of ${m.processes.length} ${m.when}`).join(', ')}; `
        + `the account folder held ${reading.account.before.length} entries before and ${reading.account.after.length} after; the default Codex folder of the run ${reading.own.after === null ? 'is not there' : `holds ${reading.own.after.length} entries`}; `
        + `${reading.keptVersion ? 'a version answer of Codex was kept' : 'no version answer of Codex kept'}`)
      expect(unansweredFaults(reading, words)).toEqual([])
    })

    test("Codex only: a prompt is answered with no Claude Code, and this computer's own sign-in asks at each start", async () => {
      test.setTimeout(600_000)
      const words = setupWords()
      let project = ''
      ctx = await launchIsolatedApp({
        seedExtra: (dataDir) => {
          seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
          seedOwnSignIn(dataDir)
          editSettings(dataDir, (s) => { s.claudeEnabled = false })
          project = makeProject(dataDir, version)
          signedInHome(bin, dataDir, realmOf(dataDir, CODEX_ACCOUNT.realmId), KEY_ACCOUNT, project)
          signedInHome(bin, dataDir, ownCodexHome(dataDir), KEY_OWN, project)
        },
        env: () => ({ PATH: pathWithoutClaude(pathFor(bin)), ...DEAD_PROXY }),
        // The app's own start makes what it makes of a Claude folder: the harness makes none.
        homeFolders: HOME_FOLDERS.filter((f) => f !== '.claude'),
      })
      const { page, dataDir } = ctx
      const accountHome = realmOf(dataDir, CODEX_ACCOUNT.realmId)
      const ownHome = ownCodexHome(dataDir)
      const home = isolatedHomeDir(dataDir)
      const labelOnly = `Rows only ${version}`
      const labelOwn = `Rows own ${version}`
      const moments: Moment[] = []

      // As the app has them now, after its own start.
      const appHas = await ctx.app.evaluate(() => ({ path: process.env.PATH ?? process.env.Path ?? '', shell: process.env.SHELL ?? '', home: process.env.HOME ?? '' }))
      const claudeOnPath = claudeFoldersOn(appHas.path)
      const inShell = claudeInShell(appHas)
      await expect.poll(async () => (await installationsOf(page)).codex?.discoveryState ?? 'unchecked', { timeout: 90_000, message: 'the start never looked for Codex' }).not.toBe('unchecked')
      await look(moments, 'after the start')
      await openAccounts(page)
      const claudeSwitch = await textOf(page, 'provider-switch-text-claude')
      const installed = (await installationsOf(page)).codex
      record(`Codex only, Codex ${version} on ${process.platform} (${path.basename(bin)}): Claude Code ${String(claudeSwitch)}; the app's PATH has ${appHas.path.split(path.delimiter).length} folders, ${claudeOnPath.length} with a claude program${process.platform === 'win32' ? '' : `; the login shell finds ${inShell || 'none'}`}; the app found Codex ${String(installed?.version)}`)

      // Row 1: Codex is the only assistant on.
      const lastCodex = await pressLast(page, dataDir, 'codex', words)

      // A config made in the app, on the app's own account.
      await createConfigFor(page, { label: labelOnly, dir: project, account: CODEX_ACCOUNT, pick: false })
      await openSession(page, labelOnly)
      const sid = await activeSessionId(page)
      record(`first screens of the Codex only session: ${(await readyComposer(page, sid)).screens}`)
      await ask(page, sid, 'A1')
      const running = await codexGiven()
      await look(moments, 'while the session is open')
      await expect.poll(() => conversationsIn(accountHome).some((c) => c.said.some((s) => s.includes(rowPrompt('A1')))), { timeout: 60_000, message: "the account's folder never held the conversation" }).toBe(true)
      const conversations = conversationsIn(accountHome)
      record(`Codex only: ${rowPrompt('A1')} was answered; running: ${said(running, accountHome, ownHome)}; the account folder holds ${conversations.map((c) => `conversation ${shortId(c.id)}`).join(', ')}`)

      // Row 48: the app's own tools server, as the pinned Codex's tool search lists it.
      let toolFaults: string[] = []
      if (version === CODEX_PINNED_CLI_VERSION) {
        const listed = await listedTools(page, sid)
        toolFaults = toolListFaults(listed, AGENT_TOOL_ROWS.canvas)
        record(`row 48, Codex ${version} on ${process.platform}: its tool search for the canvas tools lists ${listed ? `${listed.length} tools: ${listed.join(', ')}` : 'nothing read'}; ${toolFaults.length ? toolFaults.join(' | ') : `all ${AGENT_TOOL_ROWS.canvas.length} canvas tools of the app's server are there`}`)
      }

      // Row 23: a config on this computer's own sign-in.
      const menuRow = await fillCodexConfig(page, { label: labelOwn, dir: project, account: { accountId: OWN_ACCOUNT.accountId, name: words.ownName }, pick: true })
      const stateWord = page.locator('#ce-state-field-account')
      const heldState = (await stateWord.count()) ? ((await stateWord.textContent()) ?? '').trim() : null
      const held = !(await editorSave(page).isEnabled())
      const confirmSwitch = page.getByTestId('account-confirm-switch')
      if (!(await confirmSwitch.isVisible())) await openEditorMore(page)
      await clickOrRead(confirmSwitch, 'config editor: Confirm sign-in', () => expect(confirmSwitch).toBeChecked())
      const openAfterTick = await editorSave(page).isEnabled()
      // Every later start of it opens a new conversation, with no list of the earlier ones to choose from.
      await openEditorGroup(page, 'session')
      const alwaysNew = page.getByTestId('session-new-conversation-switch')
      await clickOrRead(alwaysNew, 'config editor: New conversation each time', () => expect(alwaysNew).toBeChecked())
      await saveEditor(page)
      await openSession(page, labelOwn)
      const ownSid = await activeSessionId(page)
      await readyComposer(page, ownSid)
      await ask(page, ownSid, 'B1')
      const created = { running: await codexGiven(), answered: true }
      record(`row 23: the Account menu's row reads ${JSON.stringify(menuRow)}; before the confirmation Create was ${held ? 'held' : 'open'} (${String(heldState)}), after it ${openAfterTick ? 'open' : 'held'}; the create's ${rowPrompt('B1')} was answered; running: ${said(created.running, accountHome, ownHome)}`)

      /** The Codex programs in this computer's own folder, once they are gone or after a bound. */
      const inOwnGone = async (): Promise<void> => {
        await expect.poll(async () => (await codexGiven()).filter((p) => p.codexHome !== null && sameFolder(p.codexHome, ownHome)).length, { timeout: 30_000 }).toBe(0).catch(() => {})
      }
      await closeTab(page, labelOwn)
      await inOwnGone()

      /** One start, a press of the saved config: what is asked, the answer given, and what then runs. Its tab is closed after. */
      const start = async (how: string, answer: 'Start' | 'Cancel', prompt?: 'B2'): Promise<StartRead> => {
        await page.locator('[data-testid="panel-tab-saved"]').click()
        await expect(configRow(page, labelOwn)).toHaveCount(1)
        await configRow(page, labelOwn).click()
        const dialog = page.getByTestId('launch-ack-confirm')
        const asked = await dialog.waitFor({ state: 'visible', timeout: 30_000 }).then(() => true, () => false)
        const read: StartRead = { how, asked, title: null, account: null, state: null, answer, closed: true, running: [], screen: '', answered: false }
        if (asked) {
          read.title = ((await page.locator('#launch-ack-title').textContent()) ?? '').trim()
          read.account = await textOf(page, 'launch-ack-account')
          read.state = await textOf(page, 'launch-ack-state')
          // The app ignores a press for a moment after a question appears (LAUNCH_ACK_ARM_MS), so a user's press comes after it.
          await page.waitForTimeout(words.askArmMs + 200)
          const button = page.getByTestId(answer === 'Start' ? 'launch-ack-launch' : 'launch-ack-cancel')
          await clickOrRead(button, `the start confirmation: ${answer}`, () => expect(dialog).toHaveCount(0, { timeout: 15_000 }))
          read.closed = (await dialog.count()) === 0
        }
        await openSession(page, labelOwn)
        if (answer === 'Cancel') {
          await expect.poll(async () => unwrapped(await terminalText(page)).includes(unwrapped(words.notConfirmed)), { timeout: 30_000 }).toBe(true).catch(() => {})
          await inOwnGone()
        } else {
          // A session that does not come up is a fault of this start, not the end of the case: the judge reads
          // `answered` and what runs, so the later starts are still read.
          const failed = (error: unknown): boolean => { console.log(`row 23, ${how}: ${String(error)}`); return false }
          const at = await activeSessionId(page)
          const ready = await readyComposer(page, at).then(() => true, failed)
          if (ready && prompt) read.answered = await ask(page, at, prompt).then(() => true, failed)
        }
        read.screen = await terminalText(page)
        read.running = await codexGiven()
        record(`row 23, ${how}: ${asked ? `asked ${JSON.stringify(read.title)}, account ${JSON.stringify(read.account)} (${String(read.state)})` : 'nothing was asked'}; answered ${answer}; running: ${said(read.running, accountHome, ownHome)}`
          + (answer === 'Cancel' ? `; the tab ${unwrapped(read.screen).includes(unwrapped(words.notConfirmed)) ? 'says' : 'does not say'} "${words.notConfirmed}"` : `; ${read.answered ? `${rowPrompt(prompt ?? 'B2')} was answered` : 'no prompt answered'}`))
        await closeTab(page, labelOwn)
        await inOwnGone()
        return read
      }
      const starts = [
        await start('the saved config, pressed', 'Cancel'),
        await start('the saved config, pressed after a cancelled start', 'Start', 'B2'),
        await start('the saved config, pressed after a confirmed start', 'Cancel'),
      ]
      await look(moments, 'at the end')

      const claudeDir = path.join(home, '.claude')
      const claudeFolder = { exists: fs.existsSync(claudeDir), holds: folderHolds(claudeDir) }
      const claude = claudeHeld(dataDir)
      const claudeJson = fs.existsSync(path.join(home, '.claude.json'))
      record(`Codex only: processes of Claude Code: ${moments.map((m) => `${m.processes.filter(isClaudeRun).length} of ${m.processes.length} ${m.when}`).join(', ')}`)
      record(`Codex only: the run's .claude folder ${claudeFolder.exists ? `is there, made by the app, and holds ${claudeFolder.holds.join(', ') || 'nothing'}` : 'is not there'}; ${claudeJson ? 'a .claude.json is there' : 'no .claude.json'}; Claude accounts ${claude.accounts}, Claude account folders ${claude.profiles}`)

      const ownSaid = conversationsIn(ownHome).flatMap((c) => c.said)
      const faults = [
        ...toolFaults,
        ...lastAssistantFaults(lastCodex, words),
        ...codexOnlyFaults({
          claudeOnPath, claudeInShell: inShell, claudeSwitch, claudeSavedOff: savedSettings(dataDir).claudeEnabled === false,
          expectedVersion: version, version: installed?.version ?? null, accountHome, ownHome, running, answered: true, conversations, prompt: rowPrompt('A1'),
          moments, claudeFolder, claudeJson, claudeAccounts: claude.accounts, claudeProfiles: claude.profiles, sameFolder: (a, b) => sameFolder(a, b),
        }),
        ...ownSignInFaults({
          label: labelOwn, menuRow, held, heldState, openAfterTick, created, starts, ownHome, said: ownSaid, prompts: [rowPrompt('B1'), rowPrompt('B2')],
          sameFolder: (a, b) => sameFolder(a, b),
        }, words),
      ]
      expect(faults).toEqual([])
    })

    test('row 1: Codex switched off: its saved config and its restored tab do not start, and the last assistant on stays on', async () => {
      test.setTimeout(600_000)
      const words = setupWords()
      let project = ''
      const appEnv = () => ({ PATH: pathFor(bin), ...DEAD_PROXY })
      ctx = await launchIsolatedApp({
        seedExtra: (dataDir) => {
          seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
          project = makeProject(dataDir, version)
          signedInHome(bin, dataDir, realmOf(dataDir, CODEX_ACCOUNT.realmId), KEY_ACCOUNT, project)
        },
        env: appEnv,
      })
      const dataDir = ctx.dataDir
      let page = ctx.page
      const label = `Rows off ${version}`
      const installs = INSTALLS.map((i) => i.bin)
      const moments: Moment[] = []

      await createConfigFor(page, { label, dir: project, account: CODEX_ACCOUNT, pick: false })
      await openSession(page, label)
      const sid = await activeSessionId(page)
      await readyComposer(page, sid)
      await ask(page, sid, 'A1')
      await exitCodex(page, sid)
      await expect.poll(async () => (await codexGiven()).length, { timeout: 30_000, message: 'the Codex of the closed session is still running' }).toBe(0)

      await openAccounts(page)
      await nothingHolds(page, 'codex')
      await flipCodex(page, 'off')
      await expect.poll(() => savedSettings(dataDir).codexEnabled, { timeout: 15_000, message: 'Codex was not saved off' }).toBe(false)
      await expect(codexSwitchText(page)).not.toHaveText('On', { timeout: 10_000 })
      const switchText = await textOf(page, 'provider-switch-text-codex')
      // Row 1, the other way round: Claude Code is now the only assistant on.
      const lastClaude = await pressLast(page, dataDir, 'claude', words)

      const tagged = async (): Promise<{ tag: string | null; title: string | null }> => {
        await page.locator('[data-testid="panel-tab-saved"]').click()
        await expect(configRow(page, label)).toHaveCount(1)
        const tag = configRow(page, label).getByTestId('config-row-provider-off')
        if (!(await tag.count())) return { tag: null, title: null }
        return { tag: ((await tag.textContent()) ?? '').trim(), title: await tag.getAttribute('title') }
      }
      const atSwitch = await tagged()
      record(`row 1, Codex ${version} switched off (the switch reads ${String(switchText)}): the saved config is tagged ${JSON.stringify(atSwitch.tag)}, hover ${JSON.stringify(atSwitch.title)}`)
      await look(moments, 'after the switch')

      await quitKeepingSessions(ctx.app, page)
      const savedAtQuit = savedSessions(dataDir).some((s) => s.label === label && s.provider === 'codex')
      const again = await relaunchAt(dataDir, 'rows-off-relaunch', appEnv())
      ctx = { app: again.app, page: again.page, dataDir }
      page = again.page
      const prompt = page.getByRole('dialog', { name: /Resume sessions/i })
      await expect(prompt).toBeVisible({ timeout: 30_000 })
      const chip = prompt.getByTestId('resume-chip').filter({ hasText: label }).getByTestId('resume-chip-state')
      const chipState = (await chip.count()) ? ((await chip.textContent()) ?? '').trim() : null
      await prompt.getByRole('button', { name: 'Resume', exact: true }).click()

      await openSession(page, label)
      await expect.poll(async () => unwrapped(await terminalText(page)).includes(unwrapped(words.offTab)), { timeout: 30_000 }).toBe(true).catch(() => {})
      const restored = { screen: await terminalText(page), resumeList: resumeList(await terminalRows(page)) !== null }
      record(`row 1, after a quit and a start: the tab was ${savedAtQuit ? 'saved' : 'not saved'}; the Resume sessions window says ${JSON.stringify(chipState)}; the tab ${unwrapped(restored.screen).includes(unwrapped(words.offTab)) ? 'says' : 'does not say'} "${words.offTab}"`)
      await look(moments, 'with the restored tab open')

      // The saved config, pressed: it cannot start.
      const tabsBefore = await runningTabs(page)
      const shown = await tagged()
      const row = configRow(page, label)
      const idle = (await row.getAttribute('aria-disabled')) === 'true'
      await row.click({ force: true })
      const tabsAfter = await runningTabs(page)
      await look(moments, 'after the saved config was pressed')
      record(`row 1, the saved config after the start: tagged ${JSON.stringify(shown.tag)}, ${idle ? 'not startable' : 'startable'}; pressed, the tabs went from ${tabsBefore} to ${tabsAfter}; processes of Codex: ${moments.map((m) => `${m.processes.filter((p) => isCodexRun(p, installs)).length} of ${m.processes.length} ${m.when}`).join(', ')}`)

      expect([
        ...lastAssistantFaults(lastClaude, words),
        ...offFaults({
          installs, switchText, savedOff: savedSettings(dataDir).codexEnabled === false, atSwitch, savedAtQuit, chipState, restored,
          config: { ...shown, idle, tabsBefore, tabsAfter }, moments,
        }, words),
      ]).toEqual([])
    })
  })
}
