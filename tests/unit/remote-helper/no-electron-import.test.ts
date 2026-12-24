/**
 * Remote step 1's modules, and the provider launch core asks, load with no
 * Electron at all (2.1.3-beta.18, plan section 3.2): remote-helper-e2e runs
 * them under plain Node (tests/live/remote-helper-device.live.ts, the
 * dispatch-only job on CI's Linux runner, and a host line). There, importing
 * Electron gives none of its named exports, so a module that reads one as it
 * loads fails. Found by that job (run 45576326034): the Claude package's
 * remote launch imported hooks/session-hooks-writer.ts, whose import of
 * account-profiles.ts reaches update-watcher.ts, which reads
 * `app.isPackaged` as it loads. Every module the live file imports is loaded
 * here afresh, with Electron as plain Node gives it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'

/** The app modules tests/unit/setup.ts stands in for. */
const SETUP_STAND_INS = ['../../../src/main/debug-logger', '../../../src/main/ipc/setup-handlers', '../../../src/main/first-start-warmup']

afterEach(() => {
  vi.doUnmock('electron')
  vi.resetModules()
})

describe('the modules the remote helper device check imports', () => {
  it('load with Electron as plain Node gives it (no named exports)', async () => {
    vi.resetModules()
    vi.doMock('electron', () => ({}))
    // The unit setup's own stand-ins (tests/unit/setup.ts) are lifted, so the
    // modules load as the live file loads them: a stand-in there cut the
    // chain this check is for.
    for (const m of SETUP_STAND_INS) vi.doUnmock(m)
    // The check can fail: the module that broke the device check does not load here.
    await expect(import('../../../src/main/update-watcher')).rejects.toThrow(/app/)
    // 2.1.3-beta.19 section 3: the account read at a tab's start and the
    // field script, which the live file runs itself as well.
    const account = await Promise.all([import('../../../src/main/remote-helper/host-reads'), import('../../../src/main/remote-helper/scripts')])
    expect(typeof account[0].readHostForStart).toBe('function')
    expect(typeof account[1].scriptCommand).toBe('function')
    const modules = await Promise.all([
      import('../../../src/main/remote-helper'),
      import('../../../src/main/remote-helper/machines'),
      import('../../../src/main/remote-helper/ssh-exec'),
      import('../../../src/main/remote-helper/session'),
      import('../../../src/main/remote-helper/manifest'),
      import('../../../src/main/providers/claude/remote-launch'),
      // The tool links a remote tab shares with a held session on this
      // computer (3.2's fix round): signals.ts loads them under plain Node.
      import('../../../src/main/session-helper/tool-links'),
      // 2.1.3-beta.19 section 1.2: list mode's kept sessions, read under plain Node by the live file.
      import('../../../src/main/remote-helper/kept'),
      // And section 1.1's record reader the live file reads a holder's record with.
      import('../../../src/main/session-helper/protocol'),
      // 2.1.3-beta.20 section 3: an account's folder, its read and its sign-out, run by the live file too.
      import('../../../src/main/remote-helper/host-accounts'),
      // 2.1.3-beta.21: a review on the machine (its host
      // read and its run, its registration, the review tool's remote half,
      // and the Codex package's review on another machine), which the live
      // file runs too.
      import('../../../src/main/remote-helper/review'),
      import('../../../src/main/remote-helper/review-sessions'),
      import('../../../src/main/codex-review-remote'),
      import('../../../src/main/providers/codex/remote-review'),
      // 2.1.3-beta.21 (probe PH1): the holder connection the live file opens on a link of its own.
      import('../../../src/main/session-helper/connection'),
      // 2.1.3-beta.21 (plan block 5.3's CI line): a helper tab's paste
      // route, the Claude package's clipboard member and the prompt reader
      // tests/live/remote-paste.live.ts runs against real Claude Code.
      import('../../../src/main/paste/helper-route'),
      import('../../../src/main/providers/claude/run-screen'),
      import('../../../src/shared/claude-screen'),
      // 2.1.3-beta.25 plan phase 2: the Codex package's
      // remote launch, which core asks for a Codex tab, and the flags it
      // shares with the launch here.
      import('../../../src/main/providers/codex/remote-launch'),
      import('../../../src/main/providers/codex/session-flags'),
      // 2.1.3-beta.25 plan phase 3, fix round 1: Codex's composer rule, which
      // the live file types a prompt by into the screen the holder drew.
      import('../../../src/main/providers/codex/composer-submit'),
      // 2.1.3-beta.25 plan phase 5: Codex's run screen and
      // its screen reader, by which the paste check's Codex case pastes into
      // the composer the holder drew.
      import('../../../src/main/providers/codex/session-screen'),
      import('../../../src/shared/codex-screen'),
      // The Codex hook events the app gives a launch, whose count the paste
      // check's Codex case reads on Codex's own review of them.
      import('../../../src/main/providers/codex/hooks'),
      // 2.1.3-beta.26: the app's askpass server, which
      // tests/live/remote-password.live.ts runs under plain Node.
      import('../../../src/main/remote-helper/askpass'),
      // and the dialogs' main side, which the live check's typed answers use.
      import('../../../src/main/remote-helper/sign-in-dialog'),
      // 2.1.3-beta.32: the collector the live file reads a
      // holder's own report with, on a tab's connection.
      import('../../../src/main/helper-health'),
      // 2.1.3-beta.36 (lane SVB): the usage reader the live file reads a
      // machine's helper and sessions with, over the same links.
      import('../../../src/main/helper-usage'),
      // 2.1.3-beta.42 (lane MACP41, stage 3): the Codex composer's picture
      // placeholder reader, which the paste check reads each tab's claim with.
      import('../../../src/shared/codex-image-screen'),
      // 2.1.3-beta.42 (PARI42 PR 8): the limits read's answer reader, which the live file checks a machine's copy with.
      import('../../../src/shared/helper-limits'),
      // 2.1.3-beta.43 (PARI42 PR 9): the clocks of a machine's own reading, which the live file starts afresh for each of its tabs.
      import('../../../src/main/remote-helper/machine-limits'),
      // And the strip's rule for one window, by which it reads what a tab of that check is drawn.
      import('../../../src/shared/usage-labels'),
    ])
    expect(typeof modules[0].remoteLaunchOf).toBe('function')
    // The account each helper tab was launched on (owner, 12 Dec 2026):
    // Electron-free, as its header says.
    expect(typeof (await import('../../../src/main/remote-helper/tab-launch-account')).noteTabLaunch).toBe('function')
    expect(typeof modules[24].AskpassBroker).toBe('function')
    expect(typeof modules[25].SignInDialogs).toBe('function')
    expect(typeof modules[5].claudeRemoteLaunch.launch).toBe('function')
    expect(typeof modules[6].wireToolStreams).toBe('function')
    expect(typeof modules[7].listKept).toBe('function')
    expect(typeof modules[8].readRecord).toBe('function')
    expect(typeof modules[9].readMachineAccounts).toBe('function')
    expect(typeof modules[10].runOnHost).toBe('function')
    expect(typeof modules[11].registerRemoteReviewSession).toBe('function')
    expect(typeof modules[12].runRemoteCodexReview).toBe('function')
    expect(typeof modules[13].codexRemoteReview.args).toBe('function')
    expect(typeof modules[14].HolderConnection.open).toBe('function')
    expect(typeof modules[15].helperPasteRoute).toBe('function')
    expect(typeof modules[16].CLAUDE_RUN_SCREEN.clipboard).toBe('function')
    expect(typeof modules[17].claudePromptImages).toBe('function')
    expect(typeof modules[18].codexRemoteLaunch.launch).toBe('function')
    expect(typeof modules[19].codexLeadingFlags).toBe('function')
    expect(typeof modules[20].submitToCodexComposer).toBe('function')
    expect(typeof modules[21].submitCodexClipboard).toBe('function')
    expect(typeof modules[22].readCodexScreen).toBe('function')
    expect(modules[23].CODEX_HOOK_EVENTS).toHaveLength(6)
    expect(typeof modules[26].HelperHealthCollector).toBe('function')
    expect(typeof modules[27].createMachineUsageReader).toBe('function')
    expect(typeof modules[28].codexImagePlaceholderShown).toBe('function')
    expect(typeof modules[29].readLimitsObject).toBe('function')
    expect(typeof modules[30]._resetMachineLimitsForTest).toBe('function')
    expect(typeof modules[31].windowShown).toBe('function')
  })

  it('the paste check\'s live file imports no other module of the app', async () => {
    const { readFileSync } = await import('fs')
    const { resolve } = await import('path')
    const text = readFileSync(resolve(__dirname, '../../live/remote-paste.live.ts'), 'utf8')
    const imported = [...text.matchAll(/from '(\.\.\/\.\.\/src\/[^']+)'/g)].map((m) => m[1]).sort()
    expect(imported).toEqual([
      '../../src/main/paste/helper-route',
      '../../src/main/providers/claude/remote-launch',
      '../../src/main/providers/claude/run-screen',
      // 2.1.3-beta.25 plan phase 5: the Codex case's hook events (the count
      // on Codex's review of them), launch, run screen and screen reader.
      // beta.43: the turn rule's keys, which the Codex case knows a typed paste by.
      '../../src/main/providers/codex/composer-submit',
      '../../src/main/providers/codex/hooks',
      '../../src/main/providers/codex/remote-launch',
      '../../src/main/providers/codex/session-screen',
      '../../src/main/providers/types',
      '../../src/main/remote-helper',
      '../../src/main/remote-helper/machines',
      '../../src/main/remote-helper/manifest',
      '../../src/main/remote-helper/session',
      '../../src/main/remote-helper/ssh-exec',
      '../../src/shared/claude-screen',
      '../../src/shared/clipboard-paste',
      '../../src/shared/codex-image-screen',
      '../../src/shared/codex-screen',
    ])
  })

  // 2.1.3-beta.26: the password sign-in check runs under plain
  // Node too, so each module it imports is one the first case loads above.
  it('the password sign-in check\'s live file imports no other module of the app', async () => {
    const { readFileSync } = await import('fs')
    const { resolve } = await import('path')
    const text = readFileSync(resolve(__dirname, '../../live/remote-password.live.ts'), 'utf8')
    const imported = [...text.matchAll(/from '(\.\.\/\.\.\/src\/[^']+)'/g)].map((m) => m[1]).sort()
    expect(imported).toEqual([
      '../../src/main/remote-helper',
      '../../src/main/remote-helper/askpass',
      '../../src/main/remote-helper/machines',
      '../../src/main/remote-helper/manifest',
      '../../src/main/remote-helper/session',
      '../../src/main/remote-helper/ssh-exec',
    ])
  })

  it('the live file imports no other module of the app', async () => {
    const { readFileSync } = await import('fs')
    const { resolve } = await import('path')
    const text = readFileSync(resolve(__dirname, '../../live/remote-helper-device.live.ts'), 'utf8')
    const imported = [...text.matchAll(/from '(\.\.\/\.\.\/src\/[^']+)'/g)].map((m) => m[1]).sort()
    expect(imported).toEqual([
      // 2.1.3-beta.42 (PARI42 PR 6, D45): the plugin's tree, read on the host after a launch (the text file imports nothing of Electron).
      '../../src/main/canvas/canvas-plugin-text',
      // 2.1.3-beta.32: the helpers' reports, read on a tab's connection.
      '../../src/main/helper-health',
      // 2.1.3-beta.36 (lane SVB): a machine's usage, read on the same links.
      '../../src/main/helper-usage',
      '../../src/main/providers/claude/remote-launch',
      // 2.1.3-beta.25 plan phase 2: a Codex tab on a stand-in Codex.
      // 2.1.3-beta.25 plan phase 3, fix round 1: Codex's composer rule.
      '../../src/main/providers/codex/composer-submit',
      '../../src/main/providers/codex/remote-launch',
      '../../src/main/remote-helper',
      '../../src/main/remote-helper/host-accounts',
      '../../src/main/remote-helper/host-reads',
      '../../src/main/remote-helper/kept',
      // 2.1.3-beta.43 (PARI42 PR 9): every tab of the reading check has the same machine and file, so the clocks of the run before
      // would hold the next tab's run back for 15 minutes; each tab starts them afresh (the module imports nothing of Electron).
      '../../src/main/remote-helper/machine-limits',
      '../../src/main/remote-helper/machines',
      '../../src/main/remote-helper/manifest',
      '../../src/main/remote-helper/scripts',
      '../../src/main/remote-helper/session',
      '../../src/main/remote-helper/ssh-exec',
      // 2.1.3-beta.21 (probe PH1): a holder connection on a link of the test's own.
      '../../src/main/session-helper/connection',
      // 2.1.3-beta.19 section 1.2: the holder records' two shapes, read by section 1.1's reader.
      '../../src/main/session-helper/protocol',
      // 2.1.3-beta.42 (PARI42 PR 8): the limits read's answer, read by the app's own reader (it imports nothing of Electron).
      '../../src/shared/helper-limits',
      // 2.1.3-beta.43 (PARI42 PR 9): the strip's rule for one window (it imports nothing of Electron).
      '../../src/shared/usage-labels',
    ])
  })
})
