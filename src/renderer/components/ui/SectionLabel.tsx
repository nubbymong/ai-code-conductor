import React from 'react'
/** `flush`: no space below it, for a label that stands in a row of its own (a settings card's header, centred beside its icon). */
export function SectionLabel({ children, flush }: { children: React.ReactNode; flush?: boolean }) {
  return <div style={{ fontSize:9.5, letterSpacing:'.12em', textTransform:'uppercase', fontWeight:700, color:'var(--text-muted)', marginBottom: flush ? 0 : 9 }}>{children}</div>
}
