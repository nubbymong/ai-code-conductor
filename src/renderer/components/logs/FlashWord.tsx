// The word of what a press did, in the head of the Logs page and of the open conversation (LOGS40 PR 3). The place for it
// is always in the page, empty or not, so a screen reader announces the word when it comes; a word that is kept (it says
// a press did not do what it said, or a count that is to be read) has a button to put it away.
import type { FlashState } from './useConversationActions'

export function FlashWord({ flash, onDismiss }: { flash: FlashState; onDismiss: () => void }) {
  return (
    <>
      <span className="lg-flash" role="status" data-testid="logs-flash" data-tone={flash.bad ? 'bad' : undefined}>{flash.word}</span>
      {flash.kept && flash.word !== '' && (
        <button type="button" className="lg-flash-x" aria-label="Dismiss" title="Dismiss" onClick={onDismiss} data-testid="logs-flash-dismiss">
          <svg className="lg-xi" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M2 2l6 6M8 2l-6 6" /></svg>
        </button>
      )}
    </>
  )
}
