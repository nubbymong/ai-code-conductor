import { memo, useState } from 'react'
import { SanitizedMarkdown } from '../github/SanitizedMarkdown'
import { renderTranscriptMarkdown } from '../../utils/markdownSanitizer'

/**
 * Renders one transcript message body (kind==='message') as sanitized markdown.
 *
 * Security: routes through the single audited `SanitizedMarkdown` render site
 * with `renderTranscriptMarkdown` — the IDENTICAL hardened allowlist used for
 * GitHub comments (https-only links, no <img>, no inline event handlers, no
 * <script>). Transcript content is untrusted, so the allowlist is not loosened.
 *
 * Long messages: clamped to ~`clampLines` rendered lines with a "Show more"
 * expander. The collapsed body is capped by max-height (CSS line-clamp by row
 * count) so a wall-of-text turn doesn't dominate the transcript; the expander
 * only appears once the content is long enough to be clipped.
 *
 * Memoized: re-renders only when `content`/`clampLines` change (shallow primitive
 * compare). The transcript window can re-render frequently as new turns stream
 * in; this keeps already-rendered messages stable.
 */
export interface MarkdownMessageProps {
  content: string
  /** Rendered-line clamp before the "show more" expander appears. Default ~80. */
  clampLines?: number
  /** The expander's words (default "Show more" and "Show less"; the Logs page says More and Less). */
  words?: { more: string; less: string }
  /** The expander's own class, in place of the default utilities (a page that styles it itself). */
  buttonClassName?: string
}

/** About how many characters a rendered line holds: a paragraph counts as the lines it wraps to. */
const CHARS_PER_LINE = 100

/**
 * Heuristic line count: the source's lines, each as many as it wraps to (jsdom has no
 * layout, and measuring scrollHeight at runtime would flash the full content before
 * clamping). A turn longer than the clamp gets the expander; shorter turns render verbatim.
 */
function estimateLines(content: string): number {
  if (content.length === 0) return 0
  let n = 0
  for (const line of content.split('\n')) n += Math.max(1, Math.ceil(line.length / CHARS_PER_LINE))
  return n
}

const DEFAULT_BUTTON = 'mt-1 text-xs font-medium text-[var(--accent)] hover:underline focus:outline focus:outline-1 focus:outline-[var(--accent)] rounded'

function MarkdownMessageImpl({ content, clampLines = 80, words = { more: 'Show more', less: 'Show less' }, buttonClassName }: MarkdownMessageProps) {
  const [expanded, setExpanded] = useState(false)
  const clampable = estimateLines(content) > clampLines
  const clamped = clampable && !expanded

  return (
    <div className="logs-md">
      <div
        data-clamped={clamped ? 'true' : 'false'}
        className="overflow-hidden transition-[max-height] duration-200 ease-out"
        style={
          clamped
            ? // ~1.5rem per clamped row — a soft cap that fades the tail.
              { maxHeight: `${clampLines * 1.5}rem` }
            : undefined
        }
      >
        <SanitizedMarkdown
          source={content}
          render={renderTranscriptMarkdown}
          className="logs-md-body text-sm leading-relaxed text-[var(--text-primary)] max-w-none"
        />
      </div>
      {clampable && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className={buttonClassName ?? DEFAULT_BUTTON}
        >
          {expanded ? words.less : words.more}
        </button>
      )}
    </div>
  )
}

const MarkdownMessage = memo(MarkdownMessageImpl)
MarkdownMessage.displayName = 'MarkdownMessage'

export default MarkdownMessage
