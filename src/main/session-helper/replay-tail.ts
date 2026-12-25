/**
 * The reading of terminal sequences that replay-queries.ts extends, to take a
 * take-over's queries out of its replay (2.1.3-beta.13, plan section A3): a
 * reader of the sequences is told where each starts, where a CSI ends and with
 * what, where a DCS string hooks and where a string ends. Here those hooks do
 * nothing.
 */

/** The parser's states, as far as they matter here (and in replay-queries.ts). */
const GROUND = 0
export const ESC = 1
/** After ESC and one or more intermediate bytes (0x20-0x2f). */
const ESC_MORE = 2
export const CSI = 3
/** A CSI that went wrong (a prefix byte after a parameter): read to its end, then nothing done. */
const CSI_IGNORE = 4
/** An OSC string: BEL, ST, CAN or SUB ends it. */
export const OSC = 5
/**
 * A DCS string, or an SOS, PM or APC one: ST, CAN or SUB ends it, and the C0 controls in it do nothing. As in
 * xterm.js, a character past U+009F ends it in error, except in a DCS string past its final byte, or one the tab
 * ignores to its end.
 */
export const STRING = 6

/** As xterm.js: at most 32 parameters, each at most 2^31 - 1. */
const PARAMS_MAX = 32
const PARAM_MAX = 0x7fffffff

/** Reads a sequence as xterm.js does, one character at a time, over as many pieces as it takes. */
export class Reader {
  protected state = GROUND
  /** The CSI's or DCS string's prefix byte (? > < =), or 0. */
  protected prefix = 0
  protected params: number[] = []
  private param = 0
  /** A CSI or DCS parameter, prefix or separator byte was read. */
  private any = false
  /** A CSI or DCS intermediate byte was read. */
  private more = false
  /**
   * The CSI's or DCS string's intermediate bytes, as the tab collects them (`$` for DECRQM and DECRQSS; `!` alone for
   * a soft reset). After ESC, only its first intermediate (`#` for ESC # 8).
   */
  protected inter = ''
  /** The CSI's digits go to a sub-parameter (after a colon), until the next semicolon. */
  private sub = false
  /** The string read is a DCS one. */
  protected dcs = false
  /**
   * The DCS string's final byte was read, or a byte the tab ignores the string from (a prefix after a parameter, a
   * parameter after an intermediate): past it, a character past U+009F is its text, not an error.
   */
  protected hooked = false
  /** Reads `text` from `from` to `end`: what came before `from` was read already, in this state. */
  read(text: string, end: number, from = 0): void {
    for (let i = from; i < end; i++) {
      const c = text.charCodeAt(i)
      // In any state: ESC starts a sequence, CAN and SUB end one, and the 8-bit controls act as in the tab. ESC
      // ends a string as its end does (the tab acts on it); CAN and SUB cancel it.
      if (c === 0x1b) { this.leave(i, true); this.state = ESC; this.began(i); continue }
      if (c === 0x18 || c === 0x1a) { this.leave(i, false); this.state = GROUND; continue }
      if (c >= 0x80 && c <= 0x9f) { this.c1(c, i); continue }
      if (c === 0x7f) continue // DEL: nothing, in any state
      switch (this.state) {
        case GROUND:
          if (c < 0x20) this.execute(c, i, true)
          break
        case ESC:
          this.inEscape(c, i)
          break
        case ESC_MORE:
          if (c < 0x20) this.execute(c, i, false)
          else if (c >= 0x30) {
            this.state = GROUND
          }
          break
        case CSI:
          this.inCsi(c, i)
          break
        case CSI_IGNORE:
          if (c < 0x20) this.execute(c, i, false)
          else if (c >= 0x40 && c <= 0x7e) {
            this.state = GROUND
          }
          break
        case OSC:
          if (c === 0x07) { this.leave(i, true); this.state = GROUND }
          break
        case STRING:
          // A string's text, and the C0 controls in it: nothing. A character past U+009F ends it in error, as in
          // the tab, which reads what follows as text; in a DCS string past its final byte, or one the tab ignores to
          // its end, it is the string's text.
          if (c >= 0xa0) { if (!this.hooked) { this.leave(i, false); this.state = GROUND } }
          else if (this.dcs && !this.hooked && c >= 0x20) {
            if (c >= 0x40 || (c >= 0x30 && (this.more || (c >= 0x3c && this.any)))) {
              this.hooked = true
              if (c >= 0x40) this.hook(c)
            } else if (c >= 0x30) {
              // A prefix only as the first byte: one after a parameter is the ignore above.
              if (c >= 0x3c) this.prefix = c
              this.any = true
            } else {
              this.more = true
              this.inter += String.fromCharCode(c)
            }
          }
          break
      }
    }
  }

