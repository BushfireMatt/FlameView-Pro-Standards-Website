// Sponsored strip: one small advert above the clause, for a supplier who has
// bought a BAL Check placement with their Bushfire Products Spotlight slot.
// The matching happens here on the device: nothing about what the person looks
// up is sent anywhere. A click opens the product on bushfireproducts.com.au with
// utm tags, so clicks are counted in that site's Google Analytics.
// Who is sponsored, for which topic, is managed in the Bushfire Products admin
// (portal, BAL Check tab) and read from its public feed. The last list received
// is kept on the device for when it is offline.
//
// Nothing in here may ever stop a clause being shown: every entry point is
// wrapped, and a bad rule typed into the admin only switches that topic off.

const BAL_RANK = { 'LOW': 0, '12.5': 1, '19': 2, '29': 3, '40': 4, 'FZ': 5 };
const HIDE_DAYS = 30;                       // the x hides that topic this long
const KEEP_DAYS = 14;                       // how long a saved list is used offline
const SAVED = 'bcc_sponsor_feed';
// The products site's public feed (Supabase). The publishable key is public by design:
// it only allows what the site's row-level security allows anyone to read.
const FEED_API = 'https://oikvnfcmxptafgkcpxfb.supabase.co/rest/v1/';
const FEED_KEY = 'sb_publishable_RsMY-WlibxNjByOqRyn6mw_sd2cfv5S';

let FEED = null;                            // { topics: [{id, name, label, text}], sponsors: [...] }
let shown = null;                           // what the interface last asked for: { box, ed, cid }
let lastKey = '';

const rank = (b) => BAL_RANK[String(b || '').replace(/^BAL-?/i, '').toUpperCase()] ?? -1;
const today = () => new Date().toISOString().slice(0, 10);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  sget(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
  sset(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } },
};
const regex = (src) => { if (!src) return null; try { return new RegExp(src, 'i'); } catch (e) { return null; } };

