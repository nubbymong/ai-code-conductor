import React from 'react'
import { ReviewSubToolCard } from './ReviewSubToolCard'

/** codex_review: Codex reviews for Claude Code sessions. Its status is the
 *  one main offers the tool on (see ReviewSubToolCard). */
export default function CodexReviewSubTool() {
  return (
    <ReviewSubToolCard
      tool="codexReview"
      title="Codex review (Claude-driven)"
      toolName="codex_review"
      description="Offered to local Claude Code sessions with a real project folder while Codex is on (Settings, Accounts), a Codex account on the Accounts page can run reviews, and Codex review is on (Settings, General, Built-in Tools). A Claude Code tab through the session helper on a Linux machine is offered it once that machine's last Check found Codex there, and the review then runs on that machine (Linux x86-64 so far; an arm64 machine refuses it with a reason)."
    />
  )
}