  private inEscape(c: number, i: number): void {
    if (c < 0x20) this.execute(c, i, false)
    else if (c === 0x5b) this.startCsi()
    else if (c === 0x5d) this.state = OSC
    else if (c === 0x50 || c === 0x58 || c === 0x5e || c === 0x5f) this.startString(c === 0x50)
    else if (c <= 0x2f) { this.state = ESC_MORE; this.inter = String.fromCharCode(c) }
    else {
      // A final byte; a character past 0x7e ends it in error.
      this.state = GROUND
      if (c <= 0x7e) this.escape(c, i)
    }
  }

  private inCsi(c: number, i: number): void {
    if (c < 0x20) this.execute(c, i, false)
    else if (this.more && c >= 0x30 && c <= 0x3f) this.state = CSI_IGNORE
    else if (c >= 0x30 && c <= 0x39) {
      if (!this.sub) this.param = Math.min(PARAM_MAX, this.param * 10 + c - 0x30)
      this.any = true
    } else if (c === 0x3b) {
      if (this.params.length < PARAMS_MAX) this.params.push(this.param)
      this.param = 0
      this.sub = false
      this.any = true
    } else if (c === 0x3a) {
      // A sub-parameter, as in xterm.js: it belongs to the parameter before it, and is no parameter of its own.
      this.sub = true
      this.any = true
    } else if (c >= 0x3c && c <= 0x3f) {
      // A prefix (? > < =) only as the first byte.
      if (this.any) this.state = CSI_IGNORE
      else {
        this.prefix = c
        this.any = true
      }
    } else if (c <= 0x2f) {
      this.more = true
      this.inter += String.fromCharCode(c)
    } else {
      this.state = GROUND
      if (c <= 0x7e) {
        if (this.params.length < PARAMS_MAX) this.params.push(this.param)
        this.csiEnd(c, i)
      }
    }
  }

  // ── what a reader of the sequences themselves is told (replay-queries.ts); nothing here ──

  /** A sequence starts at `i`: an ESC, or an 8-bit CSI, OSC, DCS, SOS, PM or APC introducer. */
  protected began(_i: number): void { /* nothing here */ }
  /** The CSI read ends with its final byte, `final`, at `i`, intermediates or not; its prefix, intermediates and parameters are read. */
  protected csiEnd(_final: number, _i: number): void { /* nothing here */ }
  /** The DCS string read reaches its final byte, `final`, where the tab hooks it; its prefix and intermediates are read. Not told for one the tab ignores. */
  protected hook(_final: number): void { /* nothing here */ }
  /** The string read (OSC, DCS, SOS, PM or APC) ends at `i`: `done` when the tab acts on it there (ESC, ST, and BEL for an OSC), not when CAN, SUB, another 8-bit control or an error cuts it short. */
  protected stringEnd(_i: number, _done: boolean): void { /* nothing here */ }

  /** Whatever ends at `i` ends a string being read. */
  private leave(i: number, done: boolean): void {
    if (this.state === OSC || this.state === STRING) this.stringEnd(i, done)
  }

  private startString(dcs: boolean): void {
    this.state = STRING
    this.dcs = dcs
    this.hooked = false
    this.any = false
    this.more = false
    this.prefix = 0
    this.inter = ''
  }

  private c1(c: number, i: number): void {
    // ST ends a string as its end does; any other 8-bit control cuts it short.
    this.leave(i, c === 0x9c)
    if (c === 0x9b) { this.startCsi(); this.began(i) }
    else if (c === 0x9d) { this.state = OSC; this.began(i) }
    else if (c === 0x90 || c === 0x98 || c === 0x9e || c === 0x9f) { this.startString(c === 0x90); this.began(i) }
    else {
      this.state = GROUND
    }
  }

  private startCsi(): void {
    this.state = CSI
    this.prefix = 0
    this.params = []
    this.param = 0
    this.any = false
    this.more = false
    this.inter = ''
    this.sub = false
  }

  /** A C0 control the tab carries out, at `i`; `ground`: outside any sequence. */
  protected execute(_c: number, _i: number, _ground: boolean): void { /* nothing here */ }
  /** An ESC sequence ends with its final byte, `final`, at `i`. */
  protected escape(_final: number, _i: number): void { /* nothing here */ }
}
