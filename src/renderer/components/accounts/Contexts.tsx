// The Accounts dashboard's contexts (2.1.3-beta.31,
// points 2 and 3), in place of the old Provider
// and Sort controls: "Availability" (the default: available and in-use
// accounts) with its "Hide in use" switch, "All", then the user's saved views
// and "New view". With many views the row scrolls sideways (open point 11).
// After the row, outside its scroll, 2.1.3-beta.40's harness chips: while the
// page holds accounts of two assistants, one chip each (its logo and its
// one-word name); a press lists only that assistant's accounts, a press on the
// pressed one lists both again. The chip is the saved context's providerId,
// the field beta.31's overview tile pressed; the tile went in beta.32 and the
// token that named it goes with these chips. A hairline sets the group apart
// (a second choice, not another view); the last chip let go takes the group
// with it, and the focus goes on to the row's last chip, not to the body.
import React, { useRef } from 'react'
import type { AccountContext, AccountView as SavedView } from '../../../shared/account-views'
import type { ProviderId } from '../../../shared/providers'
import { useOnChangeLayout } from '../../stores/paneOcclusionStore'
import { harnessName } from '../sidebar/Badges'
import { AccountsHarnessMark } from './AccountCard'

export function Chip({ pressed, onClick, children, testId, title }: { pressed: boolean; onClick: () => void; children: React.ReactNode; testId: string; title?: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      title={title}
      className="h-7 px-2.5 rounded-[7px] border text-[12px] whitespace-nowrap shrink-0 focus-ring transition-colors"
      style={{
        borderColor: pressed ? 'var(--brand)' : 'var(--border-subtle)',
        background: pressed ? 'var(--surface-overlay)' : 'transparent',
        color: pressed ? 'var(--text-primary)' : 'var(--text-secondary)',
      }}
      data-testid={testId}
    >
      {children}
    </button>
  )
}

export function Contexts({ context, views, harnesses, editingId, onChange, onNewView, onEditView }: {
  context: AccountContext
  views: readonly SavedView[]
  /** The assistants the page can list one of at a time, in display order: the
   *  ones that hold an account, and the one the context filters by. The chips
   *  are drawn only for two or more. */
  harnesses: readonly ProviderId[]
  /** The view open in the bar's editor ('new' for one being made), if any. */
  editingId?: string | null
  onChange: (context: AccountContext) => void
  onNewView: () => void
  /** A saved view pressed while it is already shown: open it in the editor. */
  onEditView: (id: string) => void
}) {
  const kind = context.kind
  const rowRef = useRef<HTMLDivElement>(null)
  const groupRef = useRef<HTMLDivElement>(null)
  // A chip pressed with the focus on it, and the group gone once the page has
  // drawn again (an assistant that holds nothing, let go): the focus was on
  // that chip and is lost to the window's body, so it goes to the row's last
  // chip. Keyed on the group going or coming, not run at every show of the page.
  const groupOpen = harnesses.length >= 2
  const focusBack = useRef(false)
  useOnChangeLayout(() => {
    if (!focusBack.current) return
    focusBack.current = false
    const lost = !document.activeElement || document.activeElement === document.body
    if (!groupOpen && lost) rowRef.current?.querySelector<HTMLElement>('[data-testid="accounts-new-view"]')?.focus()
  }, [groupOpen])
  const press = (id: ProviderId) => {
    focusBack.current = !!groupRef.current?.contains(document.activeElement)
    onChange({ ...context, providerId: context.providerId === id ? undefined : id })
  }
  return (
    <div className="flex items-center gap-2 min-w-0" data-testid="accounts-contexts">
      <div ref={rowRef} className="flex items-center gap-1.5 min-w-0 overflow-x-auto py-0.5" role="group" aria-label="Contexts" data-testid="accounts-contexts-row">
        <Chip pressed={kind === 'availability'} onClick={() => onChange({ ...context, kind: 'availability', viewId: undefined })} testId="accounts-context-availability">Availability</Chip>
        {kind === 'availability' && (
          <button
            type="button"
            role="switch"
            aria-checked={!!context.hideInUse}
            onClick={() => onChange({ ...context, hideInUse: !context.hideInUse })}
            className="h-7 px-2 rounded-[7px] inline-flex items-center gap-1.5 text-[12px] whitespace-nowrap shrink-0 focus-ring"
            style={{ color: 'var(--text-secondary)' }}
            data-testid="accounts-hide-in-use"
          >
            <span
              className="relative inline-block w-6 h-3.5 rounded-full transition-colors"
              style={{ background: context.hideInUse ? 'var(--brand)' : 'var(--surface2, var(--border-strong))' }}
              aria-hidden
            >
              <span className="absolute top-0.5 w-2.5 h-2.5 rounded-full transition-all" style={{ left: context.hideInUse ? 12 : 2, background: 'var(--surface-stage)' }} />
            </span>
            Hide in use
          </button>
        )}
        <Chip pressed={kind === 'all'} onClick={() => onChange({ ...context, kind: 'all', viewId: undefined })} testId="accounts-context-all">All</Chip>
        {views.map((v) => {
          const shown = kind === 'view' && context.viewId === v.id
          return (
            <Chip
              key={v.id}
              pressed={shown || editingId === v.id}
              onClick={() => (shown ? onEditView(v.id) : onChange({ ...context, kind: 'view', viewId: v.id }))}
              title={shown ? 'Edit this view' : undefined}
              testId={`accounts-context-view-${v.id}`}
            >
              {v.name}
            </Chip>
          )
        })}
        <Chip pressed={editingId === 'new'} onClick={onNewView} testId="accounts-new-view">New view</Chip>
      </div>
      {groupOpen && (
        <>
          <span aria-hidden className="w-px h-4 shrink-0" style={{ background: 'var(--border-subtle)' }} data-testid="accounts-harness-divider" />
          <div ref={groupRef} className="flex items-center gap-1.5 shrink-0" role="group" aria-label="Assistant" data-testid="accounts-harness-filters">
            {harnesses.map((id) => (
              <Chip
                key={id}
                pressed={context.providerId === id}
                onClick={() => press(id)}
                testId={`accounts-harness-filter-${id}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <AccountsHarnessMark providerId={id} decorative />
                  {harnessName(id)}
                </span>
              </Chip>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
