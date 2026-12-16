// A state word of the editor (2.1.3-beta.39): the button dialog's one-to-four
// word state, its whole sentence on the hover. One tone for a value not given
// yet (a missing value is said in the plain warning tone, never red); a refused
// value takes the tone its row asks for.
import React from 'react'
import type { Problem } from './draft'

/** The DOM id a state has, for the field that points at it (aria-describedby). */
export const stateId = (row: string): string => `ce-state-${row}`

export function Pill({ problem, tone = 'warn' }: { problem: Problem | null | undefined; tone?: 'warn' | 'danger' }) {
  if (!problem) return null
  return <span className="nd-state" id={stateId(problem.row)} data-tone={problem.missing ? 'warn' : tone} title={problem.title} data-ux-id={`state-${problem.row}`}>{problem.word}</span>
}
