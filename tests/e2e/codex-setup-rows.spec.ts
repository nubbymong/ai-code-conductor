/**
 * Codex in an app without Claude Code, and rows 1 and 23 (its second half) of
 * docs/wp1/evidence/release-qualification.md section 4, with a REAL Codex CLI
 * (0.153.4 and 0.155.1), a made-up key for each folder and the loopback
 * stand-in model, in the built app. One run of each case per installed Codex
 * given.
 *
 *   - Row 1: an app that was never asked about Codex, with a recording wrapper
 *     in front of the real Codex on its PATH, calls it not once, starts no
 *     process of it and writes to no Codex folder. It is watched for 45 s from
 *     its start, its processes read about every second.
 *   - Codex only: Claude Code switched off, no claude program on the PATH and
 *     no Claude account. A config made in the app starts the real Codex in its
 *     account's own folder and a prompt is answered; no claude process runs and
 *     nothing is put in the run's Claude folder. The switch of the last
 *     assistant that is on refuses (row 1), and a config on this computer's own
 *     sign-in asks at each start: Cancel starts nothing, Start runs Codex in
 *     that folder (row 23). With the pinned Codex, its tool search lists the
 *     canvas tools and the in-app browser tool of the app's own tools server
 *     (row 48).
 *     The starts of row 23 are presses of the saved config (set to New
 *     conversation each time, so no list of conversations stands between the
 *     question and Codex), Restart on a cancelled tab, and the tab restored
 *     after a quit and a start. The app reads Codex's newest release 30 s
 *     after its start; where the Restart warning then names an update, its
 *     install step fails where no npm stands beside Codex, and the toast's
 *     menu offers Restart without update, which is taken as a user would.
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
  savedSettings, savedSessions, relaunchAt, sameFolder, ptyWrite, runCodexOnce,
} from './helpers/codex-mode'
import {
  DEAD_PROXY, realmOf, ownCodexHome, writeCodexHome, pathFor, cliEnv, signIn, conversationsIn, createConfigFor, fillCodexConfig, quitKeepingSessions,
  readyComposer, ask, installsGiven,
} from './helpers/codex-rows'
import { editorSave, openEditorGroup, openEditorMore, saveEditor } from './helpers/config-editor'
import {
  OWN_ACCOUNT, seedOwnSignIn, claudeFoldersOn, pathWithoutClaude, claudeInShell, codexFound, wrapCodex, watchProcesses, processesNow, codexGiven,
  folderHolds, claudeHeld, keptVersionAnswer, exitCodex, closeTab,
} from './helpers/codex-setup'
import {
  unansweredFaults, lastAssistantFaults, codexOnlyFaults, ownSignInFaults, offFaults, unwrapped, isAppCheck, isClaudeRun, isCodexRun, toolList, toolListFaults,
  longestUnread, BROWSER_TOOLS, CODEX_ONLY_MOMENTS, LONG_WATCH_MS, OFF_MOMENTS, OWN_STARTS, UNASKED_MOMENTS,
  type Given, type LastPress, type Moment, type StartRead, type UnansweredReading,
} from './helpers/codex-setup-judges'
import { setupWords, type SetupWords } from './helpers/codex-setup-words'
import { resumeList, rowPrompt, shortId } from './helpers/codex-row-judges'
import { CODEX_PINNED_CLI_VERSION } from '../../src/main/providers/codex/cli-contract'
import { AGENT_TOOL_ROWS } from '../../src/main/conductor-tools-groups'
import { RESTART_WORDS } from '../../src/renderer/lib/restartControl'

const MODEL_URL = (process.env.CCC_E2E_FAKE_MODEL_URL ?? '').trim()
const GIVEN = (process.env.CCC_E2E_REAL_CODEX ?? '').trim()
const INSTALLS = installsGiven(GIVEN)

const KEY_ACCOUNT = 'sk-e2e-fake-key-rows-a-not-real'
const KEY_OWN = 'sk-e2e-fake-key-rows-own-not-real'

/** How long the Codex programs are read after a cancelled start (at once, then again and again). */
const CANCEL_READ_MS = 5_000
/** The app reads Codex's newest release 30 s after its start: a Restart pressed this long after it meets what that reading found. */
const RELEASE_READ_BY_MS = 40_000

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

