// The open conversation of the Logs page (LOGS40): its title (a field while it is renamed), the
// view switch (Chat or Plain), Resume and Export, one More menu (Rename, Open project folder, Open in
// Tokenomics, Delete) and the word of what the last press did, where it ran, the chips Messages / Tools / Files with the facts
// beside them, then the transcript with the outline, or the Tools or Files list. It owns the
// page's ONE useWindowedTurns instance and shares it across the transcript and the outline's
// jumps, so they drive one window and never a second subscription. The page keys it by
// conversation: a new conversation is a new window, a new match in the same conversation is a
// jump within it. Its head reads the conversation's facts when the first page of messages has
// landed (and again when this conversation moved on), and the cost only where Tokenomics knows
// it. The messages and the outline stay where they are while the Tools or the Files list shows
// (the list lies over them), so a reader who looks and comes back finds the line they left.
import { useCallback, useEffect, useRef, useState } from 'react'
import ChatTranscriptView from './ChatTranscriptView'
import { ExportButton, ResumeButton } from './ConversationButtons'
import { FlashWord } from './FlashWord'
import { useConversationActions } from './useConversationActions'
import { ConversationFacts, ConversationMeta, FilesList, ToolsList } from './ConversationParts'
import { Outline, type OutlineHit, type OutlineView } from './Outline'
import ViewSwitch from './ViewSwitch'
import { numOf } from './list-words'
import { Chip } from '../accounts/Contexts'
import { DotsButton, ItemMenu, menuRule, type MenuEntry } from '../ui/ItemMenu'
import { MENU_WORDS } from '../ui/menuWords'
import { useConversationCost, useConversationDetail } from '../../hooks/useConversationFacts'
import { useLogsView } from '../../hooks/useLogsView'
import { useWindowedTurns } from '../../hooks/useWindowedTurns'

/**
 * Menu 45: the open conversation's. A live one is refused Delete, with its reason; a conversation of another machine
 * (or with no folder on record) is refused Open project folder, and one Tokenomics has no record of is refused Open in
 * Tokenomics, each with its reason (`why`), rather than after the press.
 */
export function conversationMenu(act: {
  live: boolean; remove: () => void; rename: () => void; openFolder: () => void; openInTokenomics: () => void
  folderWhy?: string | null; tokenomicsWhy?: string | null
}): MenuEntry[] {
  return [
    { id: 'rename', label: MENU_WORDS.rename, run: act.rename },
    { id: 'open-folder', label: 'Open project folder', run: act.openFolder, why: act.folderWhy ?? null },
    { id: 'open-tokenomics', label: 'Open in Tokenomics', run: act.openInTokenomics, why: act.tokenomicsWhy ?? null },
    menuRule('rule'),
    { id: 'delete', label: 'Delete', run: act.remove, red: true, why: act.live ? 'Live' : null },
  ]
}

/**
 * The name field takes the focus and its text as it opens (a callback ref: it runs at the mount, not at every render). A browser
 * scrolls a field it selects to the end of the selection, which cuts the first letter off a title wider than the field: the
 * field goes back to its start, the selection stays.
 */
function takeFocus(el: HTMLInputElement | null) {
  if (el) { el.focus(); el.select(); el.scrollLeft = 0 }
}

/** The rename asked of main by the conversation's id and the name; none when main has no such conversation or could not be asked. */
async function askRename(conversationId: number, name: string): Promise<{ title: string } | null> {
  try {
    return (await window.electronAPI.logs2.renameConversation({ conversationId, name })) ?? null
  } catch {
    return null
  }
}

export interface JumpRequest {
  runId: number
  idx: number
  seq: number
  /** An earlier mount of the open conversation took this request already (it was mounted again for the conversation that took it): not taken again. */
  taken?: true
}

/** What the open conversation shows: its messages, or the list of its tools or of its files. */
type Show = 'messages' | 'tools' | 'files'
const NO_KEYS: readonly string[] = []

