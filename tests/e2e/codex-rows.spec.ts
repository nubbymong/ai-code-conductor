/**
 * Rows 9, 25 and 33 of docs/wp1/evidence/release-qualification.md section 4,
 * with a REAL Codex CLI (0.153.4 and 0.155.1), a made-up key for each account
 * and the loopback stand-in model, in the built app. One run per installed
 * Codex given.
 *
 *   - Row 9: two tabs on two managed accounts and one project folder; after a
 *     quit that keeps them and a relaunch, each is running `resume <its id>`
 *     with its own account folder as CODEX_HOME, and its next prompt lands in
 *     that conversation.
 *   - Row 33: each tab's resume list ("Restart and pick a conversation") holds
 *     its own conversation and nothing of the other's, both ways.
 *   - Row 25: the usage index lists the two accounts' sessions and this
 *     computer's own (made by a `codex exec` of the run, in the run's home),
 *     each under its own source, each turn of the session file priced once: in
 *     the list and in each session's detail, before the page's Rescan and after
 *     it, the cost is the file's tokens at the price in force.
 *
 * It launches the app and a real CLI, and is skipped unless the run gives both:
 *   CCC_E2E_REAL_CODEX       the installs, `<version>=<absolute path>` joined by `;`;
 *   CCC_E2E_FAKE_MODEL_URL   the loopback stand-in model's base URL, already
 *                            running (tests/integration/codex-plain-stand-in.mjs).
 * .github/workflows/screen-tests.yml gives them on Windows, macOS and Linux.
 * Every folder it reads or writes is inside the run's data dir, and every
 * request of the CLI stays on the machine (a dead proxy for all but loopback). What it
 * read is printed as `rows:` lines and kept as annotations of the report.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import {
  CODEX_ACCOUNT, seedCodexAccount, openSession, activeSessionId, terminalRows, ptyWrite, answerFirstScreen, relaunchAt, savedSessions, sameFolder,
} from './helpers/codex-mode'
import { nextFirstScreen, composerReady, type FirstScreenAnswer } from './helpers/codex-first-screens'
import {
  DEAD_PROXY, SECOND_ACCOUNT, realmOf, ownCodexHome, seedSecondAccount, writeCodexHome, pathFor, cliEnv, signIn, askOnce, conversationsIn,
  createConfigFor, programsNaming, quitKeepingSessions, priceOfTheRun,
} from './helpers/codex-rows'
import { row9Faults, row33Faults, row25Faults, row25Counts, resumeList, rowPrompt, rowReply, shortId, type Row25Source, type IndexRow, type IndexReading, type SessionDetail, type RowTab } from './helpers/codex-row-judges'
import { classifyCodexVersion, CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION } from '../../src/main/providers/codex/cli-contract'

const MODEL_URL = (process.env.CCC_E2E_FAKE_MODEL_URL ?? '').trim()
const GIVEN = (process.env.CCC_E2E_REAL_CODEX ?? '').trim()

/** The installs given, each an absolute path to an existing file. */
const INSTALLS = GIVEN.split(';').flatMap((part) => {
  const at = part.indexOf('=')
  const version = part.slice(0, at).trim()
  const bin = part.slice(at + 1).trim()
  return at > 0 && /^\d+\.\d+\.\d+$/.test(version) && path.isAbsolute(bin) && fs.existsSync(bin) ? [{ version, bin }] : []
})

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const shown = async (page: Page): Promise<string> => (await terminalRows(page)).filter((l) => l.trim()).join('\n')

/**
 * Answer Codex's first screens (the 9.2 rules, helpers/codex-first-screens.ts)
 * until the composer of the tab on screen is ready. Answers the screens seen,
 * and `list` where the tab drew the app's resume list instead.
 */
async function readyComposer(page: Page, sid: string): Promise<{ screens: string; list: boolean }> {
  const answered: FirstScreenAnswer[] = []
  const seen = () => answered.map((a) => a.kind).join(', ') || 'none'
  const deadline = Date.now() + 150_000
  while (Date.now() < deadline) {
    const rows = await terminalRows(page)
    if (resumeList(rows)) return { screens: seen(), list: true }
    const next = nextFirstScreen(rows, answered)
    if (next.act === 'answer') {
      answered.push({ kind: next.kind, screen: await answerFirstScreen(page, sid, next.kind) })
      continue
    }
    if (next.act === 'none' && composerReady(rows)) {
      await sleep(300)
      if (composerReady(await terminalRows(page))) return { screens: seen(), list: false }
    }
    await sleep(250)
  }
  throw new Error(`no ready composer within the bound; the screen:\n${await shown(page)}`)
}

