// BAL Check & Compare clause engine — JavaScript port of build_index.py
// (C:\Projects\AS3959-Viewer). Same rules, same output shape, so the original
// index is the answer sheet: tools/compare.mjs checks this against it.
// Input comes from pdfsource.js (PDF.js), so no PyMuPDF (AGPL) is involved.
import { clean } from './pdfsource.js?v=bcc-web-0.1.10';

export const EDITIONS = [
  { id: '1999', label: '1999', cite: 'AS 3959-1999', mode: 'levels' },
  { id: '2009', label: '2009', cite: 'AS 3959-2009', mode: 'bal' },
  { id: '2018', label: '2018', cite: 'AS 3959:2018', mode: 'bal' },
  { id: '2025', label: '2025 draft', cite: 'DR AS 3959:2025', mode: 'bal' },
];

const BAL_ORDER = ['LOW', '12.5', '19', '29', '40', 'FZ'];
const BAL_RE = /BAL\W{0,3}(LOW|12\.5|19|29|40|FZ)/i;
const NUM_RE = /^([A-Z]?\d+(?:\.\d+[A-Z]?)*)\s+(.*)$/;
const OBJ_ID = String.raw`[A-Z]?\.?\d+(?:\.\d+)*(?:\s?\([A-Za-z]\))?`;
const CAP_RE = new RegExp(String.raw`^(FIGURE|TABLE|Figure|Table)\s+(` + OBJ_ID + String.raw`)(?![\w.])\s*(.*)$`);
const MARGIN_TAG = /^A[0-9]$/;
const MARK_RE = /^A(\d)(?:,\s*A(\d))*,?$/;

const r1 = (x) => Math.round(x * 10) / 10;
export const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const isUpper = (s) => s === s.toUpperCase() && s !== s.toLowerCase();
const capitalize = (s) => s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s;
const cmpTuple = (a, b) => { for (let i = 0; i < a.length; i++) { if (a[i] < b[i]) return -1; if (a[i] > b[i]) return 1; } return 0; };

function isCaption(m) {
  const kw = m[1], rest = m[3].trim();
  if (kw === kw.toUpperCase()) {
    if (!rest || rest.toLowerCase().startsWith('(continued')) return true;
    return rest === rest.toUpperCase() && (/[A-Za-z]/.test(rest[0]) || "'\u2018(".includes(rest[0]));
  }
  return rest.startsWith('-');
}
export function objKey(num) {
  return num.replace(/\s+/g, '').toUpperCase().replace(/^([A-Z])\./, '$1');
}
function captionTitle(t) {
  t = clean(t).replace(/^-\s*/, '');
  if (t && t === t.toUpperCase()) {
    t = capitalize(t).replace(/\bbal\b/gi, 'BAL').replace(/\(continued\)/gi, '(continued)').replace(/\bfdi\b/gi, 'FDI');
  }
  return t;
}
export function pretty(name) {
  const n2 = name.replace(/BALs/g, 'BALS');
  if (n2.toUpperCase() !== n2) return name;
  let s = capitalize(name);
  s = s.replace(/ - ([a-z])/g, (_, c) => ' - ' + c.toUpperCase());
  s = s.replace(/\bbal\b/gi, 'BAL');
  s = s.replace(/BAL-(low|fz)/gi, (_, x) => 'BAL-' + x.toUpperCase());
  s = s.replace(/\((bals?)\)/gi, (_, x) => '(' + x.toUpperCase().replace('BALS', 'BALs') + ')');
  s = s.replace(/^(Appendix|Section) ([a-z])\b/, (_, a, b) => a + ' ' + b.toUpperCase());
  s = s.replace(/\bfdi\b/gi, 'FDI');
  return s;
}

