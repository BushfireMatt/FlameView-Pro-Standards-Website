// The web version's "server", running on the device. The interface (index.html,
// shared with the Windows version) asks for /api/... just as it asks the built-in
// server on Windows; here those requests are answered in the browser:
// copies and indexes in IndexedDB, clauses found with PDF.js, page images drawn
// onto canvases. Nothing is uploaded anywhere; only the licence check goes online.
import * as pdfjs from './pdf.min.mjs?v=bcc-web-0.1.4';
import { loadSource } from '../engine/pdfsource.js?v=bcc-web-0.1.4';
import { Source, buildEdition, EDITIONS } from '../engine/build.js?v=bcc-web-0.1.4';
import { search, diff, summarise } from '../engine/compare.js?v=bcc-web-0.1.4';
import { detect, editionNote, missingAmendments, applyNsw, applyAmendmentNotes } from '../engine/notes.js?v=bcc-web-0.1.4';
import * as store from './store.js?v=bcc-web-0.1.4';
import * as licence from './licence.js?v=bcc-web-0.1.4';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs?v=bcc-web-0.1.4', import.meta.url).href;

const ENGINE_VERSION = 6;                 // bump to rebuild every saved index
const PRODUCT = { name: 'BAL Check & Compare', byo: true, version: '0.1 (web)' };
const HELP = {
  '2018': 'Buy the PDF from Standards Australia.',
  '2025': 'The 2025 public comment draft, if you downloaded it from Standards Australia.',
  '2009': 'Buy the PDF from Standards Australia. (Superseded edition.)',
  '1999': 'Buy the PDF from Standards Australia. (Superseded edition.)',
};
const nativeFetch = window.fetch.bind(window);
licence.useNativeFetch(nativeFetch);

let NOTES = {}, NSW = {};
const EDS = {};      // edition id -> full edition (with clause text)
const DOCS = {};     // edition id -> PDF.js document, opened when first drawn
let progress = null; // set by the interface to show "Reading page x of y"

// ── start-up: load saved indexes (or rebuild them) ───────────────────────────
const ready = (async () => {
  const j = (u) => nativeFetch(new URL(u, import.meta.url)).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  [NOTES, NSW] = await Promise.all([j('./amendment_notes.json'), j('./nsw_variations.json')]);
  store.persist();
  for (const id of await store.keys('files')) {
    const rec = await store.get('files', id);
    const saved = await store.get('indexes', id);
    if (saved && saved.v === ENGINE_VERSION && saved.added === rec.added) { EDS[id] = saved.edition; applyNsw(EDS[id], NSW); }
    else await rebuild(id, rec);
  }
})();

function bytesOf(rec) { return new Uint8Array(rec.bytes.slice(0)); }   // PDF.js takes ownership: give it a copy

async function finishEdition(id, rec, data) {
  const meta = EDITIONS.find(e => e.id === id);
  const spec = { ...meta, sources: [{ id, file: rec.name, note: editionNote(id, rec.amendment) }] };
  const ed = buildEdition(spec, { [id]: new Source(spec.sources[0], data) });
  applyNsw(ed, NSW);
  applyAmendmentNotes(ed, NOTES, rec.amendment);
  ed.missing = missingAmendments(id, rec.amendment);
  EDS[id] = ed;
  DOCS[id] = data.doc;
  await store.put('indexes', id, { v: ENGINE_VERSION, added: rec.added, edition: ed });
}
async function rebuild(id, rec) {
  const data = await loadSource(pdfjs, bytesOf(rec), { onProgress: (i, n) => progress && progress(rec.name, i, n) });
  await finishEdition(id, rec, data);
}
async function getDoc(id) {
  if (!DOCS[id]) {
    const rec = await store.get('files', id);
    DOCS[id] = await pdfjs.getDocument({ data: bytesOf(rec), isEvalSupported: false }).promise;
  }
  return DOCS[id];
}

