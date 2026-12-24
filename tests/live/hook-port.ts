/**
 * 2.1.3-beta.43 (ADR-061; helper protocol section 15, "The tool events port"):
 * the question a live check puts to a holder on another machine. The port is
 * for the app's own computer only, so such a holder is started without
 * `--hook-port` and must refuse it. The check speaks the frames itself: the
 * app's own connection does not ask for `hook-http` yet.
 */
import { FrameReader, encodeJsonFrame } from '../../src/main/session-helper/protocol'
import type { ExecStream } from '../../src/main/remote-helper/ssh-exec'

/** Over one `bridge` stream, its hello line first: ack `hook-http` beside
 *  `local`, ask `hook.listen`, and give back the holder's capabilities and its
 *  answer. The stream is the caller's to destroy. */
export function askHookListen(stream: ExecStream, ms = 30_000): Promise<{ caps: string[]; answer: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const frames = new FrameReader('helper_to_app')
    let head = Buffer.alloc(0)
    let caps: string[] | null = null
    const done = (act: () => void): void => {
      clearTimeout(timer)
      stream.off('data', onData)
      act()
    }
    const timer = setTimeout(() => done(() => reject(new Error(caps ? 'no answer to hook.listen' : 'no hello line from the holder'))), ms)
    const onData = (chunk: Buffer): void => {
      let rest = chunk
      try {
        if (!caps) {
          head = Buffer.concat([head, chunk])
          const end = head.indexOf(10)
          if (end < 0) return
          const line = head.subarray(0, end).toString('utf8')
          caps = (JSON.parse(line.slice(line.indexOf('{'))) as { caps: string[] }).caps
          rest = head.subarray(end + 1)
          stream.write(encodeJsonFrame({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'hook-http'] }))
          stream.write(encodeJsonFrame({ t: 'hook.listen', id: 2 }))
        }
        for (const frame of frames.push(rest)) {
          if (frame.kind !== 0) continue
          const json = frame.json as Record<string, unknown>
          if (json.re === 2) {
            const offered = caps
            done(() => resolve({ caps: offered, answer: json }))
            return
          }
        }
      } catch (e) {
        done(() => reject(e))
      }
    }
    stream.on('data', onData)
  })
}