// ── one PDF ────────────────────────────────────────────────────────────────
export class Source {
  constructor(spec, data) {
    this.spec = spec; this.id = spec.id; this.data = data;
    this.pages = data.pages;
    this.lines = data.pages.map(p => p.lines);
    this.gfx = data.pages.map(p => p.gfx);
    this.findFurniture(); this.bodyBounds(); this.xBounds();
  }
  pageCount() { return this.pages.length; }
  fkey(y0, t) { return Math.round(y0 / 4) + '|' + t.replace(/\d+/g, '#').slice(0, 50); }
  findFurniture() {
    const seen = new Map();
    for (const lines of this.lines) {
      const keys = new Set(lines.map(l => this.fkey(l[0], l[3])));
      for (const k of keys) seen.set(k, (seen.get(k) || 0) + 1);
    }
    const limit = Math.max(4, this.pages.length * 0.25);
    this.furniture = new Set([...seen].filter(([, c]) => c >= limit).map(([k]) => k));
  }
  isFurniture(h, y0, y1, txt) {
    if (this.furniture.has(this.fkey(y0, txt))) return true;
    if ((y1 < 62 || y0 > h - 62) && txt.length < 12) return true;
    return false;
  }
  bodyBounds() {
    this.body = this.lines.map((lines, i) => {
      const h = this.pages[i].h;
      const ys = lines.filter(l => !this.isFurniture(h, l[0], l[1], l[3])).map(l => [l[0], l[1]])
        .concat(this.gfx[i].map(g => [g[0], g[1]]));
      if (!ys.length) return [40, h - 40];
      return [Math.max(0, Math.min(...ys.map(v => v[0])) - 8), Math.min(h, Math.max(...ys.map(v => v[1])) + 8)];
    });
  }
  xBounds() {
    const acc = new Map();
    this.lines.forEach((lines, i) => {
      const { w, h } = this.pages[i];
      const key = Math.round(w);
      for (const [y0, y1, x0, t, x1] of lines) {
        if (this.isFurniture(h, y0, y1, t)) continue;
        const a = acc.get(key) || [w, 0]; a[0] = Math.min(a[0], x0); a[1] = Math.max(a[1], x1); acc.set(key, a);
      }
      for (const g of this.gfx[i]) {
        if (g[3] - g[2] > w * 0.85 || g[2] < 40 || g[3] > w - 40) continue;
        const a = acc.get(key) || [w, 0]; a[0] = Math.min(a[0], Math.max(0, g[2])); a[1] = Math.max(a[1], Math.min(w, g[3])); acc.set(key, a);
      }
    });
    this.xb = new Map([...acc].map(([w, [lo, hi]]) => [w, [Math.max(0, lo - 12), Math.min(w, hi + 12)]]));
  }
  xbFor(p) { const w = this.pages[p].w; return this.xb.get(Math.round(w)) || [0, w]; }

  findHeading(pno, num, title, afterY, hintY) {
    const lines = this.lines[pno], h = this.pages[pno].h;
    const tkey = squash(title).slice(0, 12);
    const cands = [];
    for (const [y0, y1, , txt] of lines) {
      if (y0 < afterY - 1) continue;
      if (this.isFurniture(h, y0, y1, txt)) continue;
      if (num) {
        if (!txt.startsWith(num)) {
          if (tkey && squash(txt).startsWith(squash(num) + tkey.slice(0, 6))) cands.push([y0, 2]);
          continue;
        }
        const rest = txt.slice(num.length);
        if (rest && (/\d/.test(rest[0]) || rest[0] === '.' || /[A-Za-z]/.test(rest[0]))) continue;
        let score = (tkey && squash(rest).startsWith(tkey.slice(0, 8))) ? 2 : 1;
        if (!rest.trim()) score = 1.5;
        cands.push([y0, score]);
      } else if (tkey && squash(txt).startsWith(tkey)) cands.push([y0, 2]);
    }
    if (!cands.length) return null;
    const best = Math.max(...cands.map(c => c[1]));
    const top = cands.filter(c => c[1] === best).map(c => c[0]);
    if (hintY != null) return top.reduce((a, b) => Math.abs(b - hintY) < Math.abs(a - hintY) ? b : a);
    return top[0];
  }

