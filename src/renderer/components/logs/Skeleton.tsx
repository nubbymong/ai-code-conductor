// The page's own shape in grey bars, for what is on its way (LOGS40): no spinner and
// no words. Used by the list, the open conversation, its older pages and its outline's
// neighbours, so what is loading looks the same everywhere on the page.
export default function Skeleton({ className }: { className?: string }) {
  return (
    <div className={`lg-skel${className ? ` ${className}` : ''}`} aria-hidden="true" data-testid="logs-skeleton">
      <i style={{ width: '72%' }} />
      <i style={{ width: '90%' }} />
      <i style={{ width: '48%' }} />
    </div>
  )
}