/** Type a prompt into the tab on screen, send it, and wait for the stand-in's answer to it. */
async function ask(page: Page, sid: string, tag: string): Promise<void> {
  await ptyWrite(page, sid, rowPrompt(tag))
  await expect.poll(async () => (await terminalRows(page)).some((l) => l.includes(rowPrompt(tag))), { timeout: 10_000, message: `the composer never showed ${rowPrompt(tag)}` }).toBe(true)
  await sleep(300)
  await ptyWrite(page, sid, '\r')
  await expect.poll(async () => (await terminalRows(page)).some((l) => l.includes(rowReply(tag))), { timeout: 60_000, message: `no answer to ${rowPrompt(tag)}` }).toBe(true)
}

/** The page keeps the last conversation id the app's status named for each session. */
async function watchConversations(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { rowsConversations: Record<string, string>; electronAPI: { statusline: { onUpdate: (cb: (d: { sessionId: string; conversationId?: string }) => void) => void } } }
    w.rowsConversations = {}
    w.electronAPI.statusline.onUpdate((d) => { if (d.conversationId) w.rowsConversations[d.sessionId] = d.conversationId })
  })
}

const namedConversation = (page: Page, sid: string): Promise<string> =>
  page.evaluate((id) => (window as unknown as { rowsConversations: Record<string, string> }).rowsConversations[id] ?? '', sid)

/** The one conversation of an account folder once its session file holds `turns` usage events that are not repeats. */
async function conversationWith(home: string, turns: number): Promise<string> {
  await expect.poll(() => {
    const all = conversationsIn(home)
    return all.length === 1 ? new Set(all[0].turns.map((t) => t.total)).size : -1
  }, { timeout: 60_000, message: `the folder never held one conversation with ${turns} turns (${home})` }).toBe(turns)
  return conversationsIn(home)[0].id
}

/** Waits for the next turn of one conversation. What else its folder holds is for the judges to say. */
async function turnsReached(home: string, id: string, turns: number): Promise<void> {
  await expect.poll(() => {
    const own = conversationsIn(home).find((c) => c.id === id)
    return own ? new Set(own.turns.map((t) => t.total)).size : -1
  }, { timeout: 60_000, message: `the conversation ${shortId(id)} never held ${turns} turns (${home})` }).toBe(turns)
}

interface UsageApi {
  indexStatus: () => Promise<{ firstIndexComplete: boolean; indexing: boolean; filesTotal: number; lastIndexAt: number | null; accountReread?: unknown; off?: boolean; error?: string | null; filesFailed?: number }>
  rescan: () => Promise<{ ok: boolean }>
  sessions: (q: { provider: 'codex'; limit: number }) => Promise<{ rows: IndexRow[] }>
  sessionDetail: (sessionId: string) => Promise<SessionDetail | null>
  onIndexComplete: (cb: (c: { drained: boolean }) => void) => () => void
}
type UsageWindow = { rowsReadAgain?: boolean; electronAPI: { tokenomics: UsageApi } }

/** The app's usage index as it answers now: the Codex sessions it lists, and its detail of each. */
const readIndex = (page: Page): Promise<IndexReading> => page.evaluate(async () => {
  const api = (window as unknown as UsageWindow).electronAPI.tokenomics
  const rows = (await api.sessions({ provider: 'codex', limit: 200 })).rows
  const details: SessionDetail[] = []
  for (const r of rows) {
    const d = await api.sessionDetail(r.sessionId)
    if (d) details.push(d)
  }
  return { rows, details }
})

/** The app's usage index, read before and after its Rescan has gone over every
 *  file again. The Tokenomics page is opened first, as a user would: asked
 *  without it, the index answers from what it has stored and goes over no
 *  file. `files` is how many session files the run holds: the first reading
 *  waits for a pass that listed them all, the accounts' folders being named to
 *  the index only after it has started. */
