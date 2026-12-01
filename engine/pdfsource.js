// Reading layer: turns a PDF (via PDF.js) into what the clause engine needs,
// in the same shape PyMuPDF gave the original Python engine:
//   pages[i] = { w, h, lines: [[y0, y1, x0, text, x1, spans]], gfx: [[y0, y1, x0, x1]] }
//   spans = [{ text, font, size, x0 }]
//   outline = [{ lvl, title, page, y }]  (y from the top of the page, or null)
// Coordinates are PDF points measured from the top-left of the page, like PyMuPDF.

export function clean(s) {
  return s.replace(/ /g, ' ').replace(/�/g, '-').replace(/[—–]/g, '-')
    .replace(/\s+/g, ' ').trim();
}

const SAME_LINE = 2.0;   // baselines closer than this (pt) are one line

// Group PDF.js text items into lines the way MuPDF does: same baseline,
// left-to-right, broken where there is a wide gap (table columns).
function groupLines(items, styles, vp, fontNames) {
  const runs = [];
  for (const it of items) {
    if (!it.str) continue;
    const [a, b, c, d, e, f] = it.transform;
    if (Math.abs(b) > 0.1 * Math.abs(a) || Math.abs(c) > 0.1 * Math.abs(d) || a <= 0) continue; // rotated text
    const size = Math.hypot(a, b) || Math.abs(d);
    const st = styles[it.fontName] || { ascent: 0.9, descent: -0.2 };
    const [x0, base] = vp.convertToViewportPoint(e, f);
    const x1 = x0 + it.width;
    // MuPDF line box: baseline +- font ascent/descent
    let asc = st.ascent || 0.9, desc = st.descent || -0.2;
    // MuPDF never makes a line box shorter than the font size; fonts whose
    // ascent+descent is under 1 em are stretched to 1 em, keeping proportions
    const span = asc - desc;
    if (span > 0 && span < 1) { asc /= span; desc /= span; }
    runs.push({ text: it.str, x0, x1, base, y0: base - asc * size, y1: base - desc * size, size,
                font: fontNames[it.fontName] || it.fontName });
  }
  // keep content order, but a new line starts when the baseline moves or the
  // text jumps backwards / across a wide gap
  const lines = [];
  let cur = null;
  for (const r of runs) {
    const blankOnly = !r.text.trim();
    // same line: same baseline, or a small raised/lowered run (a superscript
    // like "(1)") sitting right after it, as MuPDF joins them
    const near = cur && (Math.abs(r.base - cur.base) <= SAME_LINE ||
      (r.size < cur.size * 0.9 && Math.abs(r.base - cur.base) <= cur.size * 0.5) ||
      (cur.size < r.size * 0.9 && Math.abs(r.base - cur.base) <= r.size * 0.5));
    if (near && r.x0 >= cur.x1 - Math.max(cur.size, r.size) * 0.5 &&
        r.x0 - cur.x1 <= Math.max(cur.size, r.size) * 1.0) {
      cur.spans.push(r);
      cur.x1 = Math.max(cur.x1, r.x1);
      if (!blankOnly) { cur.y0 = Math.min(cur.y0, r.y0); cur.y1 = Math.max(cur.y1, r.y1); }
      continue;
    }
    if (blankOnly && !cur) continue;
    if (blankOnly && cur && Math.abs(r.base - cur.base) <= SAME_LINE) continue;
    cur = { base: r.base, x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, size: r.size, spans: [r] };
    lines.push(cur);
  }
  const out = [];
  for (const ln of lines) {
    // PDF.js puts a space either side of a superscript/subscript ("kg/m 3 ,");
    // MuPDF doesn't ("kg/m3,"), so drop spaces that touch a raised run
    // (only short exponents like 2, 3 or -1: a raised "(1)" keeps its space)
    const raised = (s) => s && /^-?[0-9a-z]{1,2}$/i.test(s.text.trim()) && Math.abs(s.base - ln.base) > 1;
    const sp = ln.spans;
    const parts = sp.map((s, i) => {
      if (raised(s)) return s.text.trim();
      if (!s.text.trim()) {
        if (raised(sp[i + 1])) return '';                       // "m 3" -> "m3"
        const next = sp.slice(i + 1).find(n => n.text.trim());
        if (raised(sp[i - 1]) && next && /^[,.;:)]/.test(next.text.trim())) return '';  // "3 ," -> "3,"
      }
      return s.text;
    });
    const txt = clean(parts.join(''));
    if (!txt) continue;
    const first = ln.spans.find(s => s.text.trim()) || ln.spans[0];
    const x0 = first.x0;
    out.push([ln.y0, ln.y1, x0, txt, ln.x1,
              ln.spans.map(s => ({ text: s.text, font: s.font, size: s.size, x0: s.x0 }))]);
  }
  out.sort((p, q) => p[0] - q[0] || p[2] - q[2] || (p[3] < q[3] ? -1 : 1));
  return out;
}

