import { useId, useMemo, type ReactNode } from 'react'
import { FlowIcon } from '../../page-tab-meta'
import { Board } from './Board'
import { Inspector } from './Inspector'
import { usePreviewState } from './usePreviewState'
import { Icon } from './Icons'
import { ui, chapters, overview, nextLabel, stepCount, project, snapshot, type Selection } from './scenario'
import './orchestration-preview.css'

// `actions`: what the page puts at the end of the header (Earlier agents, Close). The pane itself needs nothing.
export function OrchestrationPreview({ actions }: { actions?: ReactNode } = {}) {
  const { root, step, go, selection, select, close, back, nested, overlay } = usePreviewState()
  const frame = useMemo(() => snapshot(step), [step])
  const chapter = chapters[step]
  const last = step === chapters.length - 1
  const inspectorId = useId()
  const common = { frame, selection, select, inspectorId }
  const next = nextLabel(step)
  const modal = overlay && selection !== 'project'
  const shortcut = (dest: Selection, icon: 'plan' | 'people' | 'chat', label: string) => (
    <button onClick={() => select(dest)} aria-controls={inspectorId} aria-expanded={selection === dest}>
      <Icon name={icon} />
      {label}
    </button>
  )
  return (
    <div
      ref={root}
      className="nc"
      onKeyDown={(e) => {
        // Only a key sent from inside the pane. A dialog the page draws on the body (Earlier agents) is outside
        // this box, but React still bubbles its keys here: they are the dialog's, not the detail's.
        if (!e.currentTarget.contains(e.target as Node)) return
        if (e.key === 'Escape' && selection !== 'project') {
          e.stopPropagation()
          close()
        }
      }}
    >
      <div className="nc-header">
        <header className="nc-bar">
          <FlowIcon size={19} strokeWidth={1.65} />
          <h1>{project.heading}</h1>
          <span>{ui.guidedWalkthrough}</span>
          {overlay && (
            <button
              className="nc-guide"
              aria-label={ui.guide}
              onClick={() => (selection === 'guide' ? close() : select('guide'))}
              aria-controls={inspectorId}
              aria-expanded={selection === 'guide'}
            >
              <Icon name="info" size={14} />
              <span className="nc-guide-label">{ui.guide}</span>
            </button>
          )}
          {actions && <div className="nc-bar-end">{actions}</div>}
        </header>
        <nav
          className="nc-chapters"
          data-testid="orchestration-chapters"
          aria-label={ui.walkthroughChapters}
          onKeyDown={(e) => {
            const focused = Array.from(e.currentTarget.querySelectorAll('button')).indexOf(
              e.target as HTMLButtonElement,
            )
            const dest = (
              {
                ArrowLeft: focused - 1,
                ArrowRight: focused + 1,
                Home: 0,
                End: chapters.length - 1,
              } as Record<string, number>
            )[e.key]
            if (!Number.isInteger(dest) || dest < 0 || dest >= chapters.length) return
            e.preventDefault()
            e.currentTarget.querySelectorAll('button')[dest].focus()
            go(dest)
          }}
        >
          {chapters.map((item, i) => (
            <button key={item.label} data-testid={`orchestration-chapter-${i + 1}`} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>
              <span>{i + 1}</span> {item.label}
            </button>
          ))}
        </nav>
      </div>
      <div className="nc-main">
        <div className="nc-centre" inert={modal}>
          <div className="nc-project">
            <button
              data-home
              aria-controls={inspectorId}
              aria-expanded={selection === 'summary'}
              onClick={() => select('summary')}
              aria-label={ui.project + ' · ' + project.name}
            >
              <span className="nc-emblem">
                <Icon name="layers" size={24} />
              </span>
              <span>
                <small>{ui.project}</small>
                <b>{project.name}</b>
              </span>
            </button>
            <button
              className="nc-plan-name"
              aria-controls={inspectorId}
              aria-expanded={selection === 'plan'}
              onClick={() => select('plan')}
            >
              <span>
                <small>{ui.plan}</small>
                <b>{project.plan}</b>
              </span>
            </button>
            <nav aria-label={ui.inspectProject}>
              {shortcut('plan', 'plan', ui.plan)}
              {shortcut('directory', 'people', ui.peopleMachines)}
              {shortcut('messages', 'chat', ui.messages)}
            </nav>
          </div>
          <div className="nc-scroll">
            <div className="nc-intro" aria-live="polite" aria-atomic="true">
              <h2>{chapter.title}</h2>
              <p>{chapter.lead}</p>
            </div>
            <Board {...common} />
          </div>
        </div>
        <Inspector {...common} {...{ close, back, nested }} />
      </div>
      <div className="nc-bottom">
        <div className="nc-controls">
          <button
            data-prev
            disabled={step === 0}
            onClick={(e) => {
              if (step === 1) root.current?.querySelector<HTMLButtonElement>('.nc-chapters button')?.focus()
              else e.currentTarget.focus()
              go(step - 1)
            }}
          >
            <Icon name="back" />
            {ui.previous}
          </button>
          <span>{stepCount(step)}</span>
          <span className="nc-phase">{frame.started ? ui.execution : ui.preparation}</span>
          <button className="nc-next" aria-label={next} onClick={() => go(last ? 0 : step + 1)}>
            {next}
            <Icon name={last ? 'again' : 'right'} size={18} />
          </button>
        </div>
        <footer>
          <span>{overview(frame)}</span>
          <span>{project.footnote}</span>
        </footer>
      </div>
    </div>
  )
}