async function usageReadings(page: Page, files: number): Promise<{ before: IndexReading; after: IndexReading }> {
  await page.locator('aside [data-tour="nav-tokenomics"]').click()
  await expect(page.locator('[data-testid="page-tab"][data-page="tokenomics"][aria-current="page"]')).toBeVisible({ timeout: 10_000 })
  const status = () => page.evaluate(() => (window as unknown as UsageWindow).electronAPI.tokenomics.indexStatus())
  const atRest = async (since: number): Promise<boolean> => {
    const s = await status()
    if (s.off || s.error) throw new Error(`the usage index is not reading: ${JSON.stringify(s)}`)
    return s.firstIndexComplete && !s.indexing && !s.accountReread && s.filesTotal >= files && (s.lastIndexAt ?? 0) >= since
  }
  await expect.poll(() => atRest(0), { timeout: 120_000, message: `the usage index never finished a read of the run's ${files} session files` }).toBe(true)
  const before = await readIndex(page)
  const since = Date.now()
  // A pass that started before the Rescan, or read the reported files alone, never says it is drained.
  const asked = await page.evaluate(() => {
    const w = window as unknown as UsageWindow
    w.rowsReadAgain = false
    w.electronAPI.tokenomics.onIndexComplete((c) => { if (c.drained) w.rowsReadAgain = true })
    return w.electronAPI.tokenomics.rescan()
  })
  expect(asked, 'the usage index did not take the Rescan').toMatchObject({ ok: true })
  await expect.poll(() => page.evaluate(() => (window as unknown as UsageWindow).rowsReadAgain), { timeout: 120_000, message: 'the usage index never said it had read everything again' }).toBe(true)
  await expect.poll(() => atRest(since), { timeout: 120_000, message: 'the usage index never finished reading again' }).toBe(true)
  expect((await status()).filesFailed ?? 0, 'the usage index could not read a file').toBe(0)
  return { before, after: await readIndex(page) }
}

function record(line: string): void {
  test.info().annotations.push({ type: 'rows', description: line })
  console.log(`rows: ${line}`)
}

test.skip(!GIVEN || !MODEL_URL, 'needs CCC_E2E_REAL_CODEX (the installed Codex CLIs) and CCC_E2E_FAKE_MODEL_URL (the loopback stand-in model)')

// With no install given, one case stands for the run, so the report shows it
// skipped rather than nothing at all.
if (!GIVEN) test('rows 9, 25 and 33 (no real Codex CLI given)', () => { /* skipped above */ })

if (GIVEN) {
  test('the run gives the minimum and the pinned Codex, each an existing install', () => {
    const parts = GIVEN.split(';').map((p) => p.trim()).filter(Boolean)
    expect(INSTALLS.length, `every part of CCC_E2E_REAL_CODEX is <version>=<absolute path to an existing file>: ${GIVEN}`).toBe(parts.length)
    expect(INSTALLS.map((i) => i.version).sort()).toEqual([CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION].sort())
  })
}

