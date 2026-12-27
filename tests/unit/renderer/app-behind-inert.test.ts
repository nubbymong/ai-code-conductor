// The window-covering surfaces make the app behind them inert (VM audit 2026-09-25, item 1): Tab and Shift+Tab used to
// walk out of the full-window pages into the hidden title bar and sidebar. The pages themselves keep Tab inside them
// (their own tests); here, how App covers the rest. Source reading: App is too large to render in a test.
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'

describe('the app behind is inert while a covering surface shows', () => {
  describe('App wiring (source: App is too large to render here)', () => {
    const APP = readFileSync(resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')

    it('appCovered is the setup, the pages after an update, the Resume sessions window or the Restoring cover', () => {
      // 2.1.3-beta.42 (#825): and the Restoring cover, which has no button: the app under it takes nothing while sessions come back.
      // 2.1.3-beta.43 (PR 8): and the Resume sessions window before it.
      expect(APP).toContain("const appCovered = bootGate === 'setup' || bootGate === 'update' || bootGate === 'resume' || bootGate === 'restoring'\n")
    })

    it('the title bar, sidebar, sessions and bottom bar sit in one inert wrapper; the close dialogs do not', () => {
      const open = APP.indexOf('<div className="contents" inert={appCovered} data-drag-stays={bootGate === \'resume\' || undefined} data-testid="app-behind">')
      expect(open, 'the inert wrapper').toBeGreaterThan(0)
      const title = APP.indexOf('<TitleBar ', open)
      const bottom = APP.indexOf('<BottomBar ', open)
      expect(title).toBeGreaterThan(open)
      expect(bottom).toBeGreaterThan(title)
      // Only TitleBar comes between the wrapper's opening and the title bar.
      expect(APP.slice(open, title).match(/</g)!.length).toBe(1)
      // The wrapper closes right after the bottom bar's own wrapper.
      const after = APP.slice(bottom).split('\n').slice(1, 4).map((l) => l.trim())
      expect(after).toEqual(['</div>', '</div>', '{/* First-config creation (from the empty-state button). The REAL config'])
      for (const surface of ['<SetupFlow', '<UpdateFlow']) {
        expect(APP.indexOf(surface), `${surface} is outside the inert part`).toBeLessThan(open)
      }
      // The close dialogs stand after the app's whole boundary, in one of their own (crash-page-close.test.tsx).
      for (const dialog of ['<SshCloseDialog />', '<KeepRunningDialog']) {
        expect(APP.indexOf(dialog), `${dialog} is outside the app's boundary`).toBeGreaterThan(APP.indexOf('</ErrorBoundary>', open))
      }
      expect(APP.match(/inert=\{/g)!.length, 'one inert site').toBe(1)
    })
  })
})
