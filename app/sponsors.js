// Sponsored strip: one small advert above the clause, for a supplier who has
// bought a BAL Check placement with their Bushfire Products Spotlight slot.
// The matching happens here on the device: nothing about what the person looks
// up is sent anywhere. A click opens the product on bushfireproducts.com.au with
// utm tags, so clicks are counted in that site's Google Analytics.
// Who is sponsored, for which topic, is managed in the Bushfire Products admin
// (portal, BAL Check tab) and read from its public feed; sponsors.json is the
// fallback if that can't be reached.

const BAL_RANK = { 'LOW': 0, '12.5': 1, '19': 2, '29': 3, '40': 4, 'FZ': 5 };
const HIDE_DAYS = 30;                       // the x hides that topic this long
let FEED = null;

const rank = (b) => BAL_RANK[String(b || '').replace(/^BAL-?/i, '').toUpperCase()] ?? -1;
const today = () => new Date().toISOString().slice(0, 10);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  sget(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
  sset(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } },
};

// The products site's public feed (Supabase). The publishable key is public by design:
// it only allows what the site's row-level security allows anyone to read.
const FEED_API = 'https://oikvnfcmxptafgkcpxfb.supabase.co/rest/v1/';
const FEED_KEY = 'sb_publishable_RsMY-WlibxNjByOqRyn6mw_sd2cfv5S';

async function fromProductsSite() {
  const get = async (q) => {
    const r = await fetch(FEED_API + q, { headers: { apikey: FEED_KEY }, cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  const [topics, rows] = await Promise.all([
    get('balcheck_topics?select=id,name,label_regex,text_regex&order=sort'),
    get('balcheck_feed?select=*'),
  ]);
  const tidy = (brand) => brand.replace(/\s+(pty\.?\s*ltd|limited|ltd|pty)\.?$/i, '');
  return {
    topics: topics.map(t => ({ id: t.id, name: t.name, label: t.label_regex, text: t.text_regex })),
    sponsors: rows.map(r => {
      const brand = tidy(r.brand || '');
      let product = r.product || '';
      if (brand && product.toLowerCase().startsWith(brand.toLowerCase() + ' ')) product = product.slice(brand.length + 1);
      const bal = (r.bal_ratings || []).reduce((best, b) => rank(b) > rank(best) ? b : best, '');
      return { id: r.id, topic: r.topic, placement: r.placement, brand, product, line: r.line,
               bal: String(bal).replace(/^BAL-?/i, ''), url: r.url, start: r.start_date, end: r.end_date };
    }),
  };
}

async function load() {
  try { FEED = await fromProductsSite(); }
  catch (e) {
    try {
      const r = await fetch(new URL('./sponsors.json', import.meta.url), { cache: 'no-cache' });
      if (r.ok) FEED = await r.json();
    } catch (e2) { /* offline: no strip */ }
  }
  if (window.BAL_render) window.BAL_render();   // draw the strip once the list arrives
}

function topicFor(edId, cid, group, c) {
  if (!FEED || !group || !c || (group.kind !== 'bal' && group.kind !== 'general')) return null;
  const text = (window.BAL && window.BAL.clauseText) ? window.BAL.clauseText(edId, cid) : (c.text || '');
  for (const t of FEED.topics) {
    const inLabel = t.label && new RegExp(t.label, 'i').test(c.label || '');
    const inText = t.text && new RegExp(t.text, 'i').test(text);
    if (inLabel || inText) return t;
  }
  return null;
}

function pick(topic, group) {
  const day = today();
  const viewing = group.kind === 'bal' ? rank(group.id) : -1;
  let list = FEED.sponsors.filter(s => s.topic === topic.id
    && (!s.start || s.start <= day) && (!s.end || s.end >= day)
    && rank(s.bal) >= viewing);
  const excl = list.filter(s => s.placement === 'exclusive');
  if (excl.length) list = excl;
  if (!list.length) return null;
  // shared sponsors take turns: the next one each time a clause on this topic opens
  const key = 'bcc_sponsor_turn_' + topic.id;
  const n = (parseInt(store.sget(key) || '0', 10) || 0);
  store.sset(key, String(n + 1));
  return list[n % list.length];
}

function hidden(topic) {
  const t = parseInt(store.get('bcc_sponsor_hide_' + topic.id) || '0', 10);
  return t && Date.now() - t < HIDE_DAYS * 86400000;
}

// Called by the interface whenever it redraws. box = the strip's container.
let last = '';
window.renderSponsor = function (box, ed, cid) {
  if (!box) return;
  const c = ed && cid ? ed.clauses[cid] : null;
  const group = c ? ed.groups.find(g => g.id === c.group) : null;
  const topic = topicFor(ed && ed.id, cid, group, c);
  const here = (ed && ed.id) + ':' + cid;
  if (!topic || hidden(topic)) { box.innerHTML = ''; box.hidden = true; last = here; return; }
  if (here === last && box.childElementCount) return;   // same clause: keep the same advert
  last = here;
  const s = pick(topic, group);
  if (!s) { box.innerHTML = ''; box.hidden = true; return; }
  const url = new URL(s.url);
  url.searchParams.set('utm_source', 'balcheck');
  url.searchParams.set('utm_medium', 'sponsored_strip');
  url.searchParams.set('utm_campaign', topic.id);
  url.searchParams.set('utm_content', s.id);
  const esc = (t) => String(t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const bal = s.bal ? (String(s.bal).toUpperCase() === 'FZ' ? 'up to BAL-FZ' : 'up to BAL-' + s.bal) : '';
  box.innerHTML =
    `<a class="sp-link" href="${esc(url.href)}" target="_blank" rel="noopener sponsored">` +
    `<span class="sp-tag">Sponsored</span>` +
    `<span class="sp-name"><b>${esc(s.brand)}</b> ${esc(s.product)}</span>` +
    (bal ? `<span class="sp-bal">${esc(bal)}</span>` : '') +
    `<span class="sp-line">${esc(s.line || '')}</span>` +
    `<span class="sp-go">View on Bushfire Products &rarr;</span></a>` +
    `<button class="sp-x" title="Hide ${esc(topic.name.toLowerCase())} adverts for ${HIDE_DAYS} days" aria-label="Hide">&times;</button>`;
  box.hidden = false;
  box.querySelector('.sp-x').onclick = () => {
    store.set('bcc_sponsor_hide_' + topic.id, String(Date.now()));
    box.innerHTML = ''; box.hidden = true;
  };
};

load();
