// The open conversation of the Logs page (LOGS40): its title and one More menu (Delete), the
// view switch (Chat or Plain), where it ran, the chips Messages / Tools / Files with the facts
// beside them, then the transcript with the outline, or the Tools or Files list. It owns the
// page's ONE useWindowedTurns instance and shares it across the transcript and the outline's
// jumps, so they drive one window and never a second subscription. The page keys it by
// conversation: a new conversation is a new window, a new match in the same conversation is a
// jump within it. Its head reads the conversation's facts when the first page of messages has
// landed (and again when this conversation moved on), and the cost only where Tokenomics knows
// it. The messages and the outline stay where they are while the Tools or the Files list shows
// (the list lies over them), so a reader who looks and comes back finds the line they left.
import { useEffect, useRef, useState } from 'react'
import ChatTranscriptView from './ChatTranscriptView'
import { ConversationFacts, ConversationMeta, FilesList, ToolsList } from './ConversationParts'
import { Outline, type OutlineHit, type OutlineView } from './Outline'
import ViewSwitch from './ViewSwitch'
import { numOf } from './list-words'
import { Chip } from '../accounts/Contexts'
import { DotsButton, ItemMenu, type MenuEntry } from '../ui/ItemMenu'
import { useConversationCost, useConversationDetail } from '../../hooks/useConversationFacts'
import { useLogsView } from '../../hooks/useLogsView'
import { useWindowedTurns } from '../../hooks/useWindowedTurns'

/** Menu 44: the open conversation's. A live one is refused, with its reason. */
export function conversationMenu(act: { live: boolean; remove: () => void }): MenuEntry[] {
  return [{ id: 'delete', label: 'Delete', run: act.remove, red: true, why: act.live ? 'Live' : null }]
}

export interface JumpRequest { runId: number; idx: number; seq: number }

/** What the open conversation shows: its messages, or the list of its tools or of its files. */
type Show = 'messages' | 'tools' | 'files'
const NO_KEYS: readonly string[] = []

export default function OpenConversation({ conversationId, title, live, changed, hits, jumpRequest, accountName, onDelete }: {
  conversationId: number
  title: string
  live: boolean
  /** Changes when THIS conversation moved on (a push that names it, the end of the one-time build): the outline and the head read again. */
  changed: number
  /** The matches of the search that are in this conversation. */
  hits: readonly OutlineHit[]
  /** A match the reader picked; taken once, whatever the number of shows. */
  jumpRequest: JumpRequest | null
  /** An account's name as the Accounts page gives it; null for none. */
  accountName: (email: string) => string | null
  onDelete: () => void
}) {
  const win = useWindowedTurns({ conversationId })
  const [mview, chooseView] = useLogsView()
  // What is shown, and the match the page had asked for when it was chosen: a match that comes after
  // (a new one picked in the search) takes the reader back to the messages, where it is.
  const [chosen, setChosen] = useState<{ show: Show; jump: number }>({ show: 'messages', jump: 0 })
  const show: Show = jumpRequest && jumpRequest.seq !== chosen.jump ? 'messages' : chosen.show
  const setShow = (next: Show) => setChosen({ show: next, jump: jumpRequest?.seq ?? 0 })
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null)
  // The part of the conversation on screen, which the transcript tells and the outline draws.
  const [view, setView] = useState<OutlineView | null>(null)
  // The head and the outline read once the first page is in (or has failed): the worker's one queue never puts them ahead of it.
  const pageIn = !win.loading || win.messages.length > 0
  const detail = useConversationDetail(conversationId, changed * 2 + (live ? 1 : 0), pageIn)
  const facts = detail.kind === 'ready' ? detail.detail.facts : null
  const cost = useConversationCost(facts?.fileKeys ?? NO_KEYS, facts)

  // A jump is taken once: a page that was hidden has this effect set up again when
  // it is shown (PageHost), and the reader is not taken back to a place they left.
  const taken = useRef<number | null>(null)
  useEffect(() => {
    if (!jumpRequest || taken.current === jumpRequest.seq) return
    taken.current = jumpRequest.seq
    void win.jumpTo({ runId: jumpRequest.runId, idx: jumpRequest.idx })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpRequest?.seq])

  const count = (n: number | undefined) => (n === undefined ? null : <span className="lg-c">{numOf(n)}</span>)

  return (
    <article className="lg-conv" data-testid="logs-conversation" aria-labelledby="logs-conversation-title">
      <header className="lg-chead">
        <h2 id="logs-conversation-title" className="lg-ctitle" title={title}>{title}</h2>
        <span className="lg-sp" />
        {show === 'messages' && <ViewSwitch view={mview} onView={chooseView} />}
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
      {facts ? <ConversationMeta facts={facts} cost={cost} accountName={accountName} now={Date.now()} /> : <div className="lg-meta" data-testid="logs-meta" />}
      <div className="lg-bar">
        <div className="lg-chips" role="group" aria-label="Show">
          <Chip pressed={show === 'messages'} onClick={() => setShow('messages')} testId="logs-chip-messages">Messages</Chip>
          <Chip pressed={show === 'tools'} onClick={() => setShow('tools')} testId="logs-chip-tools">Tools{count(facts?.nTool)}</Chip>
          <Chip pressed={show === 'files'} onClick={() => setShow('files')} testId="logs-chip-files">Files{count(facts?.nFile)}</Chip>
        </div>
        {facts && <ConversationFacts facts={facts} cost={cost} />}
      </div>
      <div className="lg-stack">
        <div className="lg-main" data-away={show === 'messages' ? undefined : ''}>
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
            view={mview}
            atStart={win.atStart}
            atEnd={win.atEnd}
            loadNewer={win.loadNewer}
            loadingNewer={win.loadingNewer}
            pageError={win.pageError}
            trimToken={win.trimToken}
            jumpTarget={win.jumpTarget}
            picked={jumpRequest ? { runId: jumpRequest.runId, idx: jumpRequest.idx } : null}
            onViewport={setView}
            className="lg-tx"
          />
          <Outline
            conversationId={conversationId}
            enabled={pageIn}
            version={changed}
            hits={hits}
            view={view}
            onJump={win.jumpTo}
          />
        </div>
        {show !== 'messages' && <div className="lg-over">{show === 'tools' ? <ToolsList state={detail} /> : <FilesList state={detail} />}</div>}
      </div>
    </article>
  )
}
