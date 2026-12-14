import React, { useEffect, useRef, useState } from 'react'
import { useSettingsStore } from '../../stores/settingsStore'
import { MenuTick } from '../ui/MenuTick'

/**
 * The sidebar's compact view (2.1.3-beta.33 lane SB; the approved "Sidebar
 * and title bar" mockup v8, canvas 5b62f2d2c19a90a247b94b0e). One setting,
 * `sidebarCompact`, persisted with the rest; turned on and off from the
 * sidebar's right-click menu ("Compact view", ticked) and from Settings
 * ("Compact sidebar", a switch). The change is a fade: the panel goes, and
 * comes back at its new scale; under reduced motion it is at once.
 */

/** How long the panel is faded before the scale changes (v8 density()). */
export const DENSITY_SWAP_MS = 170

/** The compact setting, and its flip. */
export function useSidebarCompact(): [boolean, () => void] {
  const compact = useSettingsStore((s) => s.settings.sidebarCompact === true)
  const flip = () => {
    const now = useSettingsStore.getState().settings.sidebarCompact === true
    void useSettingsStore.getState().updateSettings({ sidebarCompact: !now })
  }
  return [compact, flip]
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * The scale the sidebar draws, a moment behind the setting: while it is
 * `swapping` the panel is faded out, then the scale changes and it fades
 * back. At once under reduced motion, and when the saved setting is read at
 * start: the panel is drawn before the settings are loaded, and a saved
 * Compact view must not fade out and back at every launch (review finding).
 */
export function useDensitySwap(compact: boolean): { density: 'compact' | 'normal'; swapping: boolean } {
  const want = compact ? 'compact' : 'normal'
  // Not loaded yet: what the setting says is not known (the store's default).
  const loaded = useSettingsStore((s) => s.isLoaded !== false)
  const [density, setDensity] = useState<'compact' | 'normal'>(want)
  const [swapping, setSwapping] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wasLoaded = useRef(loaded)
  useEffect(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const justLoaded = loaded && !wasLoaded.current
    wasLoaded.current = loaded
    if (want === density) { setSwapping(false); return }
    if (!loaded || justLoaded || prefersReducedMotion()) { setDensity(want); setSwapping(false); return }
    setSwapping(true)
    timer.current = setTimeout(() => { timer.current = null; setDensity(want); setSwapping(false) }, DENSITY_SWAP_MS)
    // density is what is drawn; only the wanted scale (or the setting
    // arriving) starts a swap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, loaded])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  return { density, swapping }
}

/** A menu's "Compact view" item, ticked while it is on: the last item of a
 *  sidebar menu, under a line when the menu has items of its own. */
export function CompactViewItem({ onDone, separated }: { onDone: () => void; separated?: boolean }) {
  const [compact, flip] = useSidebarCompact()
  return (
    <>
      {separated && <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} role="separator" />}
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={compact}
        onClick={() => { flip(); onDone() }}
        data-testid="menu-compact-view"
        className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] transition-colors flex items-center justify-between gap-3"
        style={{ color: 'var(--text-primary)' }}
      >
        <span>Compact view</span>
        <MenuTick on={compact} />
      </button>
    </>
  )
}
