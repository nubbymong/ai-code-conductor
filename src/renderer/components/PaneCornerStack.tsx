import React from 'react'

/**
 * The top-right corner of a tab's main terminal pane: one column for every
 * card drawn there. The cards used to park themselves, each at its own
 * `absolute top-2 right-2 z-30`: with two up at once (the Switch Account
 * notes on Claude Code's account prompt, and the restore notice after an
 * update) they sat at the same corner at the same level, and the later one in
 * the page painted over the first and hid its actions (lane UH recheck). Here
 * the cards are plain children, stacked from the corner down with 8 px
 * between them and their right edges level, so every one is seen. The first
 * child is nearest the corner.
 *
 * The column takes no clicks of its own (a pane it stands over keeps its
 * terminal reachable beside a narrow card and between two); each card does.
 * It is as wide as its widest card, at most 70% of the pane, and a card never
 * grows past it. With no card up it is empty and has no size. The parent
 * pane is `relative` (App.tsx's PaneFade).
 */
export function PaneCornerStack({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      className="absolute top-2 right-2 z-30 flex flex-col items-end gap-2 max-w-[70%] pointer-events-none [&>*]:pointer-events-auto"
      data-testid="pane-corner-stack"
    >
      {children}
    </div>
  )
}
