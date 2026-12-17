// One state of the Logs page, in its own place (LOGS40): a few words, and at most one
// action of one to three words ("Retry", "Turn on"). No sentence, no spinner. The list,
// a group, the open conversation and the search all say their state through this.
export default function LogState({ words, action, onAction, className }: {
  words: string
  action?: string
  onAction?: () => void
  className?: string
}) {
  return (
    <div className={`lg-state${className ? ` ${className}` : ''}`} role="status" data-testid="logs-state">
      <span>{words}</span>
      {action && onAction && <button type="button" className="lg-retry" onClick={onAction}>{action}</button>}
    </div>
  )
}
