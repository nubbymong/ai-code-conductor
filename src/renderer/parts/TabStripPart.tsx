/**
 * TabStripPart - the row of tabs as a picture (2.1.3-beta.45, after an update).
 *
 * TabBar's own markup and classes for a session's tab (its colour, its dot, its name) and for a page's tab (its icon and name). TabBar reads the
 * sessions and moves, closes and opens tabs; this part takes the names and which one is open.
 */
import React from 'react'
import { rgbChannels } from '../components/sidebar/Badges'
import { PAGE_TAB_META } from '../page-tab-meta'
import type { ViewType } from '../types/views'

export interface TabPartItem {
  id: string
  name: string
  /** A session's own colour (hex). Left out for a page. */
  color?: string
  /** A page's tab: the page, whose icon and name the tab takes. */
  page?: ViewType
  state?: string
}

export default function TabStripPart({ tabs, open }: { tabs: readonly TabPartItem[]; open?: string }) {
  return (
    <div className="tab-strip" aria-hidden="true" data-testid="tab-strip-part">
      <div className="tab-row">
        {tabs.map((t) => {
          const meta = t.page ? PAGE_TAB_META[t.page] : undefined
          return meta ? (
            <div key={t.id} className="tab" data-tab={t.id} data-page={t.page} data-open={open === t.id ? 'true' : undefined}>
              <span className="tab-main"><span className="tab-ico">{meta.icon}</span><span className="tab-tx"><span className="tab-nm">{meta.label}</span></span></span>
            </div>
          ) : (
            <div key={t.id} className="session-tab-shell tab" data-tab={t.id} data-open={open === t.id ? 'true' : undefined} data-state={t.state ?? 'idle'} style={{ ['--sc' as string]: rgbChannels(t.color ?? '#8c949d') } as React.CSSProperties}>
              <span className="tab-main"><span className="tab-dot" /><span className="tab-tx"><span className="tab-nm">{t.name}</span></span></span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
