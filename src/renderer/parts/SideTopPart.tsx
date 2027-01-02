/**
 * SideTopPart - the top of the sidebar as a picture (2.1.3-beta.45, after an update): Saved and Running with their counts, Search and New.
 *
 * The markup and the classes are Sidebar's own (side-top, t-switch, t-seg, t-bar, t-btn), and the search field is the sidebar's own component. Sidebar
 * holds the lists and their state; this part takes two counts and which of the two is shown, and nothing in it can be pressed or typed into (inert).
 */
import React from 'react'
import SidebarSearch from '../components/sidebar/SidebarSearch'

const nothing = (): void => {}

export default function SideTopPart({ saved, running, shown }: { saved: number; running: number; shown: 'saved' | 'running' }) {
  return (
    <div className="side-top" aria-hidden="true" inert data-testid="side-top-part">
      <div className="@container/panel-tabs t-switch">
        <span className="t-seg min-w-0" aria-selected={shown === 'saved'} data-seg="saved">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="t-ico shrink-0">
            <line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="20" y2="17" />
            <circle cx="9" cy="7" r="1.6" fill="currentColor" stroke="none" /><circle cx="15" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="8" cy="17" r="1.6" fill="currentColor" stroke="none" />
          </svg>
          <span className="t-l"><span className="t-w min-w-0 truncate">Saved</span><span className="t-n shrink-0" data-count="saved">{saved}</span></span>
        </span>
        <span className="t-seg min-w-0" aria-selected={shown === 'running'} data-seg="running">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="t-ico shrink-0">
            <path d="M3 12h4l2 6 4-14 2 8h6" />
          </svg>
          <span className="t-l"><span className="t-w min-w-0 truncate">Running</span><span className="t-n shrink-0" data-count="running">{running}</span></span>
        </span>
      </div>
      <div className="t-bar">
        <SidebarSearch on query="" onQuery={nothing} items={[]} onGo={nothing} />
        <div className="t-new-wrap">
          <span className="t-btn t-btn--new">
            <svg className="t-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span className="t-new-w">New</span>
          </span>
        </div>
      </div>
    </div>
  )
}
