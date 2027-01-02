import React, { useMemo, useState } from 'react'
import { suggestionsFor, type SearchItem } from './listSearch'

interface SidebarSearchProps {
  /** There: the list overflows, or something is typed (listSearch.ts). */
  on: boolean
  query: string
  onQuery: (q: string) => void
  /** What the search can go to in the view that shows, in its order. */
  items: readonly SearchItem[]
  /** Go to one: open the session, or bring the entry into view. */
  onGo: (item: SearchItem) => void
}

const LIST_ID = 'sidebar-search-list'

/**
 * The control row's search (2.1.3-beta.33 lane SB; mockup v8 .t-search and
 * .t-sug). Off, it is shut to nothing beside New and Select and out of reach
 * (inert); on, it eases in from the left. Typing names the matches under the
 * field; Up and Down walk them, Enter or a click goes to one, Escape clears.
 */
export default function SidebarSearch({ on, query, onQuery, items, onGo }: SidebarSearchProps) {
  const [focused, setFocused] = useState(false)
  const [at, setAt] = useState(0)
  const list = useMemo(() => suggestionsFor(items, query), [items, query])
  const open = on && focused && list.length > 0
  const sel = Math.min(at, Math.max(0, list.length - 1))

  const go = (i: number) => {
    const it = list[i]
    if (!it) return
    onQuery('')
    setAt(0)
    onGo(it)
  }

  return (
    <>
      <label className="t-search" inert={!on} aria-hidden={on ? undefined : true} data-testid="sidebar-search">
        <svg className="t-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          value={query}
          onChange={(e) => { onQuery(e.target.value); setAt(0) }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              if (!list.length) return
              e.preventDefault()
              setAt((sel + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length)
            } else if (e.key === 'Enter') {
              e.preventDefault()
              go(sel)
            } else if (e.key === 'Escape' && (query || open)) {
              e.preventDefault()
              e.stopPropagation()
              onQuery('')
              setAt(0)
            }
          }}
          placeholder="Search"
          aria-label="Search"
          role="combobox"
          aria-expanded={open}
          aria-controls={LIST_ID}
          aria-autocomplete="list"
          aria-activedescendant={open ? `${LIST_ID}-${sel}` : undefined}
          spellCheck={false}
          autoComplete="off"
          tabIndex={on ? undefined : -1}
          data-testid="sidebar-search-input"
        />
      </label>
      <div
        className="t-sug"
        id={LIST_ID}
        role="listbox"
        aria-label="Search"
        data-open={open ? '' : undefined}
        onMouseDown={(e) => e.preventDefault()}
        data-testid="sidebar-search-list"
      >
        {open && list.map((it, i) => (
          <button
            key={it.id}
            id={`${LIST_ID}-${i}`}
            type="button"
            role="option"
            aria-selected={i === sel}
            tabIndex={-1}
            className="t-sug-i"
            data-on={i === sel ? '' : undefined}
            onClick={() => go(i)}
            data-testid="sidebar-search-option"
          >
            <span className="t-sug-dot" style={it.colour ? ({ ['--own' as string]: it.colour } as React.CSSProperties) : undefined} aria-hidden />
            <span className="t-sug-n">
              {it.name.slice(0, it.at)}<b>{it.name.slice(it.at, it.at + query.trim().length)}</b>{it.name.slice(it.at + query.trim().length)}
            </span>
            <span className="t-sug-m meta">{it.machine}</span>
          </button>
        ))}
      </div>
    </>
  )
}
