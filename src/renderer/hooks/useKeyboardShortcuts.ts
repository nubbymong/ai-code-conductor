import { useEffect } from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { useConfigStore } from '../stores/configStore'
import { sidebarSessionOrder } from '../lib/sessionOrder'
import { useSettingsStore } from '../stores/settingsStore'
import { requestCloseSession } from '../stores/sshCloseStore'
import { matchesShortcut, matchesImagePasteShortcut, DEFAULT_SHORTCUTS } from '../utils/shortcuts'
import { captureGlyphDiagnostic } from '../utils/glyphDiagnostic'
import { requestResync } from '../components/terminal/repaintRegistry'
import { pasteImageFromOutside } from '../utils/imagePaste'
import { useAppMetaStore } from '../stores/appMetaStore'
import { usePaneOcclusionStore } from '../stores/paneOcclusionStore'
import { deriveOnboarding } from '../onboarding/gate'
import { useHelloCodexStore } from '../onboarding/hello-codex-open'
import { partnerPtyIdOf, PARTNER_PLACES, type PartnerPlace } from '../../shared/multi-spawn-rule'
import type { ViewType } from '../types/views'

/**
 * P3.16a (N9): which of the tab's partner shells is the pane on screen, if
 * one is. The partner view shows a partner shell (its own PTY,
 * multi-spawn-rule partnerPtyIdOf: the session's machine's, or this
 * computer's of a session on another machine, Command buttons v1) in place
 * of the session's terminal, which is hidden then. TerminalView marks its
 * pane with data-terminal-session (the PTY id) and the one pane on screen
 * with data-terminal-active, as the Ctrl+Alt+R handler below reads them. The
 * id is compared as a value, never put into a selector.
 */
function partnerOnScreen(sessionId: string): PartnerPlace | null {
  const panes = Array.from(document.querySelectorAll('[data-terminal-session]'))
  for (const place of PARTNER_PLACES) {
    const partnerId = partnerPtyIdOf(sessionId, place)
    if (panes.some((el) => el.getAttribute('data-terminal-session') === partnerId && el.hasAttribute('data-terminal-active'))) return place
  }
  return null
}

/**
 * Whether an image paste press belongs to the element it was pressed in, so
 * the outside paste leaves it alone (2.1.3-beta.21 final read, F-2).
 *  - Inside a terminal (.xterm), on every OS: where the session's CLI takes
 *    the paste, the terminal's own capture handler (terminalKeybindings.ts)
 *    has claimed the press already; anywhere else there (a plain terminal,
 *    the partner shell, a tab on the old SSH path) the key is the terminal's
 *    own. On Windows and Linux xterm consumes Alt+V, so it never gets here;
 *    on a Mac, with macOptionIsMeta off, xterm leaves Option+letter to the
 *    browser to type, and the press bubbles to this listener.
 *  - In a text field, on a Mac only: Option+V types a character there (the
 *    square root sign on a US layout). On Windows and Linux Alt+V types
 *    nothing in a field and pastes into the active session, as in beta.20.
 */
function pressBelongsToFocus(target: EventTarget | null): boolean {
  const t = target as Element | null
  if (t?.closest?.('.xterm')) return true
  return window.electronPlatform === 'darwin'
    && !!t?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
}

/**
 * Global keyboard shortcuts (configurable via settings).
 */