// ── what the interface asks for ──────────────────────────────────────────────
function lightIndex() {
  return { editions: EDITIONS.map(meta => {
    const ed = EDS[meta.id];
    if (!ed) return { id: meta.id, label: meta.label, cite: meta.cite, available: false, groups: [], clauses: {}, sources: [], expects: null };
    const clauses = {};
    for (const [cid, c] of Object.entries(ed.clauses)) { const { text, ...rest } = c; clauses[cid] = rest; }
    return { ...ed, clauses };
  }) };
}
function clauseRef(ref) {
  const [edId, cid] = (ref || '').split(':');
  const c = EDS[edId] && EDS[edId].clauses[cid];
  if (!c) throw new HttpError(404, 'not found');
  return c;
}
async function libraryView() {
  const order = { '2018': 0, '2025': 1, '2009': 2, '1999': 3 };
  const out = [];
  for (const meta of [...EDITIONS].sort((a, b) => order[a.id] - order[b.id])) {
    const rec = await store.get('files', meta.id);
    out.push({ id: meta.id, cite: meta.cite, label: meta.label, loaded: !!rec,
               original: rec ? rec.name : null, note: rec ? editionNote(meta.id, rec.amendment) : '',
               added: rec ? rec.added : null, help: HELP[meta.id] || '',
               missing: rec ? missingAmendments(meta.id, rec.amendment) : '' });
  }
  return out;
}
async function addFiles(files) {
  const results = [];
  for (const f of files) {
    const name = f.name || 'file.pdf';
    let data;
    try {
      const buf = await f.arrayBuffer();
      data = await loadSource(pdfjs, new Uint8Array(buf.slice(0)), { onProgress: (i, n) => progress && progress(name, i, n) });
      const info = detect(data);
      if (info.error) { results.push({ file: name, ok: false, message: info.error }); continue; }
      const id = info.edition;
      const replaced = !!(await store.get('files', id));
      const rec = { name, bytes: buf, amendment: info.amendment, added: new Date().toISOString() };
      await store.put('files', id, rec);
      if (DOCS[id] && DOCS[id] !== data.doc) { try { DOCS[id].destroy(); } catch (e) { /* ignore */ } }
      await finishEdition(id, rec, data);
      const cite = EDITIONS.find(e => e.id === id).cite;
      const note = editionNote(id, info.amendment);
      results.push({ file: name, ok: true, edition: id,
                     message: cite + (note ? ', ' + note[0].toLowerCase() + note.slice(1) : '') + (replaced ? ' - replaces the copy you added before.' : ' - added.'),
                     warning: missingAmendments(id, info.amendment) });
    } catch (e) {
      const msg = /password/i.test(e.message || '') ? 'This PDF is password protected, so it can\'t be read.'
        : "This file couldn't be read as a PDF.";
      results.push({ file: name, ok: false, message: msg });
    }
  }
  return { results, editions: await libraryView() };
}
async function removeEdition(id) {
  await store.del('files', id); await store.del('indexes', id);
  delete EDS[id];
  if (DOCS[id]) { try { DOCS[id].destroy(); } catch (e) { /* ignore */ } delete DOCS[id]; }
  return { editions: await libraryView() };
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const FREE = new Set(['/api/product', '/api/licence']);

async function handle(u, init) {
  const p = u.pathname, q = u.searchParams;
  const method = (init && init.method || 'GET').toUpperCase();
  if (p === '/api/product') return PRODUCT;
  if (p === '/api/licence') {
    if (method === 'POST') return licence.describe(await licence.setKey(JSON.parse(init.body || '{}').key));
    return licence.describe(await licence.status(q.get('recheck') === '1'));
  }
  if (!FREE.has(p)) {
    const st = await licence.status();
    if (!st.ok) throw new HttpError(403, JSON.stringify({ licence_required: true, reason: st.reason }));
  }
  await ready;
  switch (p) {
    case '/api/index': return lightIndex();
    case '/api/search': return EDS[q.get('ed')] ? search(EDS[q.get('ed')], q.get('q')) : [];
    case '/api/diff': return diff(clauseRef(q.get('a')), clauseRef(q.get('b')));
    case '/api/summary': return summarise(clauseRef(q.get('a')), clauseRef(q.get('b')));
    case '/api/library': return { editions: await libraryView() };
    case '/api/library/add': return addFiles(init.body.getAll('files'));
    case '/api/library/remove': return removeEdition(JSON.parse(init.body || '{}').ed);
  }
  throw new HttpError(404, 'not found');
}

// /api/... requests are answered here; everything else goes to the network
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  const u = new URL(url, location.href);
  if (u.origin !== location.origin || !u.pathname.startsWith('/api/')) return nativeFetch(input, init);
  try {
    const out = await handle(u, init);
    return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    const status = e.status || 500;
    const body = e.status === 403 ? e.message : JSON.stringify({ error: e.message });
    return new Response(body, { status, headers: { 'Content-Type': 'application/json' } });
  }
};

// ── page images: a canvas per clause strip, drawn when scrolled into view ──
const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) { io.unobserve(en.target); en.target._draw(); }
}, { rootMargin: '400px' }) : null;

window.segImage = (src, seg, alt) => {
  const [p, a, b, x0, x1] = seg;
  const cv = document.createElement('canvas');
  cv.className = 'seg'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', alt || '');
  cv.style.aspectRatio = `${x1 - x0} / ${b - a}`;
  cv._draw = async () => {
    try {
      const doc = await getDoc(src);
      const page = await doc.getPage(p + 1);
      const cssW = cv.clientWidth || 800;
      const scale = (cssW / (x1 - x0)) * Math.min(window.devicePixelRatio || 1, 2.5);
      const vp = page.getViewport({ scale, offsetX: -x0 * scale, offsetY: -a * scale });
      cv.width = Math.round((x1 - x0) * scale); cv.height = Math.round((b - a) * scale);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    } catch (e) { cv.replaceWith(Object.assign(document.createElement('div'), { className: 'note', textContent: 'This page could not be drawn.' })); }
  };
  if (io) io.observe(cv); else setTimeout(cv._draw, 0);
  return cv;
};

// "open page N in the PDF": the user's own copy, opened by the device's PDF viewer
window.openPdf = async (src, page) => {
  const win = window.open('', '_blank');   // open first: Safari blocks pop-ups opened after a wait
  const rec = await store.get('files', src);
  if (!rec) { if (win) win.close(); return; }
  const url = URL.createObjectURL(new Blob([rec.bytes], { type: 'application/pdf' })) + '#page=' + page;
  if (win) win.location.href = url; else location.href = url;
};

window.BAL = { ready, setProgress: (f) => { progress = f; },
  // a clause's text (the interface's copy leaves it out); used by the sponsored strip
  clauseText: (edId, cid) => (EDS[edId] && EDS[edId].clauses[cid] && EDS[edId].clauses[cid].text) || '' };