// Turn the feed's rows into what the strip uses, compiling each topic's rules once.
function prepare(topics, rows) {
  const tidy = (brand) => brand.replace(/\s+(pty\.?\s*ltd|limited|ltd|pty)\.?$/i, '');
  return {
    topics: topics.map(t => ({ id: t.id, name: t.name || t.id, label: regex(t.label_regex), text: regex(t.text_regex) }))
      .filter(t => t.label || t.text),
    sponsors: rows.map(r => {
      const brand = tidy(r.brand || '');
      let product = r.product || '';
      if (brand && product.toLowerCase().startsWith(brand.toLowerCase() + ' ')) product = product.slice(brand.length + 1);
      const bal = (r.bal_ratings || []).reduce((best, b) => rank(b) > rank(best) ? b : best, '');
      return { id: r.id, topic: r.topic, placement: r.placement, brand, product,
               lines: [r.line, r.line2, r.line3].map(t => (t || '').trim()).filter(Boolean),
               bal: String(bal).replace(/^BAL-?/i, ''), url: r.url, start: r.start_date, end: r.end_date };
    }).filter(s => /^https:\/\//.test(s.url || '')),
  };
}

async function load() {
  // straight away: the list saved last time, so the strip works offline and at once
  try {
    const saved = JSON.parse(store.get(SAVED) || 'null');
    if (saved && Date.now() - saved.at < KEEP_DAYS * 86400000) FEED = prepare(saved.topics, saved.rows);
  } catch (e) { /* no saved list */ }
  redraw();
  // then the current list (8 s limit: a hung request must not sit there for minutes)
  try {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null;
    const get = async (q) => {
      const r = await fetch(FEED_API + q, { headers: { apikey: FEED_KEY }, cache: 'no-cache', signal: ctl ? ctl.signal : undefined });
      if (!r.ok) throw new Error(r.status);
      return r.json();
    };
    const [topics, rows] = await Promise.all([
      get('balcheck_topics?select=id,name,label_regex,text_regex&order=sort'),
      get('balcheck_feed?select=*'),
    ]);
    if (timer) clearTimeout(timer);
    if (!Array.isArray(topics) || !Array.isArray(rows)) return;
    FEED = prepare(topics, rows);
    store.set(SAVED, JSON.stringify({ at: Date.now(), topics, rows }));
    redraw();
  } catch (e) { /* offline or the feed is down: keep the saved list, or no strip */ }
}

function topicFor(edId, cid, group, c) {
  if (!FEED || !group || !c || (group.kind !== 'bal' && group.kind !== 'general')) return null;
  let text = null;                          // fetched only if a topic needs it
  for (const t of FEED.topics) {
    if (t.label && t.label.test(c.label || '')) return t;
    if (t.text) {
      if (text === null) text = (window.BAL && window.BAL.clauseText) ? window.BAL.clauseText(edId, cid) : (c.text || '');
      if (t.text.test(text)) return t;
    }
  }
  return null;
}

// The strip is a small billboard: it slides in when a clause opens, then flips
// between "frames". Suppliers SHARING a topic get one frame each and take turns;
// a supplier with the topic to itself rotates its own messages (up to three).
const FLIP_MS = 8000;                       // time each frame is shown
const FLIP_ROUNDS = 3;                      // full turns, then it rests until the next clause
let flipTimer = null;

function framesFor(topic, group) {
  const day = today();
  const viewing = group.kind === 'bal' ? rank(group.id) : -1;
  let list = FEED.sponsors.filter(s => s.topic === topic.id
    && (!s.start || s.start <= day) && (!s.end || s.end >= day)
    && rank(s.bal) >= viewing);
  const excl = list.filter(s => s.placement === 'exclusive');
  if (excl.length) list = excl;
  if (!list.length) return [];
  const frames = list.length > 1
    ? list.map(s => ({ s, line: s.lines[0] || '' }))                       // sharing: one frame each
    : (list[0].lines.length ? list[0].lines : ['']).map(line => ({ s: list[0], line }));
  // who goes first moves on each time a clause on this topic opens, so sharing
  // suppliers get equal first place (and equal showing where motion is switched off)
  const key = 'bcc_sponsor_turn_' + topic.id;
  const n = (parseInt(store.sget(key) || '0', 10) || 0);
  store.sset(key, String(n + 1));
  const start = list.length > 1 ? n % frames.length : 0;
  return frames.slice(start).concat(frames.slice(0, start));
}

function hidden(topic) {
  const t = parseInt(store.get('bcc_sponsor_hide_' + topic.id) || '0', 10);
  return t && Date.now() - t < HIDE_DAYS * 86400000;
}

const esc = (t) => String(t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const stopFlip = () => { if (flipTimer) { clearInterval(flipTimer); flipTimer = null; } };
const empty = (box) => { stopFlip(); box.innerHTML = ''; box.hidden = true; };
const calm = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

function frameHtml(topic, f, on) {
  const s = f.s;
  const url = new URL(s.url);
  url.searchParams.set('utm_source', 'balcheck');
  url.searchParams.set('utm_medium', 'sponsored_strip');
  url.searchParams.set('utm_campaign', topic.id);
  url.searchParams.set('utm_content', s.id);
  const bal = s.bal ? (s.bal.toUpperCase() === 'FZ' ? 'up to BAL-FZ' : 'up to BAL-' + s.bal) : '';
  return `<a class="sp-link sp-frame${on ? ' on' : ''}" href="${esc(url.href)}" target="_blank" rel="noopener sponsored"` +
    `${on ? '' : ' tabindex="-1" aria-hidden="true"'}>` +
    `<span class="sp-name"><b>${esc(s.brand)}</b> ${esc(s.product)}</span>` +
    (bal ? `<span class="sp-bal">${esc(bal)}</span>` : '') +
    `<span class="sp-line">${esc(f.line)}</span>` +
    `<span class="sp-go">View on Bushfire Products &rarr;</span></a>`;
}

function draw(box, ed, cid) {
  const c = ed && cid ? ed.clauses[cid] : null;
  const group = c ? ed.groups.find(g => g.id === c.group) : null;
  const topic = topicFor(ed && ed.id, cid, group, c);
  const here = (ed && ed.id) + ':' + cid + ':' + (topic ? topic.id : '');
  if (!topic || hidden(topic)) { empty(box); lastKey = here; return; }
  if (here === lastKey && box.childElementCount) return;   // same clause: leave the billboard running
  lastKey = here;
  const frames = framesFor(topic, group);
  if (!frames.length) { empty(box); return; }
  stopFlip();
  box.innerHTML =
    `<span class="sp-tag">Sponsored</span>` +
    `<span class="sp-stage">${frames.map((f, i) => frameHtml(topic, f, i === 0)).join('')}</span>` +
    `<button class="sp-x" title="Hide ${esc(topic.name.toLowerCase())} adverts for ${HIDE_DAYS} days" aria-label="Hide">&times;</button>`;
  box.hidden = false;
  box.querySelector('.sp-x').onclick = () => {
    store.set('bcc_sponsor_hide_' + topic.id, String(Date.now()));
    empty(box);
  };
  if (calm()) return;                       // the device asks for no animation: first frame, still
  box.classList.remove('sp-in'); void box.offsetWidth; box.classList.add('sp-in');   // slide in
  const els = [...box.querySelectorAll('.sp-frame')];
  if (els.length < 2) return;
  let at = 0, flips = 0, paused = false;
  box.onmouseenter = () => { paused = true; };
  box.onmouseleave = () => { paused = false; };
  box.onfocusin = () => { paused = true; };
  box.onfocusout = () => { paused = false; };
  flipTimer = setInterval(() => {
    if (paused || document.hidden) return;
    if (!box.isConnected) { stopFlip(); return; }
    const from = els[at]; at = (at + 1) % els.length; const to = els[at];
    from.classList.remove('on'); from.classList.add('out');
    from.setAttribute('tabindex', '-1'); from.setAttribute('aria-hidden', 'true');
    to.classList.add('on'); to.removeAttribute('tabindex'); to.removeAttribute('aria-hidden');
    setTimeout(() => from.classList.remove('out'), 700);       // back to "waiting", unseen
    if (++flips >= els.length * FLIP_ROUNDS) stopFlip();       // rests on the first frame
  }, FLIP_MS);
}

// Called by the interface whenever it redraws. box = the strip's container.
window.renderSponsor = function (box, ed, cid) {
  if (!box) return;
  shown = { box, ed, cid };
  try { draw(box, ed, cid); } catch (e) { try { empty(box); } catch (e2) { /* ignore */ } }
};
// When the list arrives, fill in the strip only: the clause on screen is not redrawn.
function redraw() { if (shown) window.renderSponsor(shown.box, shown.ed, shown.cid); }

load();