for (const { version, bin } of INSTALLS) {
  test.describe(`rows 9, 25 and 33 with Codex ${version} (${path.basename(bin)})`, () => {
    let ctx: IsolatedApp | undefined
    test.afterAll(async () => {
      test.setTimeout(120_000)
      await closeIsolatedApp(ctx)
    })

    test('resumes each tab in its own account folder, lists only its own conversation, and prices each turn once', async () => {
      test.setTimeout(600_000)
      let project = ''
      const appEnv = () => ({ PATH: pathFor(bin), ...DEAD_PROXY })
      ctx = await launchIsolatedApp({
        seedExtra: (dataDir) => {
          seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
          seedSecondAccount(dataDir)
          const made = path.join(dataDir, `rows-project-${version}`)
          fs.mkdirSync(made, { recursive: true })
          // The long, linked-through name: the one Codex and the app both record.
          project = fs.realpathSync.native(made)
          for (const [home, key] of [
            [realmOf(dataDir, CODEX_ACCOUNT.realmId), 'sk-e2e-fake-key-rows-a-not-real'],
            [realmOf(dataDir, SECOND_ACCOUNT.realmId), 'sk-e2e-fake-key-rows-b-not-real'],
            [ownCodexHome(dataDir), 'sk-e2e-fake-key-rows-own-not-real'],
          ]) {
            writeCodexHome(home, { modelUrl: MODEL_URL, project })
            signIn(bin, cliEnv(dataDir, home, bin), key, project)
          }
          // This computer's own folder gets a real session of this run.
          askOnce(bin, cliEnv(dataDir, ownCodexHome(dataDir), bin), project, rowPrompt('OWN'), rowReply('OWN'))
        },
        env: appEnv,
      })
      const dataDir = ctx.dataDir
      let page = ctx.page
      const labelA = `Rows account A ${version}`
      const labelB = `Rows account B ${version}`
      const homeA = realmOf(dataDir, CODEX_ACCOUNT.realmId)
      const homeB = realmOf(dataDir, SECOND_ACCOUNT.realmId)

      const discovered = await page.evaluate(async () => {
        const api = (window as unknown as { electronAPI: { providerAccounts: { discover: (id: string) => Promise<unknown> } } }).electronAPI
        return api.providerAccounts.discover('codex')
      }) as { installation?: Record<string, unknown> }
      expect(discovered.installation, JSON.stringify(discovered)).toMatchObject({ discoveryState: 'found', version, compatibility: classifyCodexVersion(version) })
      record(`Codex ${version} on ${process.platform} (${path.basename(bin)}), accounts A ${CODEX_ACCOUNT.accountId} and B ${SECOND_ACCOUNT.accountId}`)

      // One conversation in each account's tab, on one project folder.
      await watchConversations(page)
      await createConfigFor(page, { label: labelA, dir: project, account: CODEX_ACCOUNT, pick: false })
      await openSession(page, labelA)
      const sidA = await activeSessionId(page)
      record(`first screens of A: ${(await readyComposer(page, sidA)).screens}`)
      await ask(page, sidA, 'A1')
      await createConfigFor(page, { label: labelB, dir: project, account: SECOND_ACCOUNT, pick: true })
      await openSession(page, labelB)
      const sidB = await activeSessionId(page)
      record(`first screens of B: ${(await readyComposer(page, sidB)).screens}`)
      await ask(page, sidB, 'B1')

      const idA = await conversationWith(homeA, 1)
      const idB = await conversationWith(homeB, 1)
      expect(idA).not.toBe(idB)
      // The app itself has taken each tab's conversation before it is quit.
      await expect.poll(() => namedConversation(page, sidA), { timeout: 60_000, message: 'the app never named the conversation of the first tab' }).toBe(idA)
      await expect.poll(() => namedConversation(page, sidB), { timeout: 60_000, message: 'the app never named the conversation of the second tab' }).toBe(idB)

      // Quit keeping the sessions, and start again.
      await quitKeepingSessions(ctx.app, page)
      const saved = savedSessions(dataDir) as Array<{ label: string; providerAccountId?: unknown; resumeUuid?: unknown }>
      const second = await relaunchAt(dataDir, 'rows-relaunch', appEnv())
      ctx = { app: second.app, page: second.page, dataDir }
      page = second.page
      const prompt = page.getByRole('dialog', { name: /Resume sessions/i })
      await expect(prompt).toBeVisible({ timeout: 30_000 })
      await prompt.getByRole('button', { name: 'Resume', exact: true }).click()

      const tabs: RowTab[] = [
        { label: labelA, accountId: CODEX_ACCOUNT.accountId, home: homeA, conversationId: idA, prompts: [rowPrompt('A1'), rowPrompt('A2')] },
        { label: labelB, accountId: SECOND_ACCOUNT.accountId, home: homeB, conversationId: idB, prompts: [rowPrompt('B1'), rowPrompt('B2')] },
      ]
      const listShown: string[] = []
      const sids: string[] = []
      for (const [i, t] of tabs.entries()) {
        await openSession(page, t.label)
        sids.push(await activeSessionId(page))
        if ((await readyComposer(page, sids[i])).list) listShown.push(t.label)
      }
      // Read while both resumed programs run.
      const running = await programsNaming([idA, idB])
      // A tab on the list has no composer: row 9 is judged on what was read.
      if (!listShown.length) {
        for (const [i, t] of tabs.entries()) {
          await openSession(page, t.label)
          await ask(page, sids[i], i === 0 ? 'A2' : 'B2')
        }
        await turnsReached(homeA, idA, 2)
        await turnsReached(homeB, idB, 2)
      }

      const folders = tabs.map((t) => ({ label: t.label, conversations: conversationsIn(t.home) }))
      const faults9 = row9Faults({ tabs, saved, running, listShown, folders, sameFolder: (a, b) => sameFolder(a, b) })
      for (const t of tabs) {
        const s = saved.find((x) => x.label === t.label)
        const given = running.filter((p) => p.commandLine.includes(t.conversationId))
        record(`row 9, ${t.label}: conversation ${shortId(t.conversationId)}, saved with account ${String(s?.providerAccountId)} and conversation ${shortId(String(s?.resumeUuid))}; `
          + `after the relaunch ${given.map((p) => `${p.name} ${p.pid} given ${p.codexHome === null ? `nothing read (${p.unreadable ?? 'no CODEX_HOME'})` : `the folder ${path.basename(p.codexHome)}`}`).join(', ') || 'no process names it'}; `
          + `its folder ${path.basename(t.home)} then holds ${folders.find((f) => f.label === t.label)?.conversations.map((c) => `${shortId(c.id)} (${c.said.filter((x) => t.prompts.some((p) => x.includes(p))).length} of its 2 prompts)`).join(', ')}`)
      }
      record(`row 9: ${faults9.length ? `${faults9.length} faults` : 'as the row says'}`)
      if (listShown.length) expect(faults9).toEqual([])

      // Row 33: each tab's own resume list, both ways.
      const faults33: string[] = []
      for (const [i, t] of tabs.entries()) {
        await openSession(page, t.label)
        const restart = page.locator('[data-testid="strip-restart"]').filter({ visible: true })
        await expect(restart, 'the status line has no Restart').toHaveCount(1, { timeout: 10_000 })
        await restart.click()
        await expect(page.getByTestId('restart-warning')).toBeVisible({ timeout: 5_000 })
        await page.getByTestId('restart-warning-pick').click()
        await expect(page.getByTestId('restart-warning-pick')).toHaveAttribute('aria-pressed', 'true')
        await page.getByTestId('restart-warning-restart').click()
        await expect.poll(async () => resumeList(await terminalRows(page)) !== null, { timeout: 60_000, message: `no resume list in ${t.label}` }).toBe(true)
        const rows = await terminalRows(page)
        const other = tabs[1 - i]
        const found = row33Faults({ label: t.label, rows, own: t.prompts[0], others: [...other.prompts, other.label, other.conversationId.slice(-12), rowPrompt('OWN')] })
        faults33.push(...found)
        record(`row 33, ${t.label}: the list reads ${JSON.stringify((resumeList(rows) ?? []).map((l) => l.replace(/^\s*\u2502/, '').trim()).filter(Boolean))}; ${found.length ? `${found.length} faults` : 'its one conversation and nothing of the other'}`)
      }

      // Row 25: the index against the session files, counted and priced here.
      const sources: Row25Source[] = [
        { name: 'account A', key: `codex:${CODEX_ACCOUNT.accountId}`, prompts: 2, conversations: conversationsIn(homeA) },
        { name: 'account B', key: `codex:${SECOND_ACCOUNT.accountId}`, prompts: 2, conversations: conversationsIn(homeB) },
        { name: "this computer's own", key: 'codex:external', prompts: 1, conversations: conversationsIn(ownCodexHome(dataDir)) },
      ]
      const { before, after } = await usageReadings(page, sources.reduce((n, s) => n + s.conversations.length, 0))
      const price = priceOfTheRun(dataDir)
      const readings = [{ when: 'before the Rescan', reading: before }, { when: 'after the Rescan', reading: after }]
      const faults25 = readings.flatMap(({ when, reading }) => row25Faults(sources, reading, price).map((f) => `${f} (${when})`))
      for (const line of row25Counts(sources, readings, price)) record(`row 25, ${line}`)
      record(`row 25: ${before.rows.length} Codex sessions listed before the Rescan and ${after.rows.length} after it; ${faults25.length ? `${faults25.length} faults: ${faults25.join(' | ')}` : 'as the row says'}`)

      expect([...faults9, ...faults33, ...faults25]).toEqual([])
    })
  })
}
