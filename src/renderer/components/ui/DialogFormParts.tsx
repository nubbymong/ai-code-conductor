// The form parts the app's two short dialogs share: the New button dialog
// (CommandDialog.tsx) and the config editor (ConfigEditor.tsx). They were the
// button dialog's own, and move here with their DOM, classes, test ids and ux
// ids unchanged, so the editor draws the approved More line and fold, the
// switch, the colour dots, the argument chips and the kind switch as the
// button dialog draws them (parts are shared, never copied). Styles:
// styles.css .cb-*.
import React from 'react'

/** A list row's remove mark, as an argument chip's. */
export const REMOVE_X = <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><line x1="1" y1="1" x2="7" y2="7" /><line x1="7" y1="1" x2="1" y2="7" /></svg>

export const Caret = () => (
  <svg className="cb-caret" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
)

/** A row of More: its name, then what it holds; `under`, a control too wide
 *  to sit beside the name, on the row's line under it. */
export function MoreRow({ name, uxId, testId, disabled, children, under, after, title }: { name: string; uxId: string; testId?: string; disabled?: boolean; children: React.ReactNode; under?: React.ReactNode; after?: React.ReactNode; title?: string }) {
  return (
    <>
      <div className={under ? 'cb-mrow cb-mrow--under' : 'cb-mrow'} aria-disabled={disabled || undefined} title={title} data-ux-id={uxId} data-testid={testId}>
        <span className="cb-mrow-n">{name}</span>
        <span className="cb-mrow-e">{children}</span>
        {under && <span className="cb-mrow-u">{under}</span>}
      </div>
      {after}
    </>
  )
}

/** An on/off switch: a checkbox drawn as the app's switch (styles.css .cb-sw). */
export function Switch({ label, checked, disabled, onChange, testId, uxId, title }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; testId: string; uxId?: string; title?: string }) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="cb-sw"
      aria-label={label}
      aria-checked={checked}
      checked={checked}
      disabled={disabled}
      title={title}
      onChange={(e) => onChange(e.target.checked)}
      data-testid={testId}
      data-ux-id={uxId}
    />
  )
}

/** The compact native select of a row: the button dialog's .cb-pick .cb-select with its caret, `children` its options. `userText` marks the options as the user's own words for the no-sentence guard. */
export function NativeSelect({ value, onChange, label, children, disabled, testId, uxId, title, userText }: { value: string; onChange: (value: string) => void; label: string; children: React.ReactNode; disabled?: boolean; testId?: string; uxId?: string; title?: string; userText?: boolean }) {
  return (
    <span className="cb-select-at">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="cb-pick cb-select"
        aria-label={label}
        disabled={disabled}
        title={title}
        data-user-text={userText ? '' : undefined}
        data-testid={testId}
        data-ux-id={uxId}
      >
        {children}
      </select>
      <Caret />
    </span>
  )
}

/** The plus mark of an Add button. */
const PLUS = <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M6 2.5v7M2.5 6h7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>

/** An Add button of a row: a plus and one word. */
export function AddButton({ onClick, expanded, disabled, testId, uxId, title, children = 'Add' }: { onClick: () => void; expanded?: boolean; disabled?: boolean; testId?: string; uxId?: string; title?: string; children?: string }) {
  return (
    <button type="button" className="cb-pick" aria-expanded={expanded} disabled={disabled} title={title} onClick={onClick} data-testid={testId} data-ux-id={uxId}>
      {PLUS}
      <span>{children}</span>
    </button>
  )
}

/** One argument as a chip, with its remove mark. */
export function ArgChip({ text, onRemove, removeLabel, testId, title, tone }: { text: string; onRemove: () => void; removeLabel: string; testId?: string; title?: string; tone?: 'danger' | 'warn' }) {
  return (
    <span className="cb-arg" title={title} data-tone={tone} data-testid={testId}>
      {text}
      <button type="button" onClick={onRemove} aria-label={removeLabel}>{REMOVE_X}</button>
    </span>
  )
}

/** The line a row opens under it to type one more value: a field and its Add
 *  (Enter adds too). */
export function InlineAdd({ value, onChange, onAdd, placeholder, ariaLabel, mono = true, inputTestId, addTestId, addLabel = 'Add', type = 'text' }: { value: string; onChange: (v: string) => void; onAdd: () => void; placeholder?: string; ariaLabel: string; mono?: boolean; inputTestId?: string; addTestId?: string; addLabel?: string; type?: string }) {
  return (
    <div className="cb-mrow cb-mrow--in">
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onAdd() } }}
        className={mono ? 'cb-input cb-input--mono' : 'cb-input'}
        placeholder={placeholder}
        autoFocus
        aria-label={ariaLabel}
        data-testid={inputTestId}
      />
      <button type="button" onClick={onAdd} disabled={!value.trim()} className="cb-pick" data-testid={addTestId}>{addLabel}</button>
    </div>
  )
}

/** One segment of the kind switch. */
export interface KindItem {
  key: string
  word: string
  glyph: React.ReactNode
  disabled?: boolean
  /** Its hover; a segment that cannot be picked says why here. */
  title?: string
  testId?: string
  uxId?: string
}

