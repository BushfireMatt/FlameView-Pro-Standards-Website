// Edition recognition, amendment and NSW notes, missing-amendment warning —
// ports of build_index.py (AS3959-Viewer). The note wording comes from the same
// amendment_notes.json and nsw_variations.json files as the Windows version.

const MARK_ANY = /^A(\d)(?:,\s*A(\d))*,?$/;

export const AMD_NOTE = {
  '1999': { 2: 'Incorporating Amendments 1 and 2', 1: 'Incorporating Amendment 1' },
  '2009': { 3: 'Incorporating Amendments 1, 2 and 3', 2: 'Incorporating Amendments 1 and 2', 1: 'Incorporating Amendment 1' },
  '2018': { 2: 'Incorporating Amendments 1 and 2', 1: 'Incorporating Amendment 1' },
};
export const KNOWN_AMENDMENTS = {
  '1999': [[1, 'December 2000'], [2, 'June 2001']],
  '2009': [[1, 'November 2009'], [2, 'February 2011'], [3, 'November 2011']],
  '2018': [[1, 'June 2019'], [2, 'December 2020']],
};
const NOTED_AMENDMENT = { '2009': 3, '2018': 2 };

export function editionNote(edId, amendment) {
  if (edId === '2025') return 'Public comment draft, not in force';
  return (AMD_NOTE[edId] || {})[amendment] || '';
}

export function missingAmendments(edId, amendment) {
  const miss = (KNOWN_AMENDMENTS[edId] || []).filter(([n]) => n > (amendment || 0));
  if (!miss.length) return '';
  const names = miss.map(([n, d]) => `Amendment ${n} (${d})`);
  const joined = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  const one = miss.length === 1;
  let s = `Your copy is missing ${joined}. ${one ? 'It was' : 'They were'} issued after your copy was printed, ` +
          `so some clauses may be out of date. A copy that includes ${one ? 'it' : 'them'} is available from Standards Australia.`;
  const noted = NOTED_AMENDMENT[edId];
  if (noted && miss.some(([n]) => n === noted)) s += ` Meanwhile, the purple A${noted} tags show which clauses Amendment ${noted} changed and how.`;
  return s;
}

// Which AS 3959 edition (and amendment level) a loaded PDF is.
// `data` is what pdfsource.loadSource returned.
export function detect(data) {
  const pages = data.pages;
  if (pages.length < 10) return { error: `This doesn't look like a full copy of AS 3959 (it has only ${pages.length} pages).` };
  const title = data.title || '';
  const front = pages.slice(0, 6).flatMap(p => p.lines.map(l => l[3])).join(' ').replace(/\s+/g, ' ');
  let ed = null;
  const tm = /3959\s*[-‐-—:�]?\s*(1991|1999|2009|2018|202X|2025)/i.exec(title);
  if (tm) ed = /202x/i.test(tm[1]) ? '2025' : tm[1];
  else if (/DR\s*AS\s*3959\s*:?\s*2025/.test(front)) ed = '2025';
  else {
    const years = [...front.matchAll(/AS\s*3959\s*[-‐-—:�]?\s*(1991|1999|2009|2018)/g)].map(m => m[1]);
    if (years.length) {
      const count = {}; for (const y of years) count[y] = (count[y] || 0) + 1;
      ed = Object.keys(count).sort((a, b) => count[b] - count[a] || years.indexOf(a) - years.indexOf(b))[0];
    }
  }
  if (ed === '1991') return { error: 'This is AS 3959-1991, which this program doesn\'t cover.' };
  if (!['1999', '2009', '2018', '2025'].includes(ed) || !(title + front).includes('3959')) return { error: "This doesn't look like a copy of AS 3959." };
  if (!data.outline.length) return { error: "This PDF has no bookmarks (table of contents), so its clauses can't be found. Please use the PDF as supplied by Standards Australia." };
  let amd = 0;
  const im = /[Ii]ncorporating Amendment (?:Nos?\.?\s*)([\d ,and]+)/.exec(front);
  if (im) amd = Math.max(0, ...(im[1].match(/\d/g) || []).map(Number));
  for (const p of pages) for (const l of p.lines) if (l[2] < 70 && MARK_ANY.test(l[3])) amd = Math.max(amd, ...l[3].match(/\d/g).map(Number));
  if (ed === '2025') amd = 0;
  return { edition: ed, amendment: amd, pages: pages.length };
}

