// The Model and Effort fields of the config editor (2.1.3-beta.39; the
// approved mockup's pair, menus 15 and 42, ADR-053): the same two menus the
// status strip draws, fed by the same member of the harness's descriptor
// (modelControl), over a start record built from the draft. A pick is saved
// for the next start (the member's own `nextStart` answer), read back through
// the harness's configForm and written to the draft; nothing is typed into
// any terminal. A harness that is off, so with no record, shows a held field.
import React, { useState } from 'react'
import { ItemMenu } from '../ui/ItemMenu'
import { MENU_WORDS } from '../ui/menuWords'
import { effortMenu, modelMenu, NOT_ON_THIS_MODEL } from '../strip/ModelEffortControls'
import { Caret } from '../ui/DialogFormParts'
import { getRendererProvider } from '../../providers/core'
import type { Session, SessionModelControl } from '../../stores/sessionStore'
import type { ModelRegistry } from '../../../shared/model-registry'
import { setValues, type Draft } from './draft'

type Control = SessionModelControl

export function ModelEffortFields({ d, update, registry, record }: {
  d: Draft
  update: (f: (d: Draft) => Draft) => void
  registry: ModelRegistry
  /** The draft as a record that has not started; null while its harness is off. */
  record: Session | null
}) {
  const [menu, setMenu] = useState<{ which: 'model' | 'effort'; at: HTMLElement } | null>(null)
  if (d.harness === 'terminal') return null
  const provider = getRendererProvider(d.harness)
  const member = provider.modelControl as unknown as Control | undefined
  const form = provider.configForm
  if (!member || !form) return null

  const now = record ? member.current(registry, record) : null
  const rows = record ? member.models(registry, record) : []
  const levels = record ? member.levels(registry, record) : []

  const apply = (a: ReturnType<Control['applyModel']>) => {
    if (!record || a.kind !== 'nextStart') return
    const read = form.fromRecord({ ...record, ...a.save })
    update((x) => setValues(x, registry, { model: read.model, effort: read.effort }))
  }
  const pickModel = (id: string) => { if (record) apply(member.applyModel(registry, record, id)); setMenu(null) }
  const pickLevel = (id: string) => { if (record) apply(member.applyLevel(registry, record, id)); setMenu(null) }

  const modelWord = now?.name ?? MENU_WORDS.default
  const effortWord = now ? (levels.find((l) => l.id === now.level)?.label ?? MENU_WORDS.default) : '\u2014'
  const noLevels = !!record && levels.length === 0

  return (
    <div className="ce-two">
      <div className="cb-field" data-ux-id="field-model">
        <div className="ce-labrow"><span className="cb-lab">Model</span></div>
        <button
          type="button"
          className="cb-input ce-sel focus-ring"
          style={{ textAlign: 'left' }}
          disabled={!record}
          aria-haspopup="menu"
          aria-expanded={menu?.which === 'model'}
          onClick={(e) => setMenu(menu?.which === 'model' ? null : { which: 'model', at: e.currentTarget })}
          data-testid="model-control"
          data-user-text
        >
          {modelWord}
          <Caret />
        </button>
        {record && now && menu?.which === 'model' && <ItemMenu label="Model" items={modelMenu(rows, now, pickModel)} at={menu.at} onClose={() => setMenu(null)} testId="model-menu" />}
      </div>
      <div className="cb-field" data-ux-id="field-effort">
        <div className="ce-labrow"><span className="cb-lab">Effort</span></div>
        <button
          type="button"
          className="cb-input ce-sel ce-eff focus-ring"
          style={{ textAlign: 'left' }}
          disabled={!record || noLevels}
          title={noLevels ? NOT_ON_THIS_MODEL : undefined}
          aria-haspopup="menu"
          aria-expanded={menu?.which === 'effort'}
          onClick={(e) => setMenu(menu?.which === 'effort' ? null : { which: 'effort', at: e.currentTarget })}
          data-testid="effort-control"
          data-user-text
        >
          {effortWord}
          <Caret />
        </button>
        {record && now && menu?.which === 'effort' && <ItemMenu label="Effort" items={effortMenu(levels, now, pickLevel)} at={menu.at} onClose={() => setMenu(null)} testId="effort-menu" />}
      </div>
    </div>
  )
}