export default function OpenConversation({ conversationId, title, live, changed, hits, jumpRequest, accountName, onDelete, onRenamed, onNavigateToSessions, onOpenTokenomics }: {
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
  /** The title main answered for a rename (the page shows it, and reads its list again). */
  onRenamed?: (title: string) => void
  /** Resume has opened the tab: the page goes on to the sessions. */
  onNavigateToSessions?: () => void
  /** Open in Tokenomics has chosen the session: the page goes on to Tokenomics. */
  onOpenTokenomics?: () => void
}) {
  // A match the reader picked in a conversation that was not open opens the window ON that line: it is not read at its tail
  // and jumped afterwards. Only for this mount: a request an earlier mount of the conversation took (`taken`) is not run again.
  const [openAt] = useState(() => (jumpRequest && !jumpRequest.taken ? { runId: jumpRequest.runId, idx: jumpRequest.idx } : null))
  const win = useWindowedTurns({ conversationId }, openAt)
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
  // What the buttons and the menu do on a press. Its one read, the resume target, waits for the first page as the facts do (and is sent after them).
  const actions = useConversationActions({
    conversationId, stamp: changed * 2 + (live ? 1 : 0), enabled: pageIn, live, inTokenomics: cost.usd !== null || cost.model !== null, onNavigateToSessions, onOpenTokenomics,
  })

  // Rename: the title is a field until Enter or the field is left (Escape puts it back). A title left as it was asks nothing
  // (it would turn the title the page gave into a name); an empty one clears the name. The last name asked wins.
  const [draft, setDraft] = useState<string | null>(null)
  const naming = useRef(false)
  const nameSeq = useRef(0)
  const moreButton = useRef<HTMLElement | null>(null)
  const startRename = useCallback(() => { naming.current = true; setDraft(title) }, [title])
  // `byKey`: the field was closed by Enter or Escape, and the focus goes back to More, where the reader came from
  const endRename = (text: string, keep: boolean, byKey = false) => {
    if (!naming.current) return
    naming.current = false
    setDraft(null)
    if (byKey) moreButton.current?.focus()
    if (!keep || text.trim() === title.trim()) return
    const mine = ++nameSeq.current
    // a name main did not take (no answer, or the call failed) is said, not left as a title that did not change
    void askRename(conversationId, text).then((res) => {
      if (mine !== nameSeq.current) return
      if (res) onRenamed?.(res.title)
      else actions.say('Failed')
    })
  }

  // A jump is taken once: a page that was hidden has this effect set up again when
  // it is shown (PageHost), and the reader is not taken back to a place they left. The request this mount opened on is
  // taken already (the window opened on it, or an earlier mount took it): only a later one jumps.
  const taken = useRef<number | null>(jumpRequest?.seq ?? null)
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
        <h2 id="logs-conversation-title" className="lg-ctitle" title={draft === null ? title : undefined}>
          {draft === null ? title : (
            <input
              ref={takeFocus}
              className="lg-rename"
              aria-label="Name"
              value={draft}
              maxLength={200}
              spellCheck={false}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // an Enter that confirms a word of an input method is not the end of the name
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); endRename(draft, true, true) }
                else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(draft, false, true) }
              }}
              onBlur={() => endRename(draft, true)}
            />
          )}
        </h2>
        <span className="lg-sp" />
        <FlashWord flash={actions.flash} onDismiss={actions.dismissFlash} />
        {show === 'messages' && <ViewSwitch view={mview} onView={chooseView} />}
        <ResumeButton label={actions.resumeLabel} off={actions.resumeOff} why={actions.resumeWhy} onPress={actions.resume} />
        <ExportButton exportAs={actions.exportAs} />
        <DotsButton label="More" expanded={menuAt !== null} onOpen={(el) => { moreButton.current = el; setMenuAt((x) => (x ? null : el)) }} testId="logs-conversation-more" />
        {menuAt && (
          <ItemMenu
            label="Conversation"
            items={conversationMenu({
              live, remove: onDelete, rename: startRename, openFolder: actions.openFolder, openInTokenomics: actions.openInTokenomics,
              folderWhy: actions.folderOff, tokenomicsWhy: actions.tokenomicsOff,
            })}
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
