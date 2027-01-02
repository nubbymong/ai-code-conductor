// The question answered in place and its answer (2.1.3-beta.45, GUIDE45;
// components/ask/AskBox.tsx). One question at a time; it is held while the app
// runs, so closing the box and opening it again shows it, and nothing of it is
// saved. It is this box's own: nothing of the Ask tab's records
// (lib/askConductor.ts) is kept or cleared here.
import { create } from 'zustand'
import { askMaterial, askQuestionOf } from '../../shared/ask-material'
import { ASK_NOT_FOUND, type AskFail } from '../../shared/ask-answer'

export type AskPhase = 'idle' | 'asking' | 'answered' | 'failed'

interface AskAnswerState {
  phase: AskPhase
  question: string
  answer: string
  reason: AskFail | null
  /** When a limit reached is over, or '' where that is not known. */
  resetsAt: string
  /** Counts the questions: a reply for an earlier one is not shown. */
  turn: number
  ask: (value: string) => void
  cancel: () => void
  reset: () => void
}

const IDLE = { phase: 'idle' as AskPhase, question: '', answer: '', reason: null as AskFail | null, resetsAt: '' }

export const useAskAnswerStore = create<AskAnswerState>((set, get) => ({
  ...IDLE,
  turn: 0,
  ask: (value) => {
    const question = askQuestionOf(value)
    if (!question || get().phase === 'asking') return
    const turn = get().turn + 1
    // Nothing in the guide matches: the drawn answer, with nothing sent.
    if (askMaterial(question) === null) {
      set({ turn, question, phase: 'answered', answer: ASK_NOT_FOUND, reason: null })
      return
    }
    set({ turn, question, phase: 'asking', answer: '', reason: null })
    const failed = (reason: AskFail, resetsAt = '') => { if (get().turn === turn) set({ phase: 'failed', reason, resetsAt }) }
    void window.electronAPI.ask.answer(question).then((out) => {
      if (get().turn !== turn) return
      if (out.ok) set({ phase: 'answered', answer: out.answer })
      else if (out.reason === 'cancelled') set({ ...IDLE })
      else failed(out.reason, out.resetsAt)
    }, () => failed('no-answer'))
  },
  cancel: () => {
    if (get().phase !== 'asking') return
    set({ ...IDLE, turn: get().turn + 1 })
    void window.electronAPI.ask.cancel()
  },
  reset: () => set({ ...IDLE, turn: get().turn + 1 }),
}))