/** The kind switch: a radio group of segments, one lit, the arrow keys moving
 *  between the ones that can be picked. `at` is the lit one's place, for a
 *  switch of a fixed three. The lit segment holds the tab stop; when it is off
 *  (a choice with nothing to pick, as the broadcast chooser's Remote with no
 *  remote session open) the first one that is on holds it, so the keyboard
 *  still has a way in, and an arrow key goes to the first or the last one that
 *  is on. `compact` (2.1.3-beta.42, the button dialog's Broadcast row): the
 *  switch of a row, 22 px high and a fixed width, beside the row's name; its
 *  focus ring is the full-strength inset one (styles.css .cb-kind--row).
 *  `onEnter` (2.1.3-beta.42, #819, review finding 1): a switch that sits
 *  beside a primary button (Announce's box) answers an Enter on one of its
 *  segments with that button, as a radio in a form does, and keeps the browser
 *  from pressing the segment again; a held key, or Enter with Shift, Alt, Ctrl
 *  or Meta, answers nothing (as the box's own field). Space and the
 *  arrow keys still pick. Without it the switch hears no Enter, as before. */
export function KindSwitch({ label, items, value, onPick, testId, uxId, compact, className, onEnter }: { label: string; items: readonly KindItem[]; value: string; onPick: (key: string) => void; testId?: string; uxId?: string; compact?: boolean; className?: string; onEnter?: () => void }) {
  const stop = (items.find((i) => i.key === value && !i.disabled) ?? items.find((i) => !i.disabled))?.key
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && onEnter && e.target instanceof Element && e.target.closest('[role="radio"]')) {
      e.preventDefault()
      // Enter with a modifier answers nothing, as the box's field does: Shift+Enter
      // there is "new line", so it must not send half a message from a segment.
      if (!e.repeat && !e.nativeEvent.isComposing && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) onEnter()
      return
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const open = items.filter((i) => !i.disabled)
    if (open.length === 0) return
    const here = open.findIndex((i) => i.key === value)
    const next = here === -1 ? open[e.key === 'ArrowRight' ? 0 : open.length - 1] : open[(here + (e.key === 'ArrowRight' ? 1 : open.length - 1)) % open.length]
    onPick(next.key)
    e.currentTarget.querySelector<HTMLElement>(`[data-kind="${next.key}"]`)?.focus()
  }
  return (
    <div className={`${compact ? 'cb-kind cb-kind--row' : 'cb-kind'}${className ? ` ${className}` : ''}`} role="radiogroup" aria-label={label} data-kind={value} data-at={Math.max(0, items.findIndex((i) => i.key === value))} onKeyDown={onKey} data-testid={testId} data-ux-id={uxId}>
      {items.map((i) => (
        <button
          key={i.key}
          type="button"
          role="radio"
          aria-checked={value === i.key}
          aria-disabled={i.disabled || undefined}
          disabled={i.disabled}
          tabIndex={stop === i.key ? 0 : -1}
          title={i.title}
          className="cb-seg focus-ring"
          onClick={() => onPick(i.key)}
          data-kind={i.key}
          data-testid={i.testId}
          data-ux-id={i.uxId}
        >
          {i.glyph}
          <span>{i.word}</span>
        </button>
      ))}
    </div>
  )
}

/** The More line (its name, a caret, and while it is closed the names of what
 *  it holds) and the fold under it, holding one tray. */
export function MoreSection({ id, open, onToggle, held, attention, children, testId, uxId, holdsTestId, holdsUxId, foldTestId, trayUxId }: {
  id: string
  open: boolean
  onToggle: () => void
  held: readonly string[]
  /** A state inside the fold that holds Save (the config editor's): while the fold is shut, its word stands on the line. */
  attention?: { word: string; title?: string; tone?: 'warn' | 'danger' }
  children: React.ReactNode
  testId?: string
  uxId?: string
  holdsTestId?: string
  holdsUxId?: string
  foldTestId?: string
  trayUxId?: string
}) {
  return (
    <>
      <button type="button" className="cb-more-line focus-ring" aria-expanded={open} aria-controls={id} onClick={onToggle} data-testid={testId} data-ux-id={uxId}>
        <span className="cb-lab">More</span>
        <span className="cb-exp" aria-hidden="true"><svg viewBox="0 0 12 12" focusable="false"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg></span>
        {!open && held.length > 0 && (
          <span className="cb-holds" data-testid={holdsTestId} data-ux-id={holdsUxId}>
            {held.map((name) => <span key={name}>{name}</span>)}
          </span>
        )}
        {!open && attention && <span className="nd-state" data-tone={attention.tone ?? 'warn'} title={attention.title} data-ux-id="more-state">{attention.word}</span>}
      </button>
      <div className="cb-fold" id={id} data-open={open ? '' : undefined} data-testid={foldTestId}>
        <div>
          <div className="cb-tray" data-ux-id={trayUxId}>{children}</div>
        </div>
      </div>
    </>
  )
}

/** One colour dot of a picker. */
export interface DotItem {
  /** What a press picks. */
  key: string
  colour: string
  name: string
  on: boolean
  uxId?: string
  /** `data-colour`, for the button dialog's own tests. */
  dataColour?: string
  /** The None dot, drawn as a ring with a stroke. */
  none?: boolean
  testId?: string
}

/** The colour dots: a radio group, one ringed. */
export function ColourDots({ label = 'Colour', items, onPick, testId, uxId }: { label?: string; items: readonly DotItem[]; onPick: (key: string) => void; testId?: string; uxId?: string }) {
  return (
    <span className="cb-dots" role="radiogroup" aria-label={label} data-testid={testId} data-ux-id={uxId}>
      {items.map((d) => (
        <button
          key={d.key}
          type="button"
          role="radio"
          aria-checked={d.on}
          aria-label={d.name}
          title={d.name}
          className={d.none ? 'cb-dot cb-dot--none focus-ring' : 'cb-dot focus-ring'}
          style={d.none ? undefined : { ['--c' as string]: d.colour }}
          onClick={() => onPick(d.key)}
          data-colour={d.dataColour}
          data-testid={d.testId}
          data-ux-id={d.uxId}
        />
      ))}
    </span>
  )
}
