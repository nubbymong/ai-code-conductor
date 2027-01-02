import SectionFrame from '../SectionFrame'

interface Props {
  sessionId: string
  id: string
  title: string
}

/**
 * A section of the GitHub panel for a session whose git main did not read: it runs on
 * another machine, and its git is read where it runs, or not at all (PARI42 pull request
 * 1, #828 and #829). The panel's data is kept by repository, not by session, so the
 * sections that draw it would show whatever another session of this computer synced for
 * the same repository, under a header that says Not read. They say Not read instead.
 */
export default function NotReadSection({ sessionId, id, title }: Props) {
  return (
    <SectionFrame sessionId={sessionId} id={id} title={title} summary="Not read" emptyIndicator>
      <div className="text-xs text-overlay0">Not read</div>
    </SectionFrame>
  )
}
