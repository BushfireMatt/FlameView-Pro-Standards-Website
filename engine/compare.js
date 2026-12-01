// Search, Differences and Summary — ports of app.py (AS3959-Viewer), with an
// exact port of Python's difflib.SequenceMatcher (autojunk off) so the results
// match the Windows version word for word.

// ── difflib.SequenceMatcher (autojunk=False, no junk) ──────────────────────
export class SequenceMatcher {
  constructor(a, b) {
    this.a = a; this.b = b;
    this.b2j = new Map();
    b.forEach((x, j) => { const k = typeof x === 'string' ? x : JSON.stringify(x); if (!this.b2j.has(k)) this.b2j.set(k, []); this.b2j.get(k).push(j); });
    this._blocks = null;
  }
  key(x) { return typeof x === 'string' ? x : JSON.stringify(x); }
  findLongestMatch(alo, ahi, blo, bhi) {
    let besti = alo, bestj = blo, bestsize = 0;
    let j2len = new Map();
    for (let i = alo; i < ahi; i++) {
      const newj2len = new Map();
      for (const j of this.b2j.get(this.key(this.a[i])) || []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) || 0) + 1;
        newj2len.set(j, k);
        if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
      }
      j2len = newj2len;
    }
    return [besti, bestj, bestsize];
  }
  getMatchingBlocks() {
    if (this._blocks) return this._blocks;
    const la = this.a.length, lb = this.b.length;
    const queue = [[0, la, 0, lb]], blocks = [];
    while (queue.length) {
      const [alo, ahi, blo, bhi] = queue.pop();
      const [i, j, k] = this.findLongestMatch(alo, ahi, blo, bhi);
      if (k) {
        blocks.push([i, j, k]);
        if (alo < i && blo < j) queue.push([alo, i, blo, j]);
        if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
      }
    }
    blocks.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const out = [];
    let i1 = 0, j1 = 0, k1 = 0;
    for (const [i2, j2, k2] of blocks) {
      if (i1 + k1 === i2 && j1 + k1 === j2) k1 += k2;
      else { if (k1) out.push([i1, j1, k1]); i1 = i2; j1 = j2; k1 = k2; }
    }
    if (k1) out.push([i1, j1, k1]);
    out.push([la, lb, 0]);
    return (this._blocks = out);
  }
  getOpcodes() {
    let i = 0, j = 0;
    const ops = [];
    for (const [ai, bj, size] of this.getMatchingBlocks()) {
      let tag = '';
      if (i < ai && j < bj) tag = 'replace'; else if (i < ai) tag = 'delete'; else if (j < bj) tag = 'insert';
      if (tag) ops.push([tag, i, ai, j, bj]);
      i = ai + size; j = bj + size;
      if (size) ops.push(['equal', ai, i, bj, j]);
    }
    return ops;
  }
  ratio() {
    const m = this.getMatchingBlocks().reduce((s, b) => s + b[2], 0);
    const t = this.a.length + this.b.length;
    return t ? 2 * m / t : 1;
  }
}
const chars = (s) => Array.from(s);

export const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const splitWs = (s) => s.split(/\s+/).filter(Boolean);

// ── search ──────────────────────────────────────────────────────────────────
export function search(ed, query) {
  const q = (query || '').trim().toLowerCase();
  if (q.length < 2) return [];
  const words = splitWs(q);
  const out = [];
  for (const [cid, c] of Object.entries(ed.clauses)) {
    const hay = (c.label + '\n' + c.text).toLowerCase();
    let score;
    if (hay.includes(q)) score = 2;
    else if (words.every(w => hay.includes(w))) score = 1;
    else continue;
    if (c.num.toLowerCase() === q || c.num.toLowerCase().startsWith(q)) score += 3;
    if (c.label.toLowerCase().includes(q)) score += 2;
    const i = hay.indexOf(words[0]);
    const text = c.label + '\n' + c.text;
    const a = Math.max(0, i - 50);
    out.push({ cid, score, snip: text.slice(a, i + 90).replace(/\n/g, ' '), len: c.text.length });
  }
  out.sort((x, y) => y.score - x.score || x.len - y.len);
  return out.slice(0, 80);
}

