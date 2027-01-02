/**
 * TitleBarPart - the app's title bar as a picture (2.1.3-beta.45, after an update): the sidebar's switch, the mark and the app's name, and the
 * window's own buttons (a Mac's three lights at the left instead).
 *
 * TitleBar's own classes, mark and name, and the window buttons' own glyphs. TitleBar reads the services and moves the window; this part does
 * neither, and it is not a place the window can be dragged by.
 */
import React from 'react'
import { BrandMark } from '../components/BrandMark'
import { APP_NAME } from '../../shared/app-name'

const BUTTON = 'p-2 rounded text-overlay1'

export default function TitleBarPart({ mac = false }: { mac?: boolean }) {
  return (
    <div className="flex items-center h-10 px-3 shrink-0 relative" style={{ ...(mac ? { paddingLeft: 84 } : {}), background: 'var(--surface-panel)', color: 'var(--text-on-chrome)' }} aria-hidden="true" data-testid="title-bar-part">
      {mac && (
        <span className="absolute left-[14px] top-1/2 -translate-y-1/2 flex gap-2" data-testid="title-bar-part-lights">
          {['#ff5f57', '#febc2e', '#28c840'].map((c) => <i key={c} className="block w-3 h-3 rounded-full" style={{ background: c }} />)}
        </span>
      )}
      <div className="flex items-center gap-1 mr-3">
        <span className="p-1.5 rounded text-overlay1">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <rect x="1" y="2" width="14" height="12" rx="1" stroke="currentColor" strokeWidth="1.2" />
            <line x1="5.5" y1="2" x2="5.5" y2="14" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </span>
      </div>
      <div className="flex-1 text-center text-xs text-overlay1 font-medium flex items-center justify-center gap-0">
        <BrandMark className="w-[18px] h-[18px] shrink-0 mr-2 opacity-95" />
        <span>{APP_NAME}</span>
      </div>
      {!mac && (
        <div className="flex items-center gap-1.5">
          <span className={BUTTON}><svg width="12" height="12" viewBox="0 0 12 12"><line x1="1" y1="6" x2="11" y2="6" stroke="currentColor" strokeWidth="1.2" /></svg></span>
          <span className={BUTTON}><svg width="12" height="12" viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" rx="0.5" stroke="currentColor" strokeWidth="1.2" fill="none" /></svg></span>
          <span className={BUTTON}><svg width="12" height="12" viewBox="0 0 12 12"><line x1="2" y1="2" x2="10" y2="10" stroke="currentColor" strokeWidth="1.2" /><line x1="10" y1="2" x2="2" y2="10" stroke="currentColor" strokeWidth="1.2" /></svg></span>
        </div>
      )}
    </div>
  )
}
