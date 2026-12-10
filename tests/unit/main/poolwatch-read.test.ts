// beta.34 freeze tracking, item 4: PoolWatch's samples and findings for a
// freeze's minutes, read only (a stand-in file system that has no write at
// all), the tail of each file only, figures and kinds only (a finding's
// title and details never), and null where PoolWatch is not installed.
import { describe, it, expect } from 'vitest'
import { readPoolWatch, poolWatchDir, dayFolders, TAIL_BYTES } from '../../../src/main/poolwatch-read'

const T = new Date(2026, 11, 10, 14, 0, 30).getTime()
const day = dayFolders(T, T)[0]
const DIR = 'P:\\PW'
const at = (secs: number) => {
  const d = new Date(T + secs * 1000)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}

function fakeFs(files: Record<string, string>) {
  const reads: Array<{ file: string; len: number; pos: number }> = []
  const dirs = new Set<string>()
  for (const f of Object.keys(files)) {
    const parts = f.split('\\')
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('\\'))
  }
  return {
    reads,
    fs: {
      stat: async (p: string) => {
        if (dirs.has(p)) return { isDirectory: () => true, size: 0 }
        if (p in files) return { isDirectory: () => false, size: Buffer.byteLength(files[p]) }
        throw new Error('ENOENT')
      },
      open: async (p: string, flags: 'r') => {
        expect(flags).toBe('r')
        return {
          read: async (buf: Buffer, off: number, len: number, pos: number) => {
            reads.push({ file: p, len, pos })
            const n = Buffer.from(files[p]).copy(buf, off, pos, pos + len)
            return { bytesRead: n }
          },
          close: async () => {},
        }
      },
    },
  }
}

describe('PoolWatch, read only', () => {
  it('the samples and findings in the freeze\'s minutes, figures and kinds only', async () => {
    const f = `${DIR}\\data\\${day}`
    const { fs } = fakeFs({
      [`${f}\\lag.csv`]: `time,timer_ms,message_ms,file_ms,dwm_missed\n${at(-3600)},5,5,5,0\n${at(2)},1800,40,12,3\n`,
      [`${f}\\load.csv`]: `time,cpu_fraction,run_queue\n${at(3)},0.97,14\n`,
      [`${f}\\findings.jsonl`]: `${JSON.stringify({ time: at(4), kind: 'PoolGrowth', severity: 'warn', title: 'C:\\Users\\someone\\x.exe grew', pid: 4242, details: 'secret' })}\n{bad\n`,
    })
    const r = await readPoolWatch(T, T + 9_000, { dir: DIR, fs })
    expect(r).toEqual({
      detailed: true,
      lag: [{ time: at(2), timerMs: 1800, messageMs: 40, fileMs: 12, dwmMissed: 3 }],
      load: [{ time: at(3), cpu: 0.97, runQueue: 14 }],
      findings: [{ time: at(4), kind: 'PoolGrowth', severity: 'warn' }],
      pcLagged: true,
    })
    expect(JSON.stringify(r)).not.toMatch(/Users|secret|4242/)
  })

  it('no day folder (Detailed recording off): detailed false, nothing else', async () => {
    const { fs } = fakeFs({ [`${DIR}\\reports\\a.html`]: 'x' })
    expect(await readPoolWatch(T, T + 1_000, { dir: DIR, fs })).toEqual({ detailed: false, lag: [], load: [], findings: [], pcLagged: null })
  })

  it('not installed, or not Windows: null', async () => {
    const { fs } = fakeFs({})
    expect(await readPoolWatch(T, T + 1_000, { dir: DIR, fs })).toBeNull()
    expect(await readPoolWatch(T, T + 1_000, { dir: null, fs })).toBeNull()
    expect(poolWatchDir({}, 'linux')).toBeNull()
    expect(poolWatchDir({ ProgramData: 'D:\\PD' }, 'win32')).toBe('D:\\PD\\PoolWatch')
  })

  // Fix round (review NIT 10): PoolWatch's guide says a day's rows of one
  // CSV file can go on in a numbered file next to it (lag-2.csv, then
  // lag-3.csv), when an update changed its columns or another program refused
  // its open: read them together, by each file's own header, in time order.
  it('the day\'s numbered files are read too, each by its own header, rows in time order', async () => {
    const f = `${DIR}\\data\\${day}`
    const { fs } = fakeFs({
      [`${f}\\lag.csv`]: `time,timer_ms,message_ms,file_ms,dwm_missed\n${at(4)},5,5,5,0\n`,
      // An update changed the columns: the numbered file has its own order.
      [`${f}\\lag-2.csv`]: `time,dwm_missed,timer_ms,message_ms,file_ms,committed_paged_bytes\n${at(2)},3,1800,40,12,99\n`,
      [`${f}\\lag-3.csv`]: `time,timer_ms,message_ms,file_ms,dwm_missed\n${at(6)},7,7,7,1\n`,
      [`${f}\\load-2.csv`]: `time,cores,cpu_fraction,run_queue\n${at(3)},8,0.97,14\n`,
    })
    const r = await readPoolWatch(T, T + 9_000, { dir: DIR, fs })
    expect(r?.lag).toEqual([
      { time: at(2), timerMs: 1800, messageMs: 40, fileMs: 12, dwmMissed: 3 },
      { time: at(4), timerMs: 5, messageMs: 5, fileMs: 5, dwmMissed: 0 },
      { time: at(6), timerMs: 7, messageMs: 7, fileMs: 7, dwmMissed: 1 },
    ])
    expect(r?.load).toEqual([{ time: at(3), cpu: 0.97, runQueue: 14 }])
    expect(r?.pcLagged).toBe(true)
  })

  it('reads only the tail of a big file, and drops the partial first line', async () => {
    const f = `${DIR}\\data\\${day}`
    const filler = `${at(-7200)},1,1,1,0\n`.repeat(Math.ceil((TAIL_BYTES * 2) / 30))
    const { fs, reads } = fakeFs({ [`${f}\\lag.csv`]: `time,timer_ms\n${filler}${at(1)},20,20,20,0\n` })
    const r = await readPoolWatch(T, T + 1_000, { dir: DIR, fs })
    expect(reads.every((x) => x.len <= TAIL_BYTES)).toBe(true)
    expect(r?.lag).toEqual([{ time: at(1), timerMs: 20, messageMs: 20, fileMs: 20, dwmMissed: 0 }])
    expect(r?.pcLagged).toBe(false)
  })
})
