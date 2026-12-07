// The Accounts dashboard's contexts (2.1.3-beta.31,
// nubbymong/aicc_planning#534, points 2 and 3), in place of the old Provider
// and Sort controls: "Availability" (the default: available and in-use
// accounts) with its "Hide in use" switch, "All", then the user's saved views
// and "New view". The pressed overview tile shows as a token beside them,
// naming the provider, and its x returns to every provider. With many views
// the row scrolls sideways (open point 11).
import React from 'react'
import type { AccountContext, AccountView as SavedView } from '../../../shared/account-views'
import { PROVIDER_NAMES } from '../../provider-names'

function Chip({ pressed, onClick, children, testId, title }: { pressed: boolean; onClick: () => void; children: React.ReactNode; testId: string; title?: string }) {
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

export function Contexts({ context, views, editingId, onChange, onNewView, onEditView }: {
  context: AccountContext
  views: readonly SavedView[]
  /** The view open in the bar's editor ('new' for one being made), if any. */
  editingId?: string | null
  onChange: (context: AccountContext) => void
  onNewView: () => void
  /** A saved view pressed while it is already shown: open it in the editor. */
  onEditView: (id: string) => void
}) {
  const kind = context.kind
  const provider = context.providerId
  return (
    <div className="flex items-center gap-2 min-w-0" data-testid="accounts-contexts">
      <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto py-0.5" role="group" aria-label="Contexts" data-testid="accounts-contexts-row">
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
      {provider && (
        <span
          className="h-7 pl-2.5 pr-1 rounded-[7px] border inline-flex items-center gap-1 text-[12px] whitespace-nowrap shrink-0"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          data-testid="accounts-provider-token"
        >
          {PROVIDER_NAMES[provider] ?? provider}
          <button
            type="button"
            aria-label={`Show every provider, not only ${PROVIDER_NAMES[provider] ?? provider}`}
            onClick={() => onChange({ ...context, providerId: undefined })}
            className="w-5 h-5 rounded inline-flex items-center justify-center focus-ring"
            style={{ color: 'var(--text-muted)' }}
            data-testid="accounts-provider-token-clear"
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </span>
      )}
    </div>
  )
}
