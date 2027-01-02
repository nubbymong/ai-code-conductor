import React from 'react'
import type { TkIndexStatus } from '../../../shared/types'
import { WaitColumn } from '../ui/Waiting'

interface Props {
  status: TkIndexStatus | null
}

/** The first index of the usage data, as the waiting part: the line across the top, the word, and the
 *  files done of the files there are (a real number, so the line fills to it). */
export function IndexingState({ status }: Props) {
  const filesDone = status?.filesDone ?? 0
  const filesTotal = status?.filesTotal ?? 0

  return (
    <div className="flex flex-col items-center justify-center py-20 px-8">
      <div className="w-[320px] max-w-full">
        <WaitColumn word="Indexing usage data" done={filesDone} total={filesTotal} unit="files" testId="tk-indexing-wait" />
      </div>
    </div>
  )
}
