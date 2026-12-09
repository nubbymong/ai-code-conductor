// The small parts the Accounts and Machines pages both draw with (planning
// #518, section 9: moved here from components/accounts/ unchanged, so the
// Accounts page looks as it did): the line's button, the segmented choice,
// the tooltip for cut text, a list's heading and an account's colour chip.
//
// One type scale: 13 px for a row's name, 12 px for everything read, 11 px
// for quiet labels and counts; two weights (400, 500). One rhythm: every text
// line sits in a 20 px box, and every control is 24 px high with 12 px text.
import React from 'react'

/** The element's text does not fit its box (cut at its end, or clamped). */
export function isCut(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight
}

/** A tooltip only while the text is cut (nubbymong/aicc_planning#517): a
 *  `title` that repeats the words already on screen pops a box that says
 *  nothing new (the open line's "Readings" label did, and read as a button).
 *  Set as an element's onMouseEnter, it gives the element its full text as a
 *  title when it does not fit, and takes the title away when it does. Only
 *  where the pointer can reach the element: on an account's closed line, the
 *  line's toggle covers its text, which is marked `data-cut` instead
 *  (titleOfCutUnder, components/accounts/usage-parts.tsx). */
export function titleWhenCut(text: string) {
  return (e: React.MouseEvent<HTMLElement>) => {
    const el = e.currentTarget
    if (isCut(el)) el.title = text
    else el.removeAttribute('title')
  }
}

/** What a LineButton takes besides its own props: its accessible name and
 *  the data attributes a page finds it by. */
type LineButtonRest = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'className' | 'style' | 'onClick' | 'disabled' | 'title' | 'children'>

/** A button on a line: 24 px high, 12 px text. In a 20 px line box it
 *  reaches 2 px past it above and below, so the line keeps the page's
 *  rhythm. `danger` (End, Remove): the danger colour, its border at 40%. */
export function LineButton({ children, onClick, disabled, testId, title, danger = false, ...rest }: {
  children: React.ReactNode
  onClick: () => void
  disabled?: boolean
  testId?: string
  title?: string
  danger?: boolean
} & LineButtonRest) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="relative z-[1] inline-flex items-center h-6 px-2 rounded-[6px] border text-[12px] leading-none font-medium whitespace-nowrap shrink-0 focus-ring-strong transition-colors disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--surface-overlay)]"
      style={danger
        ? { borderColor: 'color-mix(in srgb, var(--status-danger) 40%, transparent)', color: 'var(--status-danger)' }
        : { borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
      data-testid={testId}
      {...rest}
    >
      {children}
    </button>
  )
}

/** One choice of a Segmented group. `lead`: drawn before its words (the
 *  Machines page's Status filter puts each status's dot there). */
export interface SegmentedOption<T extends string> {
  value: T
  label: string
  disabled?: boolean
  title?: string
  lead?: React.ReactNode
}

// The header's segmented choice (the Accounts page mockup's): one pressed
// button of a group.
export function Segmented<T extends string>({ label, showLabel, options, value, onChange, testId }: {
  label: string
  /** Show the label inside the group (Sort), not only to assistive technology. */
  showLabel?: boolean
  options: Array<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  testId: string
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-0.5 p-0.5 rounded-[7px] border border-surface1" data-testid={testId}>
      {showLabel && <span className="text-[11px] pl-1 pr-1.5" style={{ color: 'var(--text-muted)' }} aria-hidden="true">{label}</span>}
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={o.disabled}
            title={o.title}
            onClick={() => { if (!on) onChange(o.value) }}
            className={`${o.lead ? 'inline-flex items-center gap-1.5 ' : ''}text-[12px] px-2 h-6 rounded-[5px] whitespace-nowrap transition-colors focus-ring disabled:opacity-40 disabled:cursor-not-allowed ${on ? 'bg-surface0 text-text' : 'text-subtext0 hover:text-text'}`}
            data-testid={`${testId}-${o.value}`}
          >
            {o.lead}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** A list's heading, 32 px: its title (12 px, medium), then its count and
 *  note in one quiet 11 px phrase, on the list's text edge (`gutter`, the
 *  padding that puts it there). The Accounts page's groups ("Signed in 3 ·
 *  ...") and the Machines page's lists ("Running on build-box 2") are both
 *  this heading. `focusable`: a page moves focus to it (Machines, after an
 *  End takes the row that had it away). */
export function ListHeading({ level: Tag = 'h2', gutter, title, count, note, testId, titleTestId, countTestId, noteTestId, headingRef, focusable = false }: {
  level?: 'h2' | 'h3'
  gutter: string
  title: React.ReactNode
  count: React.ReactNode
  note?: string | null
  testId?: string
  titleTestId?: string
  countTestId?: string
  noteTestId?: string
  headingRef?: React.Ref<HTMLHeadingElement>
  focusable?: boolean
}) {
  return (
    <Tag
      ref={headingRef}
      tabIndex={focusable ? -1 : undefined}
      className={`h-8 flex items-end gap-2 pb-1 ${gutter} text-[12px] leading-5 font-medium${focusable ? ' outline-none' : ''}`}
      style={{ color: 'var(--text-secondary)' }}
      data-testid={testId}
    >
      <span data-testid={titleTestId}>{title}</span>
      <span className="text-[11px] font-normal tabular-nums" style={{ color: 'var(--text-muted)' }} data-testid={countTestId}>
        {count}
        {note && <span data-testid={noteTestId}>{` · ${note}`}</span>}
      </span>
    </Tag>
  )
}

/** An account's colour chip: a round 8 px dot (2.1.3-beta.33 lane V2, the
 *  approved mockups' `.chip`; the Machines page's account chips are the same
 *  dot), in the colour resolveIdentityColor gives its colour key.
 *  `className` places it (the caller's own margins and alignment); the rest
 *  names it, or hides it. */
export function ColourChip({ colour, className = 'shrink-0', ...rest }: { colour: string; className?: string } & Pick<React.HTMLAttributes<HTMLSpanElement>, 'aria-hidden' | 'aria-label'>) {
  return <span className={`inline-block w-2 h-2 rounded-full ${className}`} style={{ background: colour }} data-chip="" {...rest} />
}
