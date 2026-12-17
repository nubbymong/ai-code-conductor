/**
 * 2.1.3-beta.40 (lane STAT40, PR 2: the fold): the Services part only draws what the title bar's feed has read
 * (components/statuses/useTitleStatusFeed.ts), so a test that mounts the part alone mounts the feed beside it, as the
 * title bar does. `servicesOpen` is the part's own `open`.
 */
import { createElement, Fragment, type ComponentProps } from 'react'
import ConductorHealthPill from '../../../../src/renderer/components/ConductorHealthPill'
import { TitleStatusFeed } from '../../../../src/renderer/components/statuses/useTitleStatusFeed'

export default function PillWithFeed(props: ComponentProps<typeof ConductorHealthPill>) {
  return createElement(Fragment, null, createElement(TitleStatusFeed, { servicesOpen: props.open }), createElement(ConductorHealthPill, props))
}