  bookmarks() {
    const out = [];
    let last = [0, 0.0];
    const n = this.pages.length;
    for (const bm of this.data.outline) {
      const title = clean(bm.title);
      let pno = Math.max(0, Math.min(n - 1, bm.page));
      const h = this.pages[pno].h;
      let hint = bm.y;
      if (hint != null && !(hint >= 0 && hint <= h)) hint = null;
      const m = NUM_RE.exec(title);
      let num = m ? m[1] : '', name = m ? m[2] : title;
      const sm = /^(SECTION|APPENDIX)\s+([A-Z0-9]+)\W*(.*)$/i.exec(title);
      if (sm) { num = ''; name = title; }
      const after = pno === last[0] ? last[1] : 0;
      const search = sm ? title : name;
      let y = this.findHeading(pno, sm ? '' : num, search, after, hint);
      if (y == null && sm) y = this.findHeading(pno, '', sm[1] + sm[2], after, hint);
      if (y == null && pno + 1 < n && !sm) {
        const y2 = this.findHeading(pno + 1, num, name, 0, null);
        if (y2 != null && num) { pno = pno + 1; y = y2; }
      }
      const located = y != null;
      if (y == null) y = hint != null ? hint : this.body[pno][0];
      if (cmpTuple([pno, y], last) < 0) { pno = last[0]; y = last[1]; }
      last = [pno, y];
      out.push({ lvl: bm.lvl, title, num, name, page: pno, y, located, isSec: !!sm });
    }
    return out;
  }

  segments(start, end) {
    const [p0, y0] = start, [p1, y1] = end;
    const segs = [];
    for (let p = p0; p <= p1; p++) {
      const [top, bot] = this.body[p];
      const a = p === p0 ? Math.max(top, y0 - 5) : top;
      const b = p === p1 ? Math.min(bot, y1 - 3) : bot;
      if (b - a < 6) continue;
      const h = this.pages[p].h;
      let hasText = this.lines[p].some(([ly0, ly1, , t]) => a - 1 <= ly0 && ly1 <= b + 4 && !this.isFurniture(h, ly0, ly1, t));
      hasText = hasText || this.gfx[p].some(g => g[1] > a + 2 && g[0] < b - 2);
      if (!hasText && p !== p0) continue;
      const [xa, xz] = this.xbFor(p);
      segs.push([p, r1(a), r1(b), r1(xa), r1(xz)]);
    }
    return segs;
  }

  captions() {
    const found = [];
    this.lines.forEach((lines, p) => {
      const h = this.pages[p].h;
      const body = lines.filter(l => !this.isFurniture(h, l[0], l[1], l[3]));
      const caps = [];
      body.forEach(([y0, y1, x0, t, x1], i) => {
        const m = CAP_RE.exec(t);
        if (!m || !isCaption(m)) return;
        let bot = y1, title = m[3];
        for (const [y0b, y1b, x0b, tb, x1b] of body.slice(i + 1)) {
          if (y0b - bot > 9 || Math.abs((x0b + x1b) - (x0 + x1)) > 60) break;
          if (m[1] === m[1].toUpperCase() && tb !== tb.toUpperCase()) break;
          bot = y1b; title = title + ' ' + tb;
        }
        caps.push({ kind: capitalize(m[1]), num: m[2], title, top: y0, bot });
      });
      caps.forEach((c, j) => {
        const prevBot = j ? caps[j - 1].bot : null;
        const nextTop = j + 1 < caps.length ? caps[j + 1].top : null;
        const [a, b] = c.kind === 'Figure' ? this.figureSpan(p, c, prevBot) : this.tableSpan(p, c, nextTop, body);
        const [xa, xz] = this.xbFor(p);
        found.push({ kind: c.kind, key: objKey(c.num), num: c.num.replace(/\s+/g, ''),
                     title: captionTitle(c.title), page: p + 1, seg: [p, r1(a), r1(b), r1(xa), r1(xz)] });
      });
    });
    return found;
  }
  figureSpan(p, c, prevBot) {
    let topLim = this.body[p][0];
    if (prevBot != null) topLim = Math.max(topLim, prevBot + 2);
    let top = c.top;
    const gs = this.gfx[p].filter(g => g[1] <= c.top + 2 && g[0] >= topLim - 2);
    let changed = true;
    while (changed) { changed = false; for (const g of gs) if (g[0] < top && g[1] >= top - 45) { top = g[0]; changed = true; } }
    if (top >= c.top - 1) top = topLim;
    const w = this.pages[p].w;
    changed = true;
    while (changed) {
      changed = false;
      for (const [y0, y1, x0, , x1] of this.lines[p])
        if (y0 < top && y1 >= top - 14 && y0 >= topLim && (x1 - x0) < w * 0.55) { top = y0; changed = true; }
    }
    return [Math.max(topLim, top - 4), c.bot + 4];
  }
  tableSpan(p, c, nextTop, body) {
    let botLim = this.body[p][1];
    if (nextTop != null) botLim = Math.min(botLim, nextTop - 2);
    let bot = c.bot;
    const gs = this.gfx[p].filter(g => g[0] >= c.bot - 2 && g[1] <= botLim + 2);
    let changed = true;
    while (changed) { changed = false; for (const g of gs) if (g[1] > bot && g[0] <= bot + 30) { bot = g[1]; changed = true; } }
    if (bot <= c.bot + 1) {
      for (const [y0, y1] of body) {
        if (y0 <= c.bot || y0 > botLim) continue;
        if (y0 - bot > 20) break;
        bot = Math.max(bot, y1);
      }
    }
    let inNote = false;
    for (const [y0, y1, , t] of body) {
      if (y0 <= bot || y0 > botLim) continue;
      const gap = y0 - bot;
      if ((gap < 14 && /^NOTES?\b/.test(t)) || (inNote && gap < 5)) { bot = y1; inNote = true; }
      else if (gap >= 0) break;
    }
    return [c.top - 4, Math.min(botLim, bot + 4)];
  }

