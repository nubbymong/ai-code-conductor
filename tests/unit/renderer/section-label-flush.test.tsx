/**
 * A settings card's header label stands in a centred row beside its icon, so
 * it carries no space below it (the UX review of the Sentinel shots, 12 Dec:
 * the label sat about 5 px above its icon's centre). Elsewhere the label
 * keeps its 9 px.
 */
import { describe, it, expect } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import fs from 'node:fs'
import path from 'node:path'
import { SectionLabel } from '../../../src/renderer/components/ui/SectionLabel'

describe('SectionLabel', () => {
  it('keeps 9 px below it by default and none when flush', () => {
    expect(renderToStaticMarkup(<SectionLabel>Friction</SectionLabel>)).toContain('margin-bottom:9px')
    expect(renderToStaticMarkup(<SectionLabel flush>Sentinel</SectionLabel>)).toContain('margin-bottom:0')
  })

  it('a settings card\'s header uses the flush one', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/components/SettingsPage.tsx'), 'utf8')
    expect(src).toContain('<SectionLabel flush>{title}</SectionLabel>')
  })
})