const look = async (moments: Moment[], when: string, from?: number): Promise<void> => {
  const at = from === undefined ? undefined : Date.now() - from
  moments.push({ when, at, processes: await processesNow() })
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

const textOf = async (page: Page, testId: string): Promise<string | null> => {
  const found = page.getByTestId(testId)
  return (await found.count()) ? ((await found.first().textContent()) ?? '').trim() : null
}

/** Whether the saved settings hold an assistant on. */
const savedOn = (dataDir: string, providerId: 'claude' | 'codex'): boolean =>
  savedSettings(dataDir)[providerId === 'claude' ? 'claudeEnabled' : 'codexEnabled'] !== false

/**
 * Read the Codex programs until the app's own checks after a start are over: it has looked for Codex, and none has run
 * for a few seconds. Every one of them is kept for the judge, which takes none but those checks.
 */
async function readCodexChecks(page: Page): Promise<{ seen: Given[]; left: Given[]; reads: number }> {
  const seen = new Map<number, Given>()
  const until = Date.now() + 90_000
  let [quietFrom, looked, reads] = [Date.now(), false, 0]
  let left: Given[] = []
  do {
    looked ||= ((await installationsOf(page)).codex?.discoveryState ?? 'unchecked') !== 'unchecked'
    left = await codexGiven()
    reads++
    for (const p of left) seen.set(p.pid, p)
    if (left.length || !looked) quietFrom = Date.now()
    await page.waitForTimeout(200)
  } while (Date.now() - quietFrom < 3_000 && Date.now() < until)
  expect(looked, 'the start never looked for Codex').toBe(true)
  return { seen: [...seen.values()], left, reads }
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
    savedOn: savedOn(dataDir, providerId),
    // Read once more when the case ends.
    savedOnAtEnd: null,
  }
  record(`row 1, the last assistant on: pressing ${name} off says ${JSON.stringify(press.error)} (the app's words: ${JSON.stringify(words.lastAssistant)}); its switch reads ${String(press.switchText)}, saved ${press.savedOn ? 'on' : 'off'}`)
  return press
}

const folderName = (given: string | null, account: string, own: string): string => (given === null ? 'no folder read'
  : sameFolder(given, account) ? "the account's own folder"
    : sameFolder(given, own) ? "this computer's own folder" : `the folder ${path.basename(given)}`)

const said = (running: readonly Given[], account: string, own: string): string =>
  running.map((p) => `${p.name} ${p.pid} given ${folderName(p.codexHome, account, own)}`).join(', ') || 'none'