  // Plain text of a clause: one paragraph per printed block (list items,
  // notes and paragraphs on their own lines), as the Summary relies on.
  text(segs) {
    const paras = [];
    for (const [p, a, b] of segs) {
      const h = this.pages[p].h;
      const rows = [];
      for (const ln of this.lines[p]) {
        const [y0, y1, x0, t] = ln;
        const mid = (y0 + y1) / 2;
        if (mid < a || mid > b) continue;
        if (!t || MARGIN_TAG.test(t) || this.isFurniture(h, y0, y1, t)) continue;
        const row = rows.find(r => Math.abs(r.y0 - y0) < 2.5);
        if (row) { row.parts.push(ln); row.y1 = Math.max(row.y1, y1); }
        else rows.push({ y0, y1, parts: [ln] });
      }
      rows.sort((r, q) => r.y0 - q.y0);
      let cur = null, prev = null;
      for (const r of rows) {
        r.parts.sort((u, v) => u[2] - v[2]);
        const x = r.parts[0][2];
        const txt = r.parts.map(l => l[3]).join(' ');
        const gap = prev ? r.y0 - prev.y1 : 99;
        // a gap of more than ~40% of a line height starts a new paragraph
        // (fixed distances fail on copies with looser line spacing)
        const newPara = !cur || gap > Math.max(2.5, 0.4 * (prev.h || 0)) || x < prev.x - 3 || /^(\(([a-z]{1,2}|[ivx]{1,5}|[A-Z])\)|NOTES?\b|C\d+(\.\d+)*\b)/.test(txt);
        if (newPara) { cur = []; paras.push(cur); }
        cur.push(txt);
        prev = { y1: r.y1, h: r.y1 - r.y0, x: newPara ? x : prev.x };
        if (newPara) prev.x = x;
      }
    }
    return paras.map(p => clean(p.join(' '))).filter(Boolean).join('\n');
  }
}

// ── sections and clause trees ───────────────────────────────────────────────
function sectionKey(title) {
  const t = title.toUpperCase();
  let m = /^SECTION\s+(\d+)/.exec(t); if (m) return 'S' + m[1];
  m = /^APPENDIX\s+([A-Z])\b/.exec(t); if (m) return 'APP' + m[1];
  m = /^(\d+)\s+\S/.exec(t); if (m) return 'S' + m[1];
  return 'X' + squash(title).slice(0, 20);
}
const isSectionTitle = (t) => /^(SECTION\s+\d+|APPENDIX\s+[A-Z]\b|\d+\s+[A-Za-z])/i.test(t);

