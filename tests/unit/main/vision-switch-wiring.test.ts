/// <reference types="vite/client" />
// 2.1.3-beta.39 (Agent tools, PR 1): the Vision switch governs Vision's browser
// (src/main/vision-switch.ts, tested in vision-follows-switch.test.ts). That
// module is only half of it: the other half is the two call sites in main's
// start-up, which run only in the booted app, so they are pinned by their text,
// as the other settings-saved hooks are (settings-saved-accounts-wiring,
// logging-switch-wiring, tokenomics-settings-wiring). Without them the module's
// own tests stay green while the browser starts at every launch whatever the
// switch says, or never follows a later save.
import { describe, it, expect } from 'vitest'
import indexSource from '../../../src/main/index.ts?raw'

describe('the Vision switch reaches the browser: main start-up wiring', () => {
  it('onSettingsSaved applies the switch, in its own try', () => {
    const start = indexSource.indexOf('onSettingsSaved:')
    expect(start).toBeGreaterThan(-1)
    // The hook's body: up to the next hook, onConfigsSaved (the first '})' after
    // the start is the end of the next hook too, which would let a call that was
    // moved into onConfigsSaved pass).
    const end = indexSource.indexOf('onConfigsSaved:', start)
    expect(end, 'onConfigsSaved follows onSettingsSaved').toBeGreaterThan(start)
    const body = indexSource.slice(start, end)
    expect(body).toMatch(/try \{ void applyVisionSwitch\(getWindow\) \} catch \(err\) \{ logError\(/)
  })

  it('the deferred boot start goes through the switch, once', () => {
    // From the function's head to the first timer that calls it (a file with CRLF line ends reads the same).
    const body = indexSource.match(/const startVisionOnce = \(\) => \{([\s\S]*?)if \(mainWindow/)?.[1]
    expect(body, 'startVisionOnce is in main start-up').toBeTruthy()
    expect(body).toMatch(/if \(visionStarted\) return/)
    expect(body).toMatch(/void startVisionAtBoot\(getWindow\)/)
    // The two timers (the page loaded, and the fallback) both start through it.
    expect(indexSource).toMatch(/did-finish-load', \(\) => setTimeout\(startVisionOnce, 1500\)\)/)
    expect(indexSource).toMatch(/setTimeout\(startVisionOnce, 8000\)/)
  })

  it('main start-up imports the switch and no longer starts the browser by itself', () => {
    expect(indexSource).toMatch(/import \{ startVisionAtBoot, applyVisionSwitch, [^}]*\} from '\.\/vision-switch'/)
    // startVisionBrowser (named startBrowserAtBoot before 2.1.3-beta.42) starts the browser whatever the switch says:
    // only vision-switch.ts (which asks the switch first) may call it.
    expect(indexSource).not.toMatch(/startBrowserAtBoot|startVisionBrowser/)
  })
})
