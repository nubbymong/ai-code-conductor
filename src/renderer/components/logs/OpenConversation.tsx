// The open conversation of the Logs page (LOGS40): its title, one More menu (Delete),
// the transcript and, beside it, the outline. It owns the page's ONE useWindowedTurns
// instance and shares it across the transcript and the outline's jumps, so they drive
// one window and never a second subscription. The page keys it by conversation: a
// new conversation is a new window, a new match in the same conversation is a jump
// within it.
import { useEffect, useRef, useState } from 'react'
import ChatTranscriptView from './ChatTranscriptView'
import { Outline, type OutlineHit, type OutlineView } from './Outline'
import { DotsButton, ItemMenu, type MenuEntry } from '../ui/ItemMenu'
import { useWindowedTurns } from '../../hooks/useWindowedTurns'

/** Menu 44: the open conversation's. A live one is refused, with its reason. */
export function conversationMenu(act: { live: boolean; remove: () => void }): MenuEntry[] {
  return [{ id: 'delete', label: 'Delete', run: act.remove, red: true, why: act.live ? 'Live' : null }]
}

export interface JumpRequest { runId: number; idx: number; seq: number }

export default function OpenConversation({ conversationId, title, live, version, hits, jumpRequest, onDelete }: {
  conversationId: number
  title: string
  live: boolean
  /** Changes when the list moved on: the outline reads again. */
  version: number
  /** The matches of the search that are in this conversation. */
  hits: readonly OutlineHit[]
  /** A match the reader picked; taken once, whatever the number of shows. */
  jumpRequest: JumpRequest | null
  onDelete: () => void
}) {
  const win = useWindowedTurns({ conversationId })
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null)
  // The part of the conversation on screen, which the transcript tells and the outline draws.
  const [view, setView] = useState<OutlineView | null>(null)

  // A jump is taken once: a page that was hidden has this effect set up again when
  // it is shown (PageHost), and the reader is not taken back to a place they left.
  const taken = useRef<number | null>(null)
  useEffect(() => {
    if (!jumpRequest || taken.current === jumpRequest.seq) return
    taken.current = jumpRequest.seq
    void win.jumpTo({ runId: jumpRequest.runId, idx: jumpRequest.idx })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpRequest?.seq])

  return (
    <article className="lg-conv" data-testid="logs-conversation" aria-labelledby="logs-conversation-title">
      <header className="lg-chead">
        <h2 id="logs-conversation-title" className="lg-ctitle" title={title}>{title}</h2>
        <span className="lg-sp" />
        <DotsButton label="More" expanded={menuAt !== null} onOpen={(el) => setMenuAt((x) => (x ? null : el))} testId="logs-conversation-more" />
        {menuAt && (
          <ItemMenu
            label="Conversation"
            items={conversationMenu({ live, remove: onDelete })}
            at={menuAt}
            onClose={() => setMenuAt(null)}
            testId="logs-conversation-menu"
          />
        )}
      </header>
      <div className="lg-main">
        <ChatTranscriptView
          messages={win.messages}
          follow={win.follow}
          setFollow={win.setFollow}
          loading={win.loading}
          loadingOlder={win.loadingOlder}
          error={win.error}
          loadOlder={win.loadOlder}
          retry={win.retry}
          prependToken={win.prependToken}
          jumpTarget={win.jumpTarget}
          picked={jumpRequest ? { runId: jumpRequest.runId, idx: jumpRequest.idx } : null}
          onViewport={setView}
          className="lg-tx"
        />
        <Outline
          conversationId={conversationId}
          enabled={!win.loading || win.messages.length > 0}
          version={version}
          hits={hits}
          view={view}
          onJump={win.jumpTo}
        />
      </div>
    </article>
  )
}