function buildSourceSections(src) {
  const bms = src.bookmarks();
  let secLvl = null;
  for (const b of bms) if (isSectionTitle(b.title) && !b.title.split(' ')[0].includes('.')) { secLvl = b.lvl; break; }
  if (secLvl == null) secLvl = Math.min(...bms.map(b => b.lvl)) + 1;
  const lastPage = src.pageCount() - 1;
  const docEnd = [lastPage, src.body[lastPage][1]];
  const sections = [];
  let cur = null;
  bms.forEach((b, i) => {
    if (b.lvl < secLvl) { cur = null; return; }
    let end = docEnd;
    for (const nb of bms.slice(i + 1)) if (nb.lvl <= b.lvl) { end = [nb.page, nb.y]; break; }
    const segs = src.segments([b.page, b.y], end);
    const node = { num: b.num, name: b.name, title: b.title, lvl: b.lvl, src: src.id, page: b.page + 1,
                   segs, located: b.located, children: [] };
    if (b.lvl === secLvl) {
      cur = { key: sectionKey(b.title), title: b.title, src: src.id, node, stack: [node] };
      sections.push(cur);
      return;
    }
    if (!cur) return;
    while (cur.stack.length > 1 && cur.stack[cur.stack.length - 1].lvl >= b.lvl) cur.stack.pop();
    cur.stack[cur.stack.length - 1].children.push(node);
    cur.stack.push(node);
  });
  for (const s of sections) {
    delete s.stack;
    const m = /^APP([A-Z])$/.exec(s.key);
    if (m && !s.node.children.length) s.node.children = appendixParagraphs(src, s.node, m[1]);
  }
  return sections;
}

function appendixParagraphs(src, node, letter) {
  const segs = node.segs;
  if (!segs.length) return [];
  const heads = [];
  const pat = new RegExp('^' + letter + String.raw`\.(\d+(?:\.\d+)*)\s+(.+)$`);
  for (const p of [...new Set(segs.map(s => s[0]))].sort((a, b) => a - b)) {
    const rows = new Map();
    for (const ln of src.lines[p]) {
      for (const sp of ln[5] || []) {
        const f = sp.font || '';
        if (f.includes('Bold') && !f.includes('Italic') && sp.size >= 11.5 && sp.text.trim()) {
          const y = Math.round(ln[0]);
          if (!rows.has(y)) rows.set(y, []);
          rows.get(y).push([sp.x0, sp.text.trim()]);
        }
      }
    }
    for (const y of [...rows.keys()].sort((a, b) => a - b)) {
      const t = clean(rows.get(y).sort((u, v) => u[0] - v[0]).map(v => v[1]).join(' '));
      const m = pat.exec(t);
      if (m && segs.some(s => s[0] === p && s[1] - 2 <= y && y <= s[2])) heads.push([p, y, `${letter}.${m[1]}`, m[2]]);
    }
  }
  if (!heads.length) return [];
  const last = segs[segs.length - 1];
  const docEnd = [last[0], last[2] + 3];
  const out = [], stack = [];
  heads.forEach(([p, y, num, name], i) => {
    const depth = (num.match(/\./g) || []).length;
    let end = docEnd;
    for (const [q, yq, n2] of heads.slice(i + 1)) if ((n2.match(/\./g) || []).length <= depth) { end = [q, yq]; break; }
    const nd = { num, name, title: `${num} ${name}`, lvl: node.lvl + depth, src: src.id, page: p + 1,
                 segs: src.segments([p, y], end), located: true, children: [] };
    while (stack.length && (stack[stack.length - 1].num.match(/\./g) || []).length >= depth) stack.pop();
    (stack.length ? stack[stack.length - 1].children : out).push(nd);
    stack.push(nd);
  });
  return out;
}

export function marginMarks(src, segs) {
  const found = new Set();
  for (const [p, a, b] of segs)
    for (const [y0, , x0, t] of src.lines[p])
      if (x0 < 70 && a - 2 <= y0 && y0 <= b && MARK_RE.test(t))
        for (const d of t.match(/\d/g)) found.add('A' + d);
  return [...found].sort();
}

