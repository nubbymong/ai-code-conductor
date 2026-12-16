// A state word of the editor (2.1.3-beta.39): the button dialog's one-to-four
// word state, its whole sentence on the hover. The tone is the state's own
// (draft.ts Problem.tone) and is the same wherever the state is said: under its
// field, on its group's line and on the More line. A value not given yet is the
// plain warning tone, never red.
import React from 'react'
import type { Problem } from './draft'

/** The DOM id a state has, for the field that points at it (aria-describedby). */
export const stateId = (row: string): string => `ce-state-${row}`

/** The tone a state is said in: the warning tone for a missing value, else its own, else `fallback`. */
export const toneOf = (p: Problem, fallback: 'warn' | 'danger' = 'warn'): 'warn' | 'danger' => (p.missing ? 'warn' : p.tone ?? fallback)

export function Pill({ problem, tone = 'warn' }: { problem: Problem | null | undefined; tone?: 'warn' | 'danger' }) {
  if (!problem) return null
  return <span className="nd-state" id={stateId(problem.row)} data-tone={toneOf(problem, tone)} title={problem.title} data-ux-id={`state-${problem.row}`}>{problem.word}</span>
}
