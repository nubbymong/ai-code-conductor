// Two boot/overlay wirings that live in JSX and so have no behavioural test of
// their own. Both are one-expression regressions -- exactly the kind that a
// later edit drops silently -- so they are asserted against the source, the
// same technique app-lifecycle-wiring.test.ts uses.
//
// CRLF -> LF is normalised first: there is no `*.tsx text eol=lf` in
// .gitattributes, so a Windows checkout is CRLF and un-normalised markers miss.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const readSrc = (rel: string) =>
  fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8').replace(/\r\n/g, '\n')

describe('AccountLaunchGate is suppressed by the boot-gate chain', () => {
  const APP = readSrc('src/renderer/App.tsx')

  it('App passes the live boot gate to the account picker', () => {
    // Without this the per-session account pickers of a restore paint on top of
    // the Multi Spawn startup page, which by design comes AFTER resume. P3.5 VM
    // finding V1: not held back by the resume offer itself, so a launch made
    // while it is up shows its dialog (launchDialogsSuppressed).
    expect(APP).toContain('<AccountLaunchGate suppressed={launchDialogsHeld(turnGate, splashUp)} />')
    expect(APP).toContain('<LaunchAckConfirm suppressed={launchDialogsHeld(turnGate, splashUp)} />')
    // 2.1.3-beta.20 section 5: the not-signed-in notice of a helper tab, beside it.
    expect(APP).toContain('<HostSignInNotice suppressed={launchDialogsHeld(turnGate, splashUp)} />')
    expect(APP).not.toContain('suppressed={bootGate !== null}')
  })

  it('the gate is not ALSO rendered unsuppressed somewhere', () => {
    const uses = APP.match(/<AccountLaunchGate\b/g) ?? []
    expect(uses.length, 'exactly one render site').toBe(1)
    expect((APP.match(/<LaunchAckConfirm\b/g) ?? []).length, 'exactly one confirm render site').toBe(1)
    expect((APP.match(/<HostSignInNotice\b/g) ?? []).length, 'exactly one notice render site').toBe(1)
  })

  it('Sentinel is no overlay of App any more: it opens from the title bar, on a press', () => {
    // The sibling overlay this fix was modelled on was suppressed while a
    // gate was up, because it opened itself. 2.1.3-beta.36 (lane SVS): it
    // never opens itself and lives beside Services in the title bar, so no
    // gate can be painted over by it.
    expect(APP).not.toMatch(/<SentinelPanel\b/)
    expect(APP).not.toContain("from './components/sentinel/SentinelPanel'")
    const BAR = readSrc('src/renderer/components/TitleBar.tsx')
    expect((BAR.match(/<SentinelPanel\b/g) ?? []).length, 'exactly one render site').toBe(1)
  })
})

describe('every gate renders on its own name alone (#609)', () => {
  const APP = readSrc('src/renderer/App.tsx')

  it('the resume prompt no longer second-guesses the chain', () => {
    // It kept !tourActive from the days it rendered outside the chain, which
    // with GuidedTour's bootGate === null meant a boot with saved sessions AND
    // a chained tour painted neither and stranded pendingRestore.
    // 2.1.3-beta.42 (WAIT42 PR 6): the restore with nothing asked keeps the turn that stands (turnGate), the prompt is drawn on the turn that is drawn (bootGate).
    expect(APP).toContain("{turnGate === 'resume' && pendingRestore && (")
    expect(APP).not.toMatch(/bootGate === 'resume'[^\n]*!tourActive/)
  })

  it('the tour and the first-config dialog render on their own gates', () => {
    expect(APP).toContain("{bootGate === 'guidedTour' && (")
    expect(APP).toContain("{bootGate === 'guidedConfig' && (")
    expect(APP, 'the tour must not wait for an empty chain any more')
      .not.toContain('{tourActive && bootGate === null && (')
  })

  it('no render site negates another gate\'s trigger', () => {
    // That split decision IS the bug: the chain picks one surface, the render
    // site vetoes it, and nothing paints.
    for (const trigger of ['!tourActive', '!showGuidedConfig']) {
      expect(APP, `${trigger} must not gate a render site`).not.toContain(trigger)
    }
  })

  it('the new-account prompt is suppressed by ANY gate, not just onboarding', () => {
    // Same class as the account picker: it owns no turn, so it must not paint
    // over one. It used to exclude only 'onboarding'.
    expect(APP).toContain("window.electronPlatform !== 'darwin' && bootGate === null &&")
  })
})

describe('SessionContextMenu is placed inside the viewport', () => {
  // 2.1.3-beta.38 lane MENU38: the session menu is the one menu part's
  // (ui/ItemMenu.tsx), which places every menu and its layer to the side; the
  // part's own tests hold the behaviour (item-menu.test.tsx,
  // menu-placement.test.ts). These hold the source: the menu draws no layer
  // of its own, and the part keeps the four fixes the old menu had.
  const MENU = readSrc('src/renderer/components/sidebar/SessionContextMenu.tsx')
  const PART = readSrc('src/renderer/components/ui/ItemMenu.tsx')

  it('the session menu mounts the part and places nothing itself', () => {
    expect(MENU).toContain("import { ItemMenu, menuBlock, menuLabel, menuRule, type MenuEntry, type MenuItem } from '../ui/ItemMenu'")
    expect(MENU).toContain('<ItemMenu')
    expect(MENU).not.toMatch(/placeMenu|ResizeObserver|position: 'fixed'/)
  })

  it('uses the shared placement helper rather than the raw pointer coordinates, for the menu and its layer', () => {
    expect(PART).toContain("import { placeMenu, placeMenuSide, placeMenuUnder, type MenuPlacement } from '../../utils/menuPlacement'")
    expect(PART).toContain('placeMenuSide({')
  })

  it('measures the FULL content height, not the capped box', () => {
    // Measuring offsetHeight once a maxHeight is applied shrinks the menu a
    // little more on every pass.
    expect(PART.match(/height: el\.scrollHeight/g)).toHaveLength(2)
  })

  it('re-measures on ANY size change, and tolerates an environment without ResizeObserver', () => {
    // watchdogChecks arrives as a prop, pushed asynchronously from main, so a
    // menu measured before the watcher reports then grows a label and three
    // switches; with a stale placement those rows would fall off-screen.
    expect(PART).toContain("if (!el || typeof ResizeObserver === 'undefined') return")
    // MENU38 review round 1: the menu and its layer, placed again together.
    expect(PART).toContain('new ResizeObserver(() => placeAll())')
    expect(PART).toContain('const placeAll = useCallback(() => { place(); placeSub() }, [place, placeSub])')
  })

  it('places its layer again when it opens, and when the menu moves or changes', () => {
    expect(PART).toContain('useLayoutEffect(() => { if (subOf) placeSub(); else setSubPos(null) }, [subOf, pos, items, placeSub])')
  })

  it('applies the cap to the menu and its layer', () => {
    expect(PART).toContain('maxHeight: pos?.maxHeight')
    expect(PART).toContain('maxHeight: subPos?.maxHeight')
  })
})