// ── an edition ──────────────────────────────────────────────────────────────
export function buildEdition(spec, sources) {
  const clauses = {};
  let counter = 0;
  const register = (node, secKey, groupId, ckey = null, label = null) => {
    counter += 1;
    const cid = 'c' + counter;
    const src = sources[node.src];
    const num = node.num, name = pretty(node.name);
    let ref;
    if (num) ref = /^[A-Z]\.?\d/.test(num) ? `${spec.cite} Paragraph ${num}` : `${spec.cite} Clause ${num}`;
    else ref = `${spec.cite} ${pretty(node.title)}`;
    clauses[cid] = {
      num, name, label: label || `${num} ${name}`.trim(), src: node.src, page: node.page, segs: node.segs,
      text: src.text(node.segs), ref, group: groupId, ckey: ckey != null ? ckey : '',
      tkey: squash(name.toLowerCase().replace(/level \d construction/g, '')),
      note: src.spec.note || '',
      _marks: node.children.length ? [] : marginMarks(src, node.segs),
    };
    return cid;
  };

  const chosen = {}, order = [];
  for (const sspec of spec.sources) {
    const s = sources[sspec.id];
    if (!s) continue;
    for (const sec of buildSourceSections(s)) if (!(sec.key in chosen)) { chosen[sec.key] = sec; order.push(sec.key); }
  }
  const pos = Object.fromEntries(order.map((k, i) => [k, i]));
  const sortKey = (k) => {
    if (k.startsWith('S') && /^\d+$/.test(k.slice(1))) return [1, +k.slice(1), ''];
    if (k.startsWith('APP')) return [2, 0, k];
    return [0, pos[k], ''];
  };
  order.sort((a, b) => cmpTuple(sortKey(a), sortKey(b)));

  const tree = (node, secKey, groupId, stripPrefix) => {
    const num = node.num;
    let ckey = '';
    if (num && stripPrefix && num.startsWith(stripPrefix + '.')) ckey = num.slice(stripPrefix.length);
    const cid = register(node, secKey, groupId, ckey);
    return { cid, children: node.children.map(ch => tree(ch, secKey, groupId, stripPrefix)) };
  };

  const groups = [];
  const other = { id: 'other', label: 'Rest of standard', kind: 'other', items: [] };
  const appx = { id: 'appendix', label: 'Appendices', kind: 'appendix', items: [] };
  for (const key of order) {
    const sec = chosen[key];
    const m = BAL_RE.exec(sec.title);
    const secnum = key.startsWith('S') && /^\d+$/.test(key.slice(1)) ? key.slice(1) : '';
    if (spec.mode === 'levels' && sec.node.children.some(ch => ch.children.some(c2 => /^Level \d construction/i.test(c2.name)))) {
      const general = { id: 'general', label: 'General', kind: 'general', items: [] };
      const levels = {};
      for (const ch of sec.node.children) {
        const lv = ch.children.filter(c => /^Level (\d) construction/i.test(c.name));
        if (!lv.length) { general.items.push(tree(ch, key, 'general', '')); continue; }
        for (const c of lv) {
          const n = /^Level (\d)/i.exec(c.name)[1];
          const gid = 'L' + n;
          levels[gid] = levels[gid] || { id: gid, label: `Level ${n}`, kind: 'bal', items: [] };
          const cid = register(c, key, gid, ch.num, `${ch.num} ${pretty(ch.name)}`);
          levels[gid].items.push({ cid, children: [] });
        }
      }
      groups.push(general);
      for (const k of Object.keys(levels).sort()) groups.push(levels[k]);
      continue;
    }
    if (m && spec.mode !== 'levels') {
      const gid = 'BAL-' + m[1].toUpperCase();
      const g = { id: gid, label: gid, kind: 'bal', items: [] };
      const kids = sec.node.children;
      g.items = kids.length ? kids.map(ch => tree(ch, key, gid, secnum)) : [tree(sec.node, key, gid, secnum)];
      groups.push(g);
      continue;
    }
    if (secnum === '3' && spec.mode !== 'levels') {
      groups.push({ id: 'general', label: 'General (Section 3)', kind: 'general',
                    items: sec.node.children.map(ch => tree(ch, key, 'general', '')) });
      continue;
    }
    if (key.startsWith('APP')) appx.items.push(tree(sec.node, key, 'appendix', ''));
    else other.items.push(tree(sec.node, key, 'other', ''));
  }
  const gsort = (g) => {
    if (g.kind === 'general') return [0, 0];
    if (g.kind === 'bal') {
      const lab = g.label.replace('BAL-', '');
      return BAL_ORDER.includes(lab) ? [1, BAL_ORDER.indexOf(lab)] : [1, +(lab.replace(/\D/g, '') || 0)];
    }
    return [2, 0];
  };
  groups.sort((a, b) => cmpTuple(gsort(a), gsort(b)));
  if (other.items.length) groups.push(other);
  if (appx.items.length) {
    appx.items.sort((a, b) => { const x = clauses[a.cid].label.toLowerCase(), y = clauses[b.cid].label.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
    groups.push(appx);
  }
  attachRefs(spec, sources, clauses);
  return { id: spec.id, label: spec.label, cite: spec.cite, mode: spec.mode, available: true, groups, clauses,
           sources: spec.sources.filter(s => sources[s.id]).map(s => ({ id: s.id, file: s.file, note: s.note || '' })) };
}

// ── figures, tables and appendices a clause mentions ─────────────────────────
const MENTION_ID = String.raw`(?:` + OBJ_ID + String.raw`|[A-Z]\b)`;
const MENTION_RE = new RegExp(String.raw`\b(Figures?|Tables?|Appendix|Appendices|Paragraphs?|Clauses?)\s+(` + MENTION_ID +
  String.raw`(?:\s*(?:,|and|or|to)\s*` + MENTION_ID + String.raw`)*)`, 'g');
const NO_REFS = /^(contents|preface|foreword|bibliography|introduction|sa - cover)/i;

function expandRange(a, b) {
  let ma = /^(.*)\(([A-Z])\)$/.exec(a), mb = /^(.*)\(([A-Z])\)$/.exec(b);
  if (ma && mb && ma[1] === mb[1]) { const o = []; for (let c = ma[2].charCodeAt(0); c <= mb[2].charCodeAt(0); c++) o.push(`${ma[1]}(${String.fromCharCode(c)})`); return o; }
  if (/^[A-Z]$/.test(a) && /^[A-Z]$/.test(b)) { const o = []; for (let c = a.charCodeAt(0); c <= b.charCodeAt(0); c++) o.push(String.fromCharCode(c)); return o; }
  ma = /^(.*?)(\d+)$/.exec(a); mb = /^(.*?)(\d+)$/.exec(b);
  if (ma && mb && ma[1] === mb[1] && +mb[2] - +ma[2] < 15) { const o = []; for (let n = +ma[2]; n <= +mb[2]; n++) o.push(ma[1] + n); return o; }
  return [a, b];
}
function mentions(text) {
  const out = [];
  for (const m of text.matchAll(MENTION_RE)) {
    const word = m[1].toLowerCase();
    const kind = word.startsWith('fig') ? 'Figure' : word.startsWith('tab') ? 'Table' : word.startsWith('par') ? 'Paragraph' : word.startsWith('cla') ? 'Clause' : 'Appendix';
    let ids = [], pendingTo = false;
    for (const tm of m[2].matchAll(new RegExp(String.raw`\bto\b|` + MENTION_ID, 'g'))) {
      const tok = tm[0];
      if (tok === 'to') { pendingTo = true; continue; }
      const k = objKey(tok);
      if (kind === 'Appendix' && !/^[A-Z]$/.test(k)) continue;
      if (kind === 'Clause' && !/^\d+(\.\d+)+/.test(k)) continue;   // 'Clause 6' is a whole section: too big to show
      if (kind !== 'Appendix' && !/\d/.test(k)) continue;
      if (pendingTo && ids.length) ids = ids.slice(0, -1).concat(expandRange(ids[ids.length - 1], k));
      else ids.push(k);
      pendingTo = false;
    }
    for (const k of ids) if (!out.some(([kd, kk]) => kd === kind && kk === k)) out.push([kind, k]);
  }
  return out;
}

function attachRefs(spec, sources, clauses) {
  const order = spec.sources.map(s => s.id).filter(id => sources[id]);
  const objs = new Map();   // kind|key -> {src: [caps]}
  for (const sid of order) for (const cap of sources[sid].captions()) {
    const k = cap.kind + '|' + cap.key;
    if (!objs.has(k)) objs.set(k, {});
    (objs.get(k)[sid] = objs.get(k)[sid] || []).push(cap);
  }
  const appendix = {}, para = {}, body = {};
  for (const [cid, c] of Object.entries(clauses)) {
    if (/^\d+(\.\d+)+$/.test(c.num || '') && !(c.num in body)) body[c.num] = cid;
    const m = /^appendix\s+([A-Z])\b/i.exec(c.label);
    if (m && !c.num) { const L = m[1].toUpperCase(); if (!(L in appendix)) appendix[L] = cid; }
    else if (/^[A-Z]\.?\d/.test(c.num)) { const k = objKey(c.num); if (!(k in para)) para[k] = cid; }
  }
  const pick = (bySrc, want) => (want in bySrc) ? want : order.find(s => s in bySrc);
  const figure = (kind, key, want) => {
    let keys = [...objs.keys()].filter(k => { const [kd, kk] = k.split('|'); return kd === kind && (kk === key || kk.startsWith(key + '(')); });
    if (!keys.length && key.includes('(')) {
      key = key.split('(')[0];
      keys = [...objs.keys()].filter(k => k === kind + '|' + key);
    }
    if (!keys.length) return null;
    let caps = [];
    for (const k of keys) { const bySrc = objs.get(k); caps = caps.concat(bySrc[pick(bySrc, want)]); }
    caps.sort((a, b) => a.page - b.page || a.seg[1] - b.seg[1]);
    const main = caps.find(c => c.key === key) || caps[0];
    const src = pick(objs.get(kind + '|' + main.key), want);
    const num = main.key === key ? main.num : key;
    const title = main.title.replace(/\s*\(continued\)$/i, '');
    const segs = [], seen = new Set();
    for (const c of caps) {
      const sId = pick(objs.get(kind + '|' + c.key), want);
      const t = `${sId}|${c.seg[0]}|${c.seg[1]}`;
      if (c.seg[2] - c.seg[1] < 12) continue;
      if (!seen.has(t)) { seen.add(t); segs.push([sId, ...c.seg]); }
    }
    return { kind: kind.toLowerCase(), label: `${kind} ${num}` + (title ? ` \u2013 ${title}` : ''), page: main.page, segs, src };
  };
  const clauseRef = (kind, cid) => { const t = clauses[cid]; return { kind, label: t.label, page: t.page, cid, segs: t.segs.map(s => [t.src, ...s]) }; };
  const contained = (ref, c) => ref.segs.every(s => c.segs.some(cs => s[0] === c.src && s[1] === cs[0] && s[2] >= cs[1] - 6 && s[3] <= cs[2] + 6));
  for (const [cid, c] of Object.entries(clauses)) {
    if (NO_REFS.test(c.name || c.label)) continue;
    let refs = [];
    const specific = new Set();
    for (const [kind, key] of mentions(c.text)) {
      let r = null;
      if (kind === 'Figure' || kind === 'Table') r = figure(kind, key, c.src);
      else if (kind === 'Paragraph') {
        let k = key.replace(/\(.*$/, '');
        while (k && !(k in para)) k = k.includes('.') ? k.slice(0, k.lastIndexOf('.')) : '';
        if (k) r = clauseRef('appendix', para[k]);
        else if (key[0] in appendix) r = clauseRef('appendix', appendix[key[0]]);
      } else if (kind === 'Clause') {
        // another section's clause, e.g. 'bushfire shutters ... conform with
        // Clause 3.7' in BAL-19; clauses of the same section are already listed
        let k = key.replace(/\(.*$/, '').trim();
        while (k && !(k in body)) k = k.includes('.') ? k.slice(0, k.lastIndexOf('.')) : '';
        // (1999 keeps every level in Section 3, so there only skip the clause's own parent and sub-clauses)
        const own = c.num || '';
        const same = spec.mode === 'levels' ? (k === own || own.startsWith(k + '.') || k.startsWith(own + '.'))
                                            : k.split('.')[0] === own.split('.')[0];
        if (k && k.includes('.') && !same) r = clauseRef('clause', body[k]);
      } else if (key in appendix) { r = clauseRef('appendix', appendix[key]); r.letter = key; }
      if (!r || contained(r, c) || r.cid === cid) continue;
      if (refs.some(x => x.label === r.label || JSON.stringify(x.segs) === JSON.stringify(r.segs))) continue;
      if (kind !== 'Appendix' && /^[A-Z]/.test(key)) specific.add(key[0]);
      refs.push(r);
    }
    refs = refs.filter(r => !specific.has(r.letter));
    for (const r of refs) { delete r.letter; delete r.src; }
    if (refs.length) c.refs = refs;
  }
}