/** Type the tools prompt into the tab on screen, and read the two listings the stand-in model answers with (null for one that did not come). */
async function listedTools(page: Page, sid: string): Promise<{ canvas: string[] | null; browser: string[] | null }> {
  await ptyWrite(page, sid, rowPrompt('TOOLS'))
  await expect.poll(async () => (await terminalRows(page)).some((l) => l.includes(rowPrompt('TOOLS'))), { timeout: 10_000, message: 'the composer never showed the tools prompt' }).toBe(true)
  await page.waitForTimeout(300)
  await ptyWrite(page, sid, '\r')
  const read = async () => {
    const text = await terminalText(page)
    return { canvas: toolList(text, 'canvas'), browser: toolList(text, 'browser') }
  }
  await expect.poll(async () => Object.values(await read()).every((l) => l !== null), { timeout: 60_000 }).toBe(true).catch(() => {})
  return read()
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
      let wrapper: ReturnType<typeof wrapCodex> | undefined
      let proven = false
      let calledBefore = 0
      let startedAt = 0
      let watch: ReturnType<typeof watchProcesses> | undefined
      try {
        ctx = await launchIsolatedApp({
          seedExtra: (dataDir) => {
            seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
            const realm = realmOf(dataDir, CODEX_ACCOUNT.realmId)
            signedInHome(bin, dataDir, realm, KEY_ACCOUNT, makeProject(dataDir, version))
            editSettings(dataDir, (s) => { delete s.codexEnabled; delete s.codexAnswered })
            // A recording wrapper in front of the real Codex, called once before the start with a folder of its own,
            // so that a record that stays empty after it means no call.
            wrapper = wrapCodex(dataDir, bin)
            const scratch = path.join(wrapper.folder, 'home')
            fs.mkdirSync(scratch)
            const run = runCodexOnce(wrapper.program, ['--version'], { env: cliEnv(dataDir, scratch, bin), timeoutMs: 90_000 })
            calledBefore = wrapper.calls()?.length ?? 0
            proven = run.status === 0 && String(run.stdout).includes(version) && calledBefore === 1
            accountBefore = folderHolds(realm)
            ownBefore = holdsOrNull(ownCodexHome(dataDir))
          },
          env: () => {
            // The app starts with this environment: the processes are read from here on.
            startedAt = Date.now()
            watch = watchProcesses(startedAt)
            return { PATH: [wrapper!.folder, pathFor(bin)].join(path.delimiter), ...DEAD_PROXY }
          },
        })
        const { page, dataDir } = ctx
        const moments = watch!.moments
        const appHas = await ctx.app.evaluate(() => ({ path: process.env.PATH ?? process.env.Path ?? '', shell: process.env.SHELL ?? '', home: process.env.HOME ?? '' }))

        // The start looks for each assistant that is on: once it has, it has passed Codex by.
        await expect.poll(async () => (await installationsOf(page)).claude?.discoveryState ?? 'unchecked', { timeout: 90_000, message: 'the start never looked for an assistant' }).not.toBe('unchecked')
        await look(moments, UNASKED_MOMENTS[0], startedAt)
        await openAccounts(page)
        await look(moments, UNASKED_MOMENTS[1], startedAt)
        // The app has later work of its own (its first reading of a release is 30 s after its start): read past it.
        const left = LONG_WATCH_MS - (Date.now() - startedAt)
        if (left > 0) await page.waitForTimeout(left + 200)
        await watch!.stop()
        const watchedMs = Date.now() - startedAt
        await look(moments, UNASKED_MOMENTS[2], startedAt)

        const found = await installationsOf(page)
        const reading: UnansweredReading = {
          installs: [...INSTALLS.map((i) => i.bin), wrapper!.program],
          claudeLook: found.claude?.discoveryState ?? null,
          codexLook: found.codex?.discoveryState ?? null,
          codexPreference: found.codex?.preference ?? null,
          codexSwitch: await textOf(page, 'provider-switch-text-codex'),
          moments,
          account: { before: accountBefore, after: folderHolds(realmOf(dataDir, CODEX_ACCOUNT.realmId)) },
          own: { before: ownBefore, after: holdsOrNull(ownCodexHome(dataDir)) },
          keptVersion: keptVersionAnswer(dataDir),
          watchedMs,
          wrapper: { path: wrapper!.program, found: codexFound(appHas), proven, calls: wrapper!.calls()?.slice(calledBefore) ?? null },
          sameFolder: (a, b) => sameFolder(a, b),
        }
        const ofCodex = moments.map((m) => m.processes.filter((p) => isCodexRun(p, reading.installs)).length)
        const read = moments.map((m) => m.processes.length)
        record(`row 1, never asked, Codex ${version} on PATH on ${process.platform}: watched ${seconds(watchedMs)} from the app's start (the long watch, past the release read, made with both versions), `
          + `${moments.length} readings of the processes, the longest time without one ${seconds(longestUnread(moments, watchedMs))}; `
          + `the most processes of Codex in one reading ${Math.max(...ofCodex)}, of ${Math.min(...read)} to ${Math.max(...read)} processes read; `
          + `the recording wrapper in front of it (a look on the app's PATH finds ${sameFolder(reading.wrapper.found, wrapper!.program) ? 'the wrapper' : reading.wrapper.found || 'nothing'}; ${proven ? 'seen to record and run Codex before the start' : 'not proven before the start'}) `
          + `${reading.wrapper.calls === null ? 'has a record that could not be read' : `recorded this many calls: ${reading.wrapper.calls.length}`}`)
        record(`row 1, never asked, at the end: the app reads Codex as ${String(reading.codexPreference)}, its look for it ${String(reading.codexLook)} (for Claude Code ${String(reading.claudeLook)}), the Accounts switch ${String(reading.codexSwitch)}; `
          + `the account folder held ${reading.account.before.length} entries before and ${reading.account.after.length} after; the default Codex folder of the run ${reading.own.after === null ? 'is not there' : `holds ${reading.own.after.length} entries`}; `
          + `${reading.keptVersion ? 'a version answer of Codex was kept' : 'no version answer of Codex kept'}`)
        expect(unansweredFaults(reading, words)).toEqual([])
      } finally {
        await watch?.stop()
      }
    })

    test("Codex only: a prompt is answered with no Claude Code, and this computer's own sign-in asks at each start", async () => {
      test.setTimeout(900_000)
      const words = setupWords()
      let project = ''
      let startedAt = 0
      const appEnv = () => ({ PATH: pathWithoutClaude(pathFor(bin)), ...DEAD_PROXY })
      // The app's own start makes what it makes of a Claude folder: the harness makes none, at either start.
      const homeFolders = HOME_FOLDERS.filter((f) => f !== '.claude')
      ctx = await launchIsolatedApp({
        seedExtra: (dataDir) => {
          seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
          seedOwnSignIn(dataDir)
          editSettings(dataDir, (s) => { s.claudeEnabled = false })
          project = makeProject(dataDir, version)
          signedInHome(bin, dataDir, realmOf(dataDir, CODEX_ACCOUNT.realmId), KEY_ACCOUNT, project)
          signedInHome(bin, dataDir, ownCodexHome(dataDir), KEY_OWN, project)
        },
        env: () => { startedAt = Date.now(); return appEnv() },
        homeFolders,
      })
      const dataDir = ctx.dataDir
      let page = ctx.page
      const accountHome = realmOf(dataDir, CODEX_ACCOUNT.realmId)
      const ownHome = ownCodexHome(dataDir)
      const home = isolatedHomeDir(dataDir)
      const labelOnly = `Rows only ${version}`
      const labelOwn = `Rows own ${version}`
      const moments: Moment[] = []

      record("limit: the Codex accounts and their sign-ins are seeded into the run's files (a made-up key for each folder), and the default account is used without being picked: the app's setup screens are not taken")
      record('limit: the app is the unpackaged build in out/, not a packaged installer')
      record("limit: this computer's own sign-in is .codex in the run's home, not a CODEX_HOME given to the app, and its account is seeded as one an earlier version added")

      // As the app has them now, after its own start.
      const appHas = await ctx.app.evaluate(() => ({ path: process.env.PATH ?? process.env.Path ?? '', shell: process.env.SHELL ?? '', home: process.env.HOME ?? '' }))
      const pathFolders = appHas.path.split(path.delimiter).filter(Boolean).length
      const claudeOnPath = claudeFoldersOn(appHas.path)
      const inShell = claudeInShell(appHas)
      await expect.poll(async () => (await installationsOf(page)).codex?.discoveryState ?? 'unchecked', { timeout: 90_000, message: 'the start never looked for Codex' }).not.toBe('unchecked')
      await look(moments, CODEX_ONLY_MOMENTS[0])
      await openAccounts(page)
      const claudeSwitch = await textOf(page, 'provider-switch-text-claude')
      const installed = (await installationsOf(page)).codex
      record(`Codex only, Codex ${version} on ${process.platform} (${path.basename(bin)}): Claude Code ${String(claudeSwitch)}; the app's PATH has ${pathFolders} folders, ${claudeOnPath.length} with a claude program${process.platform === 'win32' ? '' : `; the login shell finds ${inShell || 'none'}`}; the app found Codex ${String(installed?.version)}`)

      // Row 1: Codex is the only assistant on.
      const lastCodex = await pressLast(page, dataDir, 'codex', words)

      // A config made in the app, on the app's own account.
      await createConfigFor(page, { label: labelOnly, dir: project, account: CODEX_ACCOUNT, pick: false })
      await openSession(page, labelOnly)
      const sid = await activeSessionId(page)
      record(`first screens of the Codex only session: ${(await readyComposer(page, sid)).screens}`)
      await ask(page, sid, 'A1')
      const running = await codexGiven()
      await look(moments, CODEX_ONLY_MOMENTS[1])
      await expect.poll(() => conversationsIn(accountHome).some((c) => c.said.some((s) => s.includes(rowPrompt('A1')))), { timeout: 60_000, message: "the account's folder never held the conversation" }).toBe(true)
      const conversations = conversationsIn(accountHome)
      record(`Codex only: ${rowPrompt('A1')} was answered; running: ${said(running, accountHome, ownHome)}; the account folder holds ${conversations.map((c) => `conversation ${shortId(c.id)}`).join(', ')}`)

      // Row 48: the app's own tools server, as the pinned Codex's tool search lists it.
      let toolFaults: string[] = []
      if (version === CODEX_PINNED_CLI_VERSION) {
        const listed = await listedTools(page, sid)
        const wanted = [['canvas', AGENT_TOOL_ROWS.canvas], ['browser', BROWSER_TOOLS]] as const
        for (const [query, tools] of wanted) {
          const faults48 = toolListFaults(listed[query], tools, query)
          toolFaults.push(...faults48)
          record(`row 48, Codex ${version} on ${process.platform}: its tool search for ${query} lists ${listed[query] ? `${listed[query]!.length} tools: ${listed[query]!.join(', ')}` : 'nothing read'}; ${faults48.length ? faults48.join(' | ') : `it holds ${tools.join(', ')} of the app's server`}`)
        }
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

      /** The Codex programs in this computer's own folder, once they are gone or after a bound. Never read after a Cancel. */
      const inOwnGone = async (): Promise<void> => {
        await expect.poll(async () => (await codexGiven()).filter((p) => p.codexHome !== null && sameFolder(p.codexHome, ownHome)).length, { timeout: 30_000 }).toBe(0).catch(() => {})
      }
      await closeTab(page, labelOwn)
      await inOwnGone()

      interface Start {
        /** Ask for the start, as a person does. What it answers says which way was taken. */
        press: () => Promise<string>
        prompt?: 'B2' | 'B3'
        /** Leave the tab open for the next start. */
        keep?: boolean
        /** Read while the question is up. */
        whileAsked?: () => Promise<void>
      }

      /** One start of the config: what is asked, the answer given, and what then runs. */
      const start = async (how: string, answer: 'Start' | 'Cancel', o: Start): Promise<StartRead> => {
        const before = (await codexGiven()).map((p) => p.pid)
        const way = await o.press()
        const dialog = page.getByTestId('launch-ack-confirm')
        const asked = await dialog.waitFor({ state: 'visible', timeout: 30_000 }).then(() => true, () => false)
        const read: StartRead = { how, asked, title: null, account: null, state: null, answer, closed: true, before, whileAsked: null, running: [], reads: 0, screen: '', answered: false }
        if (asked) {
          read.title = ((await page.locator('#launch-ack-title').textContent()) ?? '').trim()
          read.account = await textOf(page, 'launch-ack-account')
          read.state = await textOf(page, 'launch-ack-state')
          read.whileAsked = await codexGiven()
          await o.whileAsked?.()
          // The app ignores a press for a moment after a question appears (LAUNCH_ACK_ARM_MS), so a user's press comes after it.
          await page.waitForTimeout(words.askArmMs + 200)
          const button = page.getByTestId(answer === 'Start' ? 'launch-ack-launch' : 'launch-ack-cancel')
          await clickOrRead(button, `the start confirmation: ${answer}`, () => expect(dialog).toHaveCount(0, { timeout: 15_000 }))
          read.closed = (await dialog.count()) === 0
        }
        let readFor = 0
        if (answer === 'Cancel') {
          // Read at once, and for a few seconds more, without waiting for anything to go.
          const seen = new Map<number, Given>()
          const from = Date.now()
          do {
            for (const p of await codexGiven()) seen.set(p.pid, p)
            read.reads++
          } while (Date.now() - from < CANCEL_READ_MS || read.reads < 3)
          readFor = Date.now() - from
          read.running = [...seen.values()]
          await openSession(page, labelOwn)
          await expect.poll(async () => unwrapped(await terminalText(page)).includes(unwrapped(words.notConfirmed)), { timeout: 30_000 }).toBe(true).catch(() => {})
        } else {
          // A session that does not come up is a fault of this start, not the end of the case: the judge reads
          // `answered` and what runs, so the later starts are still read.
          const failed = (error: unknown): boolean => { console.log(`row 23, ${how}: ${String(error)}`); return false }
          await openSession(page, labelOwn)
          const at = await activeSessionId(page)
          const ready = await readyComposer(page, at).then(() => true, failed)
          if (ready && o.prompt) read.answered = await ask(page, at, o.prompt).then(() => true, failed)
          read.running = await codexGiven()
          read.reads = 1
        }
        read.screen = await terminalText(page)
        const fresh = (programs: readonly Given[]): Given[] => programs.filter((p) => !before.includes(p.pid))
        record(`row 23, ${how}: ${way ? `${way}; ` : ''}`
          + (asked ? `asked ${JSON.stringify(read.title)}, account ${JSON.stringify(read.account)} (${String(read.state)}), with ${fresh(read.whileAsked ?? []).length} new Codex programs in one reading while the question was up` : 'nothing was asked')
          + `; answered ${answer}; `
          + (answer === 'Cancel'
            ? `new Codex programs in ${read.reads} readings over ${seconds(readFor)} after it: ${said(fresh(read.running), accountHome, ownHome)}; the tab ${unwrapped(read.screen).includes(unwrapped(words.notConfirmed)) ? 'says' : 'does not say'} "${words.notConfirmed}"`
            : `new Codex programs: ${said(fresh(read.running), accountHome, ownHome)}; ${read.answered ? `${rowPrompt(o.prompt ?? '')} was answered` : 'no prompt answered'}`))
        if (!o.keep) {
          await closeTab(page, labelOwn)
          await inOwnGone()
        }
        return read
      }

      /** A press of the saved config. */
      const pressConfig = async (): Promise<string> => {
        await page.locator('[data-testid="panel-tab-saved"]').click()
        await expect(configRow(page, labelOwn)).toHaveCount(1)
        await configRow(page, labelOwn).click()
        return ''
      }

      /** Restart on the tab, as a person presses it. */
      const pressRestart = async (): Promise<string> => {
        const left = RELEASE_READ_BY_MS - (Date.now() - startedAt)
        if (left > 0) await page.waitForTimeout(left)
        const latest = await page.evaluate(async () => {
          const api = (window as unknown as { electronAPI: { programUpdate: { reading: () => Promise<{ latest?: Record<string, string> } | null> } } }).electronAPI
          return (await api.programUpdate.reading())?.latest?.codex ?? null
        })
        await openSession(page, labelOwn)
        await page.getByTestId('strip-restart').click()
        const warning = page.getByTestId('restart-warning')
        await expect(warning).toBeVisible({ timeout: 10_000 })
        const update = await textOf(page, 'restart-chip-update')
        await warning.getByTestId('restart-warning-restart').click()
        const read = latest ? `the app had read Codex ${latest} as the newest release` : 'the app had read no release of Codex'
        if (!update) return `${read}; the warning named no update, so its Restart was pressed`
        const failed = page.getByTestId('tab-toast-text').filter({ hasText: RESTART_WORDS.updateFailed })
        await expect(failed.or(page.getByTestId('launch-ack-confirm')).first()).toBeVisible({ timeout: 120_000 }).catch(() => {})
        if (!(await failed.count())) return `${read}; the warning named the update ${update}: its Restart was pressed, and no "${RESTART_WORDS.updateFailed}" was said`
        const why = await textOf(page, 'tab-toast-hint')
        await page.getByTestId('tab-toast-more').click()
        await page.getByTestId('tab-toast-menu-item').filter({ hasText: RESTART_WORDS.restartWithoutUpdate }).click()
        return `${read}; the warning named the update ${update}: its Restart said "${RESTART_WORDS.updateFailed}" (${String(why)}), so "${RESTART_WORDS.restartWithoutUpdate}" in the toast's menu`
      }

      const starts = [
        await start(OWN_STARTS.pressed, 'Cancel', { press: pressConfig }),
        await start(OWN_STARTS.afterCancel, 'Start', { press: pressConfig, prompt: 'B2' }),
        await start(OWN_STARTS.afterStart, 'Cancel', { press: pressConfig, keep: true }),
        await start(OWN_STARTS.restart, 'Start', { press: pressRestart, prompt: 'B3', keep: true }),
      ]

      // A quit and a start, with the tab on this computer's own sign-in the only one open.
      await closeTab(page, labelOnly)
      await quitKeepingSessions(ctx.app, page)
      const savedAtQuit = savedSessions(dataDir).some((s) => s.label === labelOwn && s.provider === 'codex')
      await expect.poll(async () => (await codexGiven()).length, { timeout: 30_000 }).toBe(0).catch(() => {})
      record(`row 23, after the quit: the tab was ${savedAtQuit ? 'saved' : 'not saved'}; Codex programs still running: ${said(await codexGiven(), accountHome, ownHome)}`)
      const again = await relaunchAt(dataDir, 'rows-own-relaunch', appEnv(), homeFolders)
      ctx = { app: again.app, page: again.page, dataDir }
      page = again.page
      const resume = page.getByRole('dialog', { name: /Resume sessions/i })
      await expect(resume).toBeVisible({ timeout: 30_000 })
      // So that a check the app makes as it starts is not taken for a Codex started by the restored tab.
      const beforeResume = await readCodexChecks(page)
      record(`row 23, with the Resume window up, in ${beforeResume.reads} readings before its press: Codex programs read: ${said(beforeResume.seen, accountHome, ownHome)}`
        + `; checks of the app's own among them (version, sign-in state, allowance, model list): ${beforeResume.seen.filter(isAppCheck).length} of ${beforeResume.seen.length}; still running at the last: ${beforeResume.left.length}`)
      starts.push(await start(OWN_STARTS.restored, 'Cancel', {
        press: async () => {
          await resume.getByRole('button', { name: 'Resume', exact: true }).click()
          // The tab asks by itself where it is the one shown after the Resume, else at a click on its card.
          const byItself = await page.getByTestId('launch-ack-confirm').waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false)
          if (byItself) return 'after the Resume it asked by itself'
          await openSession(page, labelOwn)
          return 'after the Resume it was clicked'
        },
        whileAsked: () => look(moments, CODEX_ONLY_MOMENTS[2]),
      }))
      await look(moments, CODEX_ONLY_MOMENTS[3])

      const claudeDir = path.join(home, '.claude')
      const claudeFolder = { exists: fs.existsSync(claudeDir), holds: folderHolds(claudeDir) }
      const claude = claudeHeld(dataDir)
      const claudeJson = fs.existsSync(path.join(home, '.claude.json'))
      record(`Codex only: processes of Claude Code: ${moments.map((m) => `${m.processes.filter(isClaudeRun).length} of ${m.processes.length} ${m.when}`).join(', ')}`)
      record(`Codex only: the run's .claude folder ${claudeFolder.exists ? `is there and holds ${claudeFolder.holds.join(', ') || 'nothing'}` : 'is not there'}; ${claudeJson ? 'a .claude.json is there' : 'no .claude.json'}; Claude accounts ${claude.accounts}, Claude account folders ${claude.profiles}`)
      lastCodex.savedOnAtEnd = savedOn(dataDir, 'codex')
      record(`row 1, the last assistant on, at the end of the case: Codex is saved ${lastCodex.savedOnAtEnd ? 'on' : 'off'}`)

      const ownSaid = conversationsIn(ownHome).flatMap((c) => c.said)
      const faults = [
        ...toolFaults,
        ...lastAssistantFaults(lastCodex, words),
        ...codexOnlyFaults({
          pathFolders, claudeOnPath, claudeInShell: inShell, claudeSwitch, claudeSavedOff: savedSettings(dataDir).claudeEnabled === false,
          expectedVersion: version, version: installed?.version ?? null, accountHome, ownHome, running, answered: true, conversations, prompt: rowPrompt('A1'),
          moments, claudeFolder, claudeJson, claudeAccounts: claude.accounts, claudeProfiles: claude.profiles, sameFolder: (a, b) => sameFolder(a, b),
        }),
        ...ownSignInFaults({
          label: labelOwn, menuRow, held, heldState, openAfterTick, created, starts, savedAtQuit, beforeResume, ownHome, said: ownSaid,
          prompts: [rowPrompt('B1'), rowPrompt('B2'), rowPrompt('B3')], sameFolder: (a, b) => sameFolder(a, b),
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
      await look(moments, OFF_MOMENTS[0])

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
      await look(moments, OFF_MOMENTS[1])

      // The saved config, pressed: it cannot start.
      const tabsBefore = await runningTabs(page)
      const shown = await tagged()
      const row = configRow(page, label)
      const idle = (await row.getAttribute('aria-disabled')) === 'true'
      await row.click({ force: true })
      const tabsAfter = await runningTabs(page)
      await look(moments, OFF_MOMENTS[2])
      record(`row 1, the saved config after the start: tagged ${JSON.stringify(shown.tag)}, ${idle ? 'not startable' : 'startable'}; pressed, the tabs went from ${tabsBefore} to ${tabsAfter}; processes of Codex: ${moments.map((m) => `${m.processes.filter((p) => isCodexRun(p, installs)).length} of ${m.processes.length} ${m.when}`).join(', ')}`)

      lastClaude.savedOnAtEnd = savedOn(dataDir, 'claude')
      record(`row 1, the last assistant on, at the end of the case: Claude Code is saved ${lastClaude.savedOnAtEnd ? 'on' : 'off'}`)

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