// Bounding boxes of line drawings and pictures (not text), like PyMuPDF's
// get_drawings() + get_image_info().
export function graphics(opList, OPS, vp) {
  const out = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
                         m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
                         m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const box = (pts) => {
    const v = pts.map(([x, y]) => vp.convertToViewportPoint(x, y));
    const xs = v.map(p => p[0]), ys = v.map(p => p[1]);
    out.push([Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)]);
  };
  const { fnArray: fn, argsArray: args } = opList;
  for (let i = 0; i < fn.length; i++) {
    const op = fn[i], a = args[i];
    if (op === OPS.save) stack.push(ctm);
    else if (op === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (op === OPS.transform) ctm = mul(a, ctm);
    else if (op === OPS.paintFormXObjectBegin) { stack.push(ctm); if (a && a[0]) ctm = mul(a[0], ctm); }
    else if (op === OPS.paintFormXObjectEnd) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (op === OPS.constructPath) {
      // PDF.js's own min/max is missing for curves, so work it out from the points
      const [subOps, coords] = a;
      const pts = [];
      let j = 0;
      for (const so of subOps) {
        if (so === OPS.moveTo || so === OPS.lineTo) { pts.push([coords[j], coords[j + 1]]); j += 2; }
        else if (so === OPS.curveTo) { for (let q = 0; q < 6; q += 2) pts.push([coords[j + q], coords[j + q + 1]]); j += 6; }
        else if (so === OPS.curveTo2 || so === OPS.curveTo3) { pts.push([coords[j], coords[j + 1]], [coords[j + 2], coords[j + 3]]); j += 4; }
        else if (so === OPS.rectangle) {
          const [x, y, rw, rh] = coords.slice(j, j + 4);
          pts.push([x, y], [x + rw, y + rh]); j += 4;
        }
      }
      if (!pts.length) continue;
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      box([ap(ctm, x0, y0), ap(ctm, x1, y0), ap(ctm, x0, y1), ap(ctm, x1, y1)]);
    } else if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject ||
               op === OPS.paintImageMaskXObject || op === OPS.paintJpegXObject) {
      box([ap(ctm, 0, 0), ap(ctm, 1, 0), ap(ctm, 0, 1), ap(ctm, 1, 1)]);
    }
  }
  return out;
}

function pageGraphics(raw, w, h) {
  const out = [];
  for (const [y0, y1, x0, x1] of raw) {
    const gw = x1 - x0, gh = y1 - y0;
    if (gw < 3 && gh < 3) continue;
    if (gw > w * 0.95 && gh > h * 0.9) continue;   // page frame
    if (y0 < 48 || y1 > h - 48) continue;          // running-head rules
    out.push([y0, y1, x0, x1]);
  }
  out.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  return out;
}

async function flattenOutline(doc, items, lvl, out) {
  for (const it of items || []) {
    let page = 0, y = null;
    try {
      let dest = it.dest;
      if (typeof dest === 'string') dest = await doc.getDestination(dest);
      if (Array.isArray(dest) && dest[0]) {
        page = typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0]);
        const kind = dest[1] && dest[1].name;
        let ty = null;
        if (kind === 'XYZ') ty = dest[3];
        else if (kind === 'FitH' || kind === 'FitBH') ty = dest[2];
        else if (kind === 'FitR') ty = dest[5];
        if (ty != null) {
          const pg = await doc.getPage(page + 1);
          const v = pg.getViewport({ scale: 1 });
          const yy = v.convertToViewportPoint(0, ty)[1];
          if (yy >= 0 && yy <= v.height) y = yy;
        }
      }
    } catch (e) { /* bad destination: page 0, no y */ }
    out.push({ lvl, title: clean(it.title || ''), page, y });
    await flattenOutline(doc, it.items, lvl + 1, out);
  }
  return out;
}

// Load a PDF from bytes. `pdfjs` is the PDF.js module (browser or Node build).
export async function loadSource(pdfjs, data, { onProgress } = {}) {
  const doc = await pdfjs.getDocument({ data, verbosity: 0, isEvalSupported: false }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const ops = await page.getOperatorList();
    const tc = await page.getTextContent();
    const fontNames = {};
    for (const k of Object.keys(tc.styles)) {
      try { const f = page.commonObjs.get(k); if (f && f.name) fontNames[k] = f.name; } catch (e) { /* not loaded */ }
    }
    pages.push({ w: vp.width, h: vp.height,
                 lines: groupLines(tc.items, tc.styles, vp, fontNames),
                 gfx: pageGraphics(graphics(ops, pdfjs.OPS, vp), vp.width, vp.height) });
    page.cleanup();
    if (onProgress) onProgress(i, doc.numPages);
  }
  const outline = await flattenOutline(doc, await doc.getOutline(), 1, []);
  const meta = await doc.getMetadata().catch(() => ({}));
  return { doc, pages, outline, title: (meta.info && meta.info.Title) || '', numPages: doc.numPages };
}
