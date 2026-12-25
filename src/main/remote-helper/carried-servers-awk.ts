// The merge the `carryservers` script runs on a POSIX machine (scripts.ts): the
// MCP servers of one account's settings file added to another's where it has
// none of that name, both files on that machine, and nothing of an entry in
// anything the script prints. An awk program, since a machine is sure to have no
// other reader of JSON; it goes on the exec's input, so it may hold what a
// script's own text may not (quotes, backslashes, line ends).
//
// THE RULE is the one this computer keeps (providers/claude/carried-servers.ts):
// by name, at the top level and under the folder's entry of `projects`, with the
// folder's approvals of its own server file; what the new account has is never
// changed, another folder's entry is left alone, the app's own entries are not
// carried. The new account's file keeps its every byte (but a byte order mark at
// its head), and it ends with a line end: only what it lacks is put in, after the
// `{` or `[` that opens the place it goes. Both files are checked against the
// whole grammar of JSON before anything is read from them: one that is not JSON
// answers `unreadable`.
//
// Read with: `SRC` and `DST` the two files (DST a copy of the target), `AICC_OUT`
// the merged file, `AICC_REPORT` the lines the script reads (`state ok`,
// `state nothing`, `state unreadable`; `added <JSON name>`, `kept <JSON name>`),
// `AICC_F1`, `AICC_F2`, `AICC_F3` the folders the session's entry may be filed
// under, `AICC_CASE` 1 where folder names match in any case.
export const CARRY_SERVERS_AWK = String.raw`
BEGIN { BS = sprintf("%c", 92); Q = sprintf("%c", 34); nf = 0 }
FNR == 1 { nf++; sub(/^\357\273\277/, "") }
{ if (nf == 2) line[FNR] = $0; toks(nf, $0, FNR); if (nf == 2) last = FNR }
function add(w, v, ln, col) { n[w]++; t[w, n[w]] = v; if (w == 2) { L[n[w]] = ln; C[n[w]] = col } }
function toks(w, s, ln,   p, m, i, o, c, ch, off, lit, str, q, b, len, closed) {
  m = split(s, p, Q)
  off = 1
  for (i = 1; i <= m; i++) {
    o = p[i]; lit = ""
    for (c = 1; c <= length(o); c++) {
      ch = substr(o, c, 1)
      if (index("{}[]:,", ch)) { if (lit != "") add(w, lit, ln, 0); lit = ""; add(w, ch, ln, off + c - 1) }
      else if (ch == " " || ch == "\t" || ch == "\r") { if (lit != "") add(w, lit, ln, 0); lit = "" }
      else lit = lit ch
    }
    if (lit != "") add(w, lit, ln, 0)
    off += length(o)
    if (i == m) return
    str = Q; off++; closed = 0
    while (++i <= m) {
      q = p[i]; len = length(q); b = 0
      while (b < len && substr(q, len - b, 1) == BS) b++
      if (i == m) break
      str = str q Q; off += len + 1
      if (b % 2 == 0) { closed = 1; break }
    }
    if (!closed) { bad[w] = 1; return }
    add(w, str, ln, 0)
  }
}
function str(v,   s) {
  s = substr(v, 2, length(v) - 2)
  if (index(s, BS)) gsub(/\\["\\\/bfnrt]|\\u[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]/, "", s)
  return !index(s, BS) && s !~ /[\001-\037]/
}
function scalar(v) {
  if (substr(v, 1, 1) == Q) return str(v)
  return v == "true" || v == "false" || v == "null" || v ~ /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/
}
# The file is one object and every token stands where the grammar puts it: st is what the next one may be.
function whole(w,   i, d, v, open, st) {
  if (bad[w] || n[w] < 2 || t[w, 1] != "{") return 0
  st = "value"
  for (i = 1; i <= n[w]; i++) {
    v = t[w, i]
    if (i > 1 && d == 0) return 0
    if (st == "key" || st == "first key") {
      if (st == "first key" && v == "}") { d--; st = "after" }
      else if (substr(v, 1, 1) == Q && str(v)) st = "colon"
      else return 0
    } else if (st == "colon") {
      if (v != ":") return 0
      st = "value"
    } else if (st == "after") {
      if (v == ",") st = open[d] == "{" ? "key" : "value"
      else if (v == (open[d] == "{" ? "}" : "]")) d--
      else return 0
    } else if (st == "first value" && v == "]") { d--; st = "after" }
    else if (v == "{") { open[++d] = v; st = "first key" }
    else if (v == "[") { open[++d] = v; st = "first value" }
    else if (scalar(v)) st = "after"
    else return 0
  }
  return d == 0 && st == "after"
}
function skip(w, i,   d, v) {
  v = t[w, i]
  if (v != "{" && v != "[") return i + 1
  d = 0
  do { v = t[w, i]; if (v == "{" || v == "[") d++; else if (v == "}" || v == "]") d--; i++ } while (d > 0 && i <= n[w])
  return i
}
function member(w, i, key,   j) {
  if (!i || t[w, i] != "{") return 0
  j = i + 1
  while (j <= n[w] && t[w, j] != "}") {
    if (t[w, j] == key) return j + 2
    j = skip(w, j + 2)
    if (t[w, j] == ",") j++
  }
  return 0
}
function raw(w, i,   j, e, s) { e = skip(w, i); s = ""; for (j = i; j < e; j++) s = s t[w, j]; return s }
function join(a, b) { return a == "" ? b : (b == "" ? a : a "," b) }
function into(i, text) { if (text != "") ins[i] = join(ins[i], text) }
function missing(sobj, tobj,   j, k, v, at, out) {
  out = ""
  j = sobj + 1
  while (j <= n[1] && t[1, j] != "}") {
    k = t[1, j]; v = j + 2
    if (k != Q "conductor" Q && k != Q "conductor-vision" Q) {
      at = tobj ? member(2, tobj, k) : 0
      if (!at) { out = join(out, k ":" raw(1, v)); added[++na] = k }
      else if (raw(2, at) != raw(1, v)) kept[++nk] = k
    }
    j = skip(1, v)
    if (t[1, j] == ",") j++
  }
  return out
}
function name(tok,   s, i, c, out) {
  s = substr(tok, 2, length(tok) - 2); out = ""
  for (i = 1; i <= length(s); i++) { c = substr(s, i, 1); if (c == BS) { i++; c = substr(s, i, 1) }; out = out c }
  return folder(out)
}
function folder(p) { sub(/\/+$/, "", p); return ENVIRON["AICC_CASE"] == "1" ? tolower(p) : p }
function servers(se, te,   sm, tm, x) {
  sm = member(1, se, Q "mcpServers" Q)
  if (!sm || t[1, sm] != "{") return ""
  tm = te ? member(2, te, Q "mcpServers" Q) : 0
  if (!tm) { x = missing(sm, 0); return x == "" ? "" : Q "mcpServers" Q ":{" x "}" }
  if (t[2, tm] == "{") into(tm, missing(sm, tm))
  return ""
}
function approvals(se, te,   lists, i, j, sl, tl, more, v, out, said, usable) {
  lists[1] = Q "enabledMcpjsonServers" Q; lists[2] = Q "disabledMcpjsonServers" Q
  for (i = 1; i <= 2; i++) {
    tl = te ? member(2, te, lists[i]) : 0
    if (!tl) continue
    if (t[2, tl] != "[") return ""
    for (j = tl + 1; j < skip(2, tl) - 1; j++) said[t[2, j]] = 1
  }
  out = ""
  for (i = 1; i <= 2; i++) {
    sl = member(1, se, lists[i])
    if (!sl || t[1, sl] != "[") continue
    more = ""
    for (j = sl + 1; j < skip(1, sl) - 1; j++) {
      v = t[1, j]
      if (substr(v, 1, 1) == Q && !(v in said)) { more = join(more, v); said[v] = 1 }
    }
    if (more == "") continue
    tl = te ? member(2, te, lists[i]) : 0
    if (tl) into(tl, more); else out = join(out, lists[i] ":[" more "]")
  }
  sl = member(1, se, Q "enableAllProjectMcpServers" Q)
  if (sl && (t[1, sl] == "true" || t[1, sl] == "false") && !(te && member(2, te, Q "enableAllProjectMcpServers" Q))) {
    out = join(out, Q "enableAllProjectMcpServers" Q ":" t[1, sl])
  }
  return out
}
function report(s) { print s > ENVIRON["AICC_REPORT"] }
END {
  if (!whole(1) || !whole(2)) { report("state unreadable"); exit 0 }
  P = Q "projects" Q
  into(1, servers(1, 1))
  sp = member(1, 1, P)
  tp = member(2, 1, P)
  if (sp && t[1, sp] == "{" && (!tp || t[2, tp] == "{")) {
    if (ENVIRON["AICC_F1"] != "") want[folder(ENVIRON["AICC_F1"])] = 1
    if (ENVIRON["AICC_F2"] != "") want[folder(ENVIRON["AICC_F2"])] = 1
    if (ENVIRON["AICC_F3"] != "") want[folder(ENVIRON["AICC_F3"])] = 1
    fresh = ""
    for (j = sp + 1; j <= n[1] && t[1, j] != "}"; ) {
      k = t[1, j]; se = j + 2
      nm = name(k)
      if ((nm in want) && !(nm in done) && t[1, se] == "{") {
        done[nm] = 1
        te = 0; taken = 0
        if (tp) for (h = tp + 1; h <= n[2] && t[2, h] != "}"; ) {
          if (name(t[2, h]) == nm) { taken = 1; if (t[2, h + 2] == "{") te = h + 2; break }
          h = skip(2, h + 2); if (t[2, h] == ",") h++
        }
        if (te || !taken) {
          parts = join(servers(se, te), approvals(se, te))
          if (parts != "") { if (te) into(te, parts); else fresh = join(fresh, k ":{" parts "}") }
        }
      }
      j = skip(1, se); if (t[1, j] == ",") j++
    }
    if (fresh != "") { if (tp) into(tp, fresh); else into(1, P ":{" fresh "}") }
  }
  for (i = 1; i <= nk; i++) report("kept " kept[i])
  changed = 0
  for (i = n[2]; i >= 1; i--) if (i in ins) {
    changed = 1
    text = ins[i]
    if (t[2, i + 1] != "}" && t[2, i + 1] != "]") text = text ","
    line[L[i]] = substr(line[L[i]], 1, C[i]) text substr(line[L[i]], C[i] + 1)
  }
  if (!changed) { report("state nothing"); exit 0 }
  for (i = 1; i <= last; i++) print line[i] > ENVIRON["AICC_OUT"]
  for (i = 1; i <= na; i++) report("added " added[i])
  report("state ok")
}
`