export function useKeyboardShortcuts(
  activeSessionId: string | null,
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>,
  setView: (view: ViewType) => void,
  // The active main-pane view and the open page tabs, so the tab shortcuts
  // cycle the WHOLE strip (sessions + page tabs), not sessions alone.
  view: ViewType,
  openPageTabs: ViewType[],
  closePageTab: (v: ViewType) => void,
) {
  useEffect(() => {
    // One ordered tab list: sessions first (their order), then the open page
    // tabs (open order) — the same order the TabBar renders.
    type Tab = { kind: 'session'; id: string } | { kind: 'page'; view: ViewType }
    // The strip's own order: its session tabs follow the sidebar's order
    // (lane V3, lib/sessionOrder.ts), so Ctrl+1 is the first tab drawn.
    const buildTabs = (): Tab[] => [
      ...sidebarSessionOrder(useSessionStore.getState().sessions, useConfigStore.getState()).map((s) => ({ kind: 'session' as const, id: s.id })),
      ...openPageTabs.map((v) => ({ kind: 'page' as const, view: v })),
    ]
    const activateTab = (t: Tab) => {
      if (t.kind === 'session') { useSessionStore.getState().setActiveSession(t.id); setView('sessions') }
      else setView(t.view)
    }
    const activeTabIndex = (tabs: Tab[]): number =>
      view === 'sessions'
        ? tabs.findIndex((t) => t.kind === 'session' && t.id === useSessionStore.getState().activeSessionId)
        : tabs.findIndex((t) => t.kind === 'page' && t.view === view)
    /**
     * The tab chords: Next/Previous tab (Ctrl+Tab and Ctrl+Shift+Tab, or
     * their rebinds) cycle the whole strip, and Ctrl+1-9 jump to the Nth tab
     * in it (sessions then page tabs). True when `e` is one of them that
     * this phase takes. Ctrl+1-9 with Alt or Meta is not one: those keys stay
     * the terminal's. A binding with Ctrl in it is taken in the CAPTURE phase
     * (`captured`), before a terminal sees the key; one without (the
     * recorder takes any key) is heard on the bubble phase, so a terminal or a
     * text field that wants that key keeps it.
     */
    const switchTab = (e: KeyboardEvent, shortcuts: Record<string, string>, captured: boolean): boolean => {
      const withCtrl = (binding: string | undefined): boolean => !!binding && binding.split('+').includes('Ctrl')
      const isNext = matchesShortcut(e, shortcuts.nextSession)
      const isPrev = matchesShortcut(e, shortcuts.prevSession)
      // A page that is hidden has everything it drew inside it hidden, but not
      // what it portalled onto document.body (a modal): that would stay on
      // screen over another tab, with its Escape and focus trap let go. So the
      // chords wait while a modal holds the overlay count; they are still taken,
      // so the key does not reach the field in front. Close it first.
      const overlayHeld = usePaneOcclusionStore.getState().overlays > 0
      if ((isNext && withCtrl(shortcuts.nextSession) === captured) || (isPrev && withCtrl(shortcuts.prevSession) === captured)) {
        if (overlayHeld) return true
        const tabs = buildTabs()
        const idx = activeTabIndex(tabs)
        if (tabs.length > 1 && idx >= 0) {
          const nextIdx = isNext ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length
          activateTab(tabs[nextIdx])
        }
        return true
      }
      if (captured && e.ctrlKey && !e.altKey && !e.metaKey && e.key.length === 1 && e.key >= '1' && e.key <= '9') {
        if (overlayHeld) return true
        const idx = parseInt(e.key) - 1
        const tabs = buildTabs()
        if (idx < tabs.length) activateTab(tabs[idx])
        return true
      }
      return false
    }

    const handleKeyDown = async (e: KeyboardEvent) => {
      // The onboarding overlay covers the whole shell: a global shortcut
      // firing under it would act on invisible UI (close a session, switch
      // sessions, paste into a hidden prompt), so suppress them until the
      // flow settles. Same gate expression as App.tsx's bootGate input.
      if (deriveOnboarding(useAppMetaStore.getState().meta, {}).due) return
      // The same for the Codex introduction's takeover and its replay (WP2
      // commit 6f): they cover the whole shell too.
      if (useHelloCodexStore.getState().open !== null) return
      // MERGE over the defaults, never substitute: a persisted map predating a
      // release lacks that release's new actions, and `|| DEFAULT_SHORTCUTS`
      // only helps when the whole object is absent — every existing user would
      // have the new chord silently dead (#503 review; StageEmptyState already
      // merges this way).
      const shortcuts = { ...DEFAULT_SHORTCUTS, ...(useSettingsStore.getState().settings.keyboardShortcuts || {}) }

      // Close current tab: a page tab closes the page; a session tab routes
      // through the End-vs-Leave-running choice.
      if (matchesShortcut(e, shortcuts.closeSession)) {
        e.preventDefault()
        if (view !== 'sessions') closePageTab(view)
        else if (activeSessionId) requestCloseSession(activeSessionId)
      }
      // Next/Previous tab and Ctrl+1-9: the chords with Ctrl live in the
      // CAPTURE-phase listener below, with the glyph chord, for the same
      // reason (switchTab); a rebind with no Ctrl in it is heard here.
      if (switchTab(e, shortcuts, false)) e.preventDefault()
      // Toggle sidebar
      if (matchesShortcut(e, shortcuts.toggleSidebar)) {
        e.preventDefault()
        setSidebarOpen(prev => !prev)
      }
      // (Ctrl+Alt+G lives in the CAPTURE-phase listener below, not here: the
      // glyph shortcut is pressed while staring at a corrupted TERMINAL, and
      // with the terminal focused xterm consumes the keydown before it can
      // bubble to this listener — the one place the shortcut mattered was the
      // one place it never fired.)
      // NOTE: rename (F2) is handled in Sidebar so it edits the active session
      // in the Active Sessions list (only when the sidebar is visible), not the
      // tab. Tab double-click / right-click still edit the tab inline.
      // Paste clipboard image (ADR-032; plan 2.1.3-beta.21 phase 2, 2.1.4):
      // Alt+V with the focus outside the terminal (a focused terminal's own
      // capture handler takes it in a Claude Code or Codex session:
      // terminalKeybindings.ts). The pane on screen when it is pressed is the
      // target. The partner view and a plain terminal get Alt+V as a key, ESC v,
      // for the program there (plan Q3); a Claude Code or Codex session is
      // reported to main, which reads the clipboard, writes a picture only when
      // it has to and sends the CLI's own paste key, then the sentence and
      // Enter (utils/imagePaste.ts). No path is typed anywhere.
      if (matchesImagePasteShortcut(e, shortcuts.pasteImage)) {
        if (pressBelongsToFocus(e.target)) return
        e.preventDefault()
        const sessionId = useSessionStore.getState().activeSessionId
        if (sessionId) pasteImageFromOutside(sessionId, partnerOnScreen(sessionId))
      }
    }

    // Capture a glyph-corruption diagnostic (#374): the moment a user sees
    // characters go missing while backgrounds stay, this saves the always-on
    // atlas event ring + a window screenshot and reveals them to share. Fixed
    // action, not per-session, so it fires whatever the active view (one
    // residual gap: focus inside the browser pane's own WebContents keeps keys
    // there — only Escape is forwarded) — and on
    // the CAPTURE phase, because the natural moment to press it is with the
    // corrupted terminal FOCUSED, where xterm's own key handling stops the
    // event before a bubble listener ever hears it (the beta.17 "Ctrl+Alt+G
    // does nothing" report; same arbitration as the tip card's Escape).
    // Guard AltGraph: on international layouts AltGr reports ctrlKey && altKey,
    // so a bare Ctrl+Alt+<key> binding would swallow AltGr text entry into the
    // terminal. Skip when AltGr is really down (#399 ADR-009 pass).
    const handleCapturePhase = (e: KeyboardEvent) => {
      // Same onboarding-overlay suppression as handleKeyDown: a diagnostic
      // capture under the covered shell would screenshot the overlay.
      if (deriveOnboarding(useAppMetaStore.getState().meta, {}).due) return
      if (useHelloCodexStore.getState().open !== null) return
      // The Settings shortcut recorder / Test box must WIN over this capture
      // listener, or the chord can never be re-recorded or tested (pressing it
      // in the Test box would fire a real capture — disk write + Explorer
      // reveal — instead of reporting a match). Those boxes carry
      // data-shortcut-capture; yield to them.
      if ((e.target as Element | null)?.closest?.('[data-shortcut-capture]')) return
      // Merge over defaults for the same reason as handleKeyDown: a persisted
      // pre-release map must not leave newer chords dead.
      const shortcuts = { ...DEFAULT_SHORTCUTS, ...(useSettingsStore.getState().settings.keyboardShortcuts || {}) }
      // The tab chords, heard here in the CAPTURE phase (2.1.3-beta.33's VM
      // review, finding 3): with a terminal focused, xterm turns Ctrl+3 to
      // Ctrl+8 into control bytes (Ctrl+3 is Escape, which interrupts a
      // turn) and Ctrl+Tab into a Tab, and stops the event, so the bubble
      // listener never heard them. Ctrl+1, Ctrl+2 and Ctrl+9 worked only
      // because xterm maps nothing to them (@xterm/xterm Keyboard.ts) and
      // lets them bubble. Claimed here, before the terminal, every one of
      // them switches tab from anywhere; every other key still reaches it.
      if (switchTab(e, shortcuts, true)) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (matchesShortcut(e, shortcuts.captureGlyphDiagnostic) && !e.getModifierState?.('AltGraph')) {
        // Consume repeats but never act on them: each fire is a disk write +
        // Explorer reveal, and an unconsumed repeat would stream the chord's
        // xterm encoding (ESC + ctrl-char) into the pty instead.
        e.preventDefault()
        e.stopPropagation()
        if (e.repeat) return
        void captureGlyphDiagnostic(useSessionStore.getState().activeSessionId)
      }
      // Repaint + geometry re-sync (#503): pressed while staring at a pane
      // something printed over — same capture-phase + AltGr reasoning as the
      // glyph capture above.
      if (matchesShortcut(e, shortcuts.repaintTerminal) && !e.getModifierState?.('AltGraph')) {
        // Same repeat rule: consumed, not acted on — a held chord auto-repeats
        // ~16Hz and each fire is a pty resize pair.
        e.preventDefault()
        e.stopPropagation()
        if (e.repeat) return
        // Repair the terminal the chord was pressed IN, resolved by DOM
        // ancestry: the focused pane may be the partner shell or an alt pane,
        // registered under its own key — the active session id alone would
        // nudge a hidden pty. With focus outside any terminal, the pane
        // actually on screen (data-terminal-active — at most one) is the
        // target; the bare active id is the last resort.
        const from = (e.target as Element | null)?.closest?.('[data-terminal-session]')
        const sid = from?.getAttribute('data-terminal-session')
          || document.querySelector('[data-terminal-session][data-terminal-active]')?.getAttribute('data-terminal-session')
          || useSessionStore.getState().activeSessionId
        if (sid) requestResync(sid)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keydown', handleCapturePhase, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keydown', handleCapturePhase, true)
    }
    // view / openPageTabs / closePageTab / setView are read in the closure; keep
    // the listener bound to their current values so tab cycling stays correct.
  }, [activeSessionId, view, openPageTabs, closePageTab, setView, setSidebarOpen])
}