export function applyNsw(ed, cfg) {
  const rules = ((cfg || {}).editions || {})[ed.id] || [];
  ed.nsw_groups = ((cfg || {}).group_notes || {})[ed.id] || {};
  let n = 0;
  for (const c of Object.values(ed.clauses)) {
    delete c.nsw;                 // re-applied every load, so rule edits take effect at once
    for (const r of rules) {
      let hit = false;
      if (r.clauses && c.num) hit = r.clauses.some(k => c.num === k || c.num.startsWith(k + '.'));
      else if (r.mentions) hit = (r.groups || [c.group]).includes(c.group) && c.text.toLowerCase().includes(r.mentions.toLowerCase());
      if (hit) {
        c.nsw = { kind: r.kind, text: r.text, ref: r.ref || cfg.source || '', quiet: !!r.quiet };
        if (r.deleted) c.nsw.deleted = true;
        if (r.use && r.clauses) {
          const k = r.clauses.find(k => c.num === k || c.num.startsWith(k + '.'));
          c.nsw.use = r.use + c.num.slice(k.length);
        }
        n++; break;
      }
    }
  }
  return n;
}

// `amendment` is the copy's amendment number, or (for an edition combined from two
// copies) an object: source id -> that copy's amendment number, so each clause gets
// the wording that suits the copy it was read from.
export function applyAmendmentNotes(ed, cfgAll, amendment) {
  const base = ((cfgAll || {}).editions || {})[ed.id] || {};
  const made = new Map();
  const cfgFor = (a) => {
    if (!made.has(a)) {
      let cfg = base;
      if (Object.keys(cfg).length && a != null) {
        const m = /^A(\d)$/.exec(cfg.badge || '');
        const k = m ? (a >= +m[1] ? 'if_included' : 'if_missing') : 'if_included';
        cfg = { ...cfg, ...(cfg[k] || {}) };
      }
      made.set(a, cfg);
    }
    return made.get(a);
  };
  const perSource = amendment && typeof amendment === 'object';
  let n = 0;
  for (const c of Object.values(ed.clauses)) {
    const marks = c._marks || [];
    delete c._marks;
    const cfg = cfgFor(perSource ? amendment[c.src] : amendment);
    const marksCfg = cfg.margin_marks;
    if (!Object.keys(cfg).length) continue;
    let text = (cfg.notes || {})[c.num];
    let shown = marks.filter(m => marksCfg && m in marksCfg).map(m => marksCfg[m]);
    if (!text && !shown.length) continue;
    const amd = { badge: cfg.badge || '', heading: cfg.heading || '', ref: cfg.ref || '', tail: cfg.tail || '' };
    if (text && typeof text === 'object') {
      amd.badge = text.badge || amd.badge;
      amd.heading = text.heading || (marksCfg && amd.badge in marksCfg ? 'Changed by ' + marksCfg[amd.badge] + '.' : amd.heading);
      text = text.text;
    }
    if (text) { amd.text = text; n++; }
    else if (marks.includes('A3') && marksCfg) { amd.text = 'Amendment 3 changes to this clause are wording only.'; amd.badge = ''; }
    else { amd.badge = ''; amd.heading = ''; }
    if (text) shown = marks.filter(m => marksCfg && m in marksCfg && m !== amd.badge).map(m => marksCfg[m]);
    if (shown.length) {
      amd.marks = (text ? 'The margin marks show this clause was also changed by ' : 'The margin marks show this clause was changed by ')
        + (shown.length > 1 ? shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1] : shown[0]) + '.';
    }
    c.amd = amd;
  }
  return n;
}
