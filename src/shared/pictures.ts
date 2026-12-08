/**
 * 2.1.3-beta.32 (plan v3.2 D17, D18; planning #554): the pictures folder the
 * app kept before this beta. The contract lane (L0) sets the two answers here;
 * lane L2 fills this file and serves the two calls (pictures:summary,
 * pictures:clear), and Settings draws one line from the summary while the
 * folder holds pictures: the count and the size, and Clear. Nothing is ever
 * deleted without that press.
 */

/** What the folder holds: how many pictures, their size in bytes, and the
 *  oldest one's date (ms since the epoch; absent when it holds none). */
export interface PicturesSummary {
  ok: true
  count: number
  bytes: number
  oldest?: number
}

/** The summary, or a folder that could not be read (its reason for the log). */
export type PicturesSummaryAnswer = PicturesSummary | { ok: false; why: string }

/** What one Clear did: how many pictures it removed and how many bytes that
 *  freed, and how many it could not remove; or why it removed nothing. */
export type PicturesClearResult =
  | { ok: true; removed: number; bytes: number; left: number }
  | { ok: false; why: string }
