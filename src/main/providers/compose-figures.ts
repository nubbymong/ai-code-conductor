// The composition root of the usage reading: every package's figures part (parts/figures.ts), in the registry's
// order. The usage worker is a program of its own and has no registry, and the parts must reach it with no app code
// and nothing of Electron, so this imports each package's figures.ts and nothing else of a package
// (tests/wp1/dependency-boundaries.test.ts holds it to that).
//
// A package whose assistant keeps usage files is listed here; one that keeps none is not.
import type { FiguresPart } from './parts/figures'
import type { TranscriptFormat } from '../tokenomics/tk-parse'
import { tkAccountKeyOk } from '../tokenomics/tk-types'
import { CLAUDE_FIGURES } from './claude/figures'
import { CODEX_FIGURES } from './codex/figures'

export const FIGURES_PARTS: readonly FiguresPart[] = Object.freeze([CLAUDE_FIGURES, CODEX_FIGURES])

/** The part of an assistant, by its id; undefined for one with no usage files, or one this build does not have. */
export function figuresOf(id: string): FiguresPart | undefined {
  return FIGURES_PARTS.find((p) => p.id === id)
}

/** The part whose files a copy of this format holds. */
export function figuresOfFormat(format: TranscriptFormat): FiguresPart | undefined {
  return FIGURES_PARTS.find((p) => p.copyFormat === format)
}

/** Do this assistant's usage files say no account, so that the app says which one each session runs under? */
export function saysNoAccount(id: string): boolean {
  return figuresOf(id)?.owner === 'session'
}

/** A well-formed key of an account of such an assistant: what a session of it is told to run under. */
export function tkSessionAccountKeyOk(key: unknown): key is string {
  return tkAccountKeyOk(key) && saysNoAccount(key.slice(0, key.indexOf(':')))
}