// ── Differences (word-level highlight) ─────────────────────────────────────
function tokens(clause) {
  const num = clause.num;
  const sec = num ? num.split('.')[0] : '';
  const toks = [];
  for (const line of clause.text.split('\n')) {
    for (const w of splitWs(line)) {
      let key = w.toLowerCase();
      if (sec) key = key.replace(new RegExp('^(\\W*)' + reEscape(sec) + '\\.(\\d)'), '$1#.$2');
      key = key.replace(/bal\W{0,2}(low|12\.5|19|29|40|fz)/g, 'bal-#');
      key = key.replace(/^level\W*$/, 'level');
      toks.push([w, key]);
    }
    toks.push(['\n', '\n']);
  }
  return toks;
}
function render(toks, flags, cls) {
  const parts = []; let para = [];
  toks.forEach(([w], i) => {
    if (w === '\n') { if (para.length) parts.push('<p>' + para.join(' ') + '</p>'); para = []; return; }
    const e = escapeHtml(w);
    para.push(flags[i] ? `<mark class="${cls}">${e}</mark>` : e);
  });
  if (para.length) parts.push('<p>' + para.join(' ') + '</p>');
  return parts.join('').split(`</mark> <mark class="${cls}">`).join(' ');
}
export function diff(a, b) {
  const ta = tokens(a), tb = tokens(b);
  const sm = new SequenceMatcher(ta.map(t => t[1]), tb.map(t => t[1]));
  const fa = ta.map(() => false), fb = tb.map(() => false);
  for (const [tag, i1, i2, j1, j2] of sm.getOpcodes()) {
    if (tag === 'equal') continue;
    for (let i = i1; i < i2; i++) fa[i] = ta[i][0] !== '\n';
    for (let j = j1; j < j2; j++) fb[j] = tb[j][0] !== '\n';
  }
  return { a: render(ta, fa, 'del'), b: render(tb, fb, 'ins'), same: !fa.some(Boolean) && !fb.some(Boolean),
           ratio: Math.round(sm.ratio() * 1000) / 1000 };
}

