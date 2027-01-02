// 2.1.3-beta.34 (freeze tracking, item 1): index.ts imports this FIRST, so
// the program starts, sync file calls and JSON work of every module it loads
// after are timed (main-thread-timing.ts). The module objects are the ones
// Node hands every caller (require), never a copy, so a call made through any
// import of them later is timed. Nothing a call answers changes.
//
// 2.1.3-beta.37 (crash recovery phase 1): Electron's dialog.showErrorBox too,
// by the same rule (same arguments, same answer, it blocks as before), so a
// wait on the user is flagged in the hang label and is never a hang or a
// freeze. No call site changes.
import { installMainThreadTiming, installUserWaitFlag } from './main-thread-timing'

installMainThreadTiming({ childProcess: require('child_process') as object, fs: require('fs') as object, json: JSON })
installUserWaitFlag((require('electron') as { dialog?: object }).dialog)
