import React from 'react'
import { menuLabel, menuRule, type MenuEntry } from './ui/ItemMenu'

// The Model pill's menu (15), on the one menu part (2.1.3-beta.38, lane
// MENU38: ui/ItemMenu.tsx), beside the status strip that mounts it
// (SessionStatusStrip.tsx). Its sections are the strip's: the model groups,
// then Effort.

/** A row of the Model menu: a model, or an effort level. */
export interface ModelMenuRow {
  label: string
  value: string
  /** Its second line (Latest Opus). */
  hint?: string
  /** The one chosen now. */
  active?: boolean
  /** A level the running model does not support: shown, refused. */
  disabled?: boolean
}
export interface ModelMenuSection { title: string; items: ModelMenuRow[] }

/** Why an effort level is refused. */
export const NOT_ON_THIS_MODEL = 'Not on this model'

/** The digit that picks each row, by section and row, as the menu has
 *  always picked: a plain 1 to 9 picks, in the first section with at least
 *  that many rows it can pick, the row it can pick at that place. A row no
 *  digit picks has none. */
export function modelMenuDigits(sections: readonly ModelMenuSection[]): Array<Array<number | undefined>> {
  const digits = sections.map((s) => s.items.map((): number | undefined => undefined))
  for (let d = 1; d <= 9; d++) {
    const si = sections.findIndex((s) => s.items.filter((r) => !r.disabled).length >= d)
    if (si < 0) continue
    const row = sections[si].items.map((r, ri) => ({ r, ri })).filter(({ r }) => !r.disabled)[d - 1]
    digits[si][row.ri] = d
  }
  return digits
}

/** 15 The Model pill's: each group's name, then its models; Effort, then
 *  its levels. The chosen one of each is ticked; a level the running model
 *  does not support is refused, Not on this model. */
export function modelMenu(sections: readonly ModelMenuSection[], pick: (section: number, value: string) => void): MenuEntry[] {
  const digits = modelMenuDigits(sections)
  const out: MenuEntry[] = []
  sections.forEach((s, si) => {
    if (si > 0) out.push(menuRule(`rule-${si}`))
    out.push(menuLabel(`head-${si}`, s.title))
    s.items.forEach((r, ri) => {
      out.push({
        id: `${si}-${r.value}`,
        label: r.label,
        tick: !!r.active,
        why: r.disabled ? NOT_ON_THIS_MODEL : null,
        run: () => pick(si, r.value),
        ...(digits[si][ri] !== undefined ? { digit: digits[si][ri] } : {}),
        // As the pill's menu has numbered its rows: each section from 1.
        ...(r.disabled ? {} : { keys: String(ri + 1) }),
        ...(r.hint
          ? {
              content: (
                <span className="svc-mi-2">
                  <span className="svc-mi-l">{r.label}</span>
                  <span className="svc-mi-sub">{r.hint}</span>
                </span>
              ),
            }
          : {}),
        testId: 'model-menu-item',
        attrs: { value: r.value },
      })
    })
  })
  return out
}