// ── Summary (item by item) ─────────────────────────────────────────────────
const ITEM = /^\(([a-z]{1,2}|[ivx]{1,5}|[A-Z])\)\s*/;
const ROMAN = /^[ivx]{1,5}$/;
function key(text, sec) {
  let k = text.toLowerCase().replace(/—/g, '-').replace(/–/g, '-');
  if (sec) k = k.replace(new RegExp('(?<![\\d.])' + reEscape(sec) + '\\.(\\d)', 'g'), '#.$1');
  k = k.replace(/bal\W{0,2}(low|12\.5|19|29|40|fz)/g, 'bal-#').replace(/\blevel [123]\b/g, 'level #');
  return splitWs(k).join(' ');
}
function units(clause) {
  const num = clause.num;
  const sec = num && num.includes('.') ? num.split('.')[0] : '';
  let lines = clause.text.split('\n').map(l => l.trim());
  if (lines.length && num && lines[0].startsWith(num)) lines = lines.slice(1);
  const path = ['', '', ''];
  const out = []; let prevEnd = '';
  for (const line of lines) {
    if (!line || /^BAL\W{0,2}(LOW|12\.5|19|29|40|FZ)$/i.test(line)) continue;
    if (['or', 'and', 'or:', 'and:'].includes(line.toLowerCase()) && out.length) { out[out.length - 1].text += ' ' + line; continue; }
    const m = ITEM.exec(line);
    let kind = 'text';
    const dashEnd = ['-', ':', '—'].includes(prevEnd);
    if (m) {
      const t = m[1];
      if (t === t.toUpperCase() && t !== t.toLowerCase()) path[2] = t;
      else if (ROMAN.test(t) && (path[1] || dashEnd) && !(t === 'i' && path[0] === 'h' && !path[1] && !dashEnd)) { path[1] = t; path[2] = ''; }
      else { path[0] = t; path[1] = ''; path[2] = ''; }
    } else if (/^C\d+(\.\d+)*\b/.test(line)) kind = 'commentary';
    else if (/^NOTES?\b/.test(line)) kind = 'note';
    let label = path.filter(Boolean).map(p => '(' + p + ')').join('') || 'Opening words';
    if (kind === 'commentary') label = 'Commentary'; else if (kind === 'note') label += ' note';
    out.push({ label, text: line, key: key(line, sec) });
    prevEnd = line.slice(-1);
  }
  return { units: out, sec };
}
function markWords(a, b, sa, sb) {
  const wa = splitWs(a), wb = splitWs(b);
  const sm = new SequenceMatcher(wa.map(w => key(w, sa)), wb.map(w => key(w, sb)));
  const oa = [], ob = [], phrases = [];
  for (const [tag, i1, i2, j1, j2] of sm.getOpcodes()) {
    const x = wa.slice(i1, i2).join(' '), y = wb.slice(j1, j2).join(' ');
    if (tag === 'equal') { oa.push(escapeHtml(x)); ob.push(escapeHtml(y)); continue; }
    if (x) oa.push('<mark class="del">' + escapeHtml(x) + '</mark>');
    if (y) ob.push('<mark class="ins">' + escapeHtml(y) + '</mark>');
    phrases.push([x, y]);
  }
  return [oa.filter(Boolean).join(' '), ob.filter(Boolean).join(' '), phrases];
}
export function summarise(ca, cb) {
  const { units: ua, sec: sa } = units(ca), { units: ub, sec: sb } = units(cb);
  const match = new Map(), used = new Set();
  ua.forEach((u, i) => {
    const js = ub.map((v, j) => j).filter(j => !used.has(j) && ub[j].key === u.key);
    if (js.length) {
      const j = js.reduce((best, j2) => {
        const kb = [ub[best].label !== u.label ? 1 : 0, Math.abs(best - i)], kj = [ub[j2].label !== u.label ? 1 : 0, Math.abs(j2 - i)];
        return (kj[0] < kb[0] || (kj[0] === kb[0] && kj[1] < kb[1])) ? j2 : best;
      });
      match.set(i, j); used.add(j);
    }
  });
  const same = match.size;
  const cand = [];
  ua.forEach((u, i) => {
    if (match.has(i)) return;
    ub.forEach((v, j) => {
      if (used.has(j)) return;
      let r = new SequenceMatcher(chars(u.key), chars(v.key)).ratio();
      r += u.label === v.label ? 0.15 : 0;
      if (r >= 0.5) cand.push([r, i, j]);
    });
  });
  cand.sort((x, y) => y[0] - x[0] || y[1] - x[1] || y[2] - x[2]);
  const changed = new Map();
  for (const [, i, j] of cand) if (!match.has(i) && !used.has(j)) { match.set(i, j); changed.set(i, j); used.add(j); }
  const rows = [];
  ua.forEach((u, i) => {
    if (changed.has(i)) {
      const j = changed.get(i);
      const [ha, hb, ph] = markWords(u.text, ub[j].text, sa, sb);
      rows.push([i, 0, { kind: 'changed', la: u.label, lb: ub[j].label, a: ha, b: hb, phrases: ph }]);
    } else if (!match.has(i)) rows.push([i, 0, { kind: 'a', la: u.label, a: escapeHtml(u.text) }]);
  });
  const back = new Map([...match].map(([i, j]) => [j, i]));
  let last = -0.5;
  ub.forEach((v, j) => {
    if (back.has(j)) { last = back.get(j); return; }
    rows.push([last + 0.5, j, { kind: 'b', lb: v.label, b: escapeHtml(v.text) }]);
  });
  rows.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return { rows: rows.map(r => r[2]), same, total_a: ua.length, total_b: ub.length,
           title_same: key(ca.name || '', '') === key(cb.name || '', '') };
}
