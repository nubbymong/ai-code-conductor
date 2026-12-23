import React from 'react'
import { ViewType } from './types/views'

// Label + icon for each non-session page, shown when the page is opened as a
// tab in the main strip (alongside session tabs). The icons echo the nav rail
// (SidebarNav) so a page reads the same whether launched from the rail or seen
// as a tab. 'sessions' has no entry — sessions render their own identity tabs.
export interface PageTabMeta {
  label: string
  icon: React.ReactNode
}

/** The Agent tools page's spanner (2.1.3-beta.38, the approved mockup "Agent
 *  tools" v3): the one drawing for its tab, its rail button and its header. */
export const SPANNER_PATH = 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z'

/** The spanner, `size` px, in currentColor. */
export function SpannerIcon({ size = 13, strokeWidth = 1.7 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={SPANNER_PATH} />
    </svg>
  )
}

/** The Orchestration preview's flow glyph (2.1.3-beta.39, the preview's own header glyph): the one drawing for its rail button, its tab and its header. */
export const FLOW_PATH = 'M2 9h6v6H2z M16 3h6v6h-6z M16 15h6v6h-6z M8 12h3q2 0 2-2V8q0-2 2-2h1M10 12h1q2 0 2 2v2q0 2 2 2h1'

/** The flow glyph, `size` px, in currentColor. */
export function FlowIcon({ size = 13, strokeWidth = 1.7 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={FLOW_PATH} />
    </svg>
  )
}

const svg = (children: React.ReactNode) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
)

export const PAGE_TAB_META: Partial<Record<ViewType, PageTabMeta>> = {
  // The view id and the page's file keep their old names; the tab and the rail read Orchestration preview.
  'cloud-agents': { label: 'Orchestration preview', icon: <FlowIcon /> },
  insights: { label: 'Insights', icon: svg(<path d="M21 12h-4l-3 9L9 3l-3 9H2" />) },
  tokenomics: { label: 'Tokenomics', icon: svg(<><line x1="12" y1="1" x2="12" y2="23" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></>) },
  machines: { label: 'Machines', icon: svg(<><rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></>) },
  vision: { label: 'Agent tools', icon: <SpannerIcon /> },
  memory: { label: 'Memory', icon: svg(<><path d="M12 2a7 7 0 0 1 7 7c0 2.38-1.19 4.47-3 5.74V17a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-2.26C6.19 13.47 5 11.38 5 9a7 7 0 0 1 7-7z" /><line x1="9" y1="21" x2="15" y2="21" /></>) },
  logs: { label: 'Transcripts', icon: svg(<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="16" y2="17" /></>) },
  settings: { label: 'Settings', icon: svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>) },
  accounts: { label: 'Accounts', icon: svg(<><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>) },
  help: { label: 'Feature Guide', icon: svg(<><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" /></>) },
}
