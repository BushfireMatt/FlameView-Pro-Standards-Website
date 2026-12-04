// Licence check for BAL Check & Compare — a port of the
// FlameView Pro GIS licence client (bps-plugin-api/client/bps_license.py),
// product key "fvp_standards". Same server, same keys, same signed tokens:
//  - checked online at start-up and again after 12 hours;
//  - each online check stores a signed licence valid for 7 days, so it keeps
//    working offline for up to a week;
//  - a lapsed, revoked or over-used key locks it.
// The token signature is checked with the server's PUBLIC key, so a copied or
// edited token can't unlock it. Pure JS (own SHA-256 + BigInt RSA) so it also
// works where the browser's crypto API isn't available (plain http on a LAN).
import * as store from './store.js?v=bcc-web-0.1.14';

export const PRODUCT = 'fvp_standards';
const DEFAULT_BASE_URL = 'https://api.flameviewprogis.com.au';
const FRESH_SECS = 12 * 3600;
const RECHECK_SECS = 6 * 3600;
const KEY_RE = /^[A-Za-z0-9_-]{20,128}$/;
// RSA-2048 public key matching the licence server (from bps_license.py).
const PUBLIC_N = BigInt('25288410658481702320145655185615728915028051133913996116734476422237771104919772853729392473931570366964877036474822657037882112602102555353951206763866321678657320843618977236252747046074778788775223757358152192254571142174739259597181435575644253470511005860262354989407310328590401220365227569801832523578474945476634199211818536901261269465995546875148954875324855974583456946726072501772975918630197192507263043818725434241958825520098099490235214153185628599054079576224953762269296829994209585648869435201239930857834188213617873637567972429571000575317477729831766343982352151758950707000866189257334094485463');
const PUBLIC_E = BigInt(65537);

// ── SHA-256 (FIPS 180-4) ─────────────────────────────────────────────────────
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,
  0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,
  0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,
  0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,
  0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256(bytes) {
  const l = bytes.length, withPad = ((l + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(withPad); m.set(bytes); m[l] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(withPad - 4, (l * 8) >>> 0); dv.setUint32(withPad - 8, Math.floor(l / 0x20000000));
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const W = new Uint32Array(64);
  const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < withPad; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = r(W[i-15], 7) ^ r(W[i-15], 18) ^ (W[i-15] >>> 3), s1 = r(W[i-2], 17) ^ r(W[i-2], 19) ^ (W[i-2] >>> 10);
      W[i] = (W[i-16] + s0 + W[i-7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  const out = new Uint8Array(32); const ov = new DataView(out.buffer);
  H.forEach((v, i) => ov.setUint32(i * 4, v)); return out;
}
const enc = (s) => new TextEncoder().encode(s);
const hex = (b) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

// ── signed token check (RSA PKCS#1 v1.5, SHA-256) ───────────────────────────
function b64uDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - s.length % 4) % 4);
  const bin = atob(s); return Uint8Array.from(bin, c => c.charCodeAt(0));
}
function modPow(b, e, m) { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
const DIGEST_INFO = [0x30,0x31,0x30,0x0d,0x06,0x09,0x60,0x86,0x48,0x01,0x65,0x03,0x04,0x02,0x01,0x05,0x00,0x04,0x20];
function verify(payloadB64, sigB64) {
  try {
    const k = Math.ceil(PUBLIC_N.toString(16).length / 2);
    const sig = b64uDecode(sigB64);
    const s = BigInt('0x' + (hex(sig) || '0'));
    if (s >= PUBLIC_N) return false;
    let em = modPow(s, PUBLIC_E, PUBLIC_N).toString(16).padStart(k * 2, '0');
    const t = hex(Uint8Array.from([...DIGEST_INFO, ...sha256(enc(payloadB64))]));
    const want = '0001' + 'ff'.repeat(k - t.length / 2 - 3) + '00' + t;
    return em === want;
  } catch (e) { return false; }
}
function decodeToken(token) {
  const i = (token || '').indexOf('.');
  if (i < 0) return null;
  const p = token.slice(0, i), s = token.slice(i + 1);
  if (!verify(p, s)) return null;
  try { return JSON.parse(new TextDecoder().decode(b64uDecode(p))); } catch (e) { return null; }
}

// ── settings ──────────────────────────────────────────────────────────────
const KV = (k) => store.get('kv', 'lic.' + k);
const SET = (k, v) => store.put('kv', 'lic.' + k, v);
const UNSET = (k) => store.del('kv', 'lic.' + k);

export const isValidKey = (k) => KEY_RE.test((k || '').trim());
function allowedBase(url) {
  try {
    const u = new URL(url);
    if (['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return true;
    return u.protocol === 'https:' && (u.hostname.endsWith('flameviewprogis.com.au') || u.hostname.endsWith('flameviewpro.com.au'));
  } catch (e) { return false; }
}
async function baseUrl() { const u = await KV('base_url'); return u && allowedBase(u) ? u : DEFAULT_BASE_URL; }
async function machineId() {
  let id = await KV('install_id');
  if (!id) { id = hex(crypto.getRandomValues(new Uint8Array(16))); await SET('install_id', id); }
  return hex(sha256(enc(id + '|web'))).slice(0, 32);
}
function machineInfo() {
  const ua = navigator.userAgent;
  const dev = /iPad|Macintosh.*Mobile|Macintosh(?=.*Safari)(?!.*Chrome)/.test(ua) && navigator.maxTouchPoints > 1 ? 'iPad'
    : /iPhone/.test(ua) ? 'iPhone' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Browser';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : 'Safari';
  return `${dev} · ${br} (web)`.slice(0, 120);
}

function Status(ok, reason = '', extra = {}) { return { ok, reason, ...extra }; }
const nowS = () => Date.now() / 1000;

async function offlineCheck() {
  const payload = decodeToken(await KV('token'));
  if (!payload) return Status(false, "Can't reach the licence server and no saved licence was found. Connect to the internet and try again.");
  if (Date.parse(payload.exp) < Date.now()) return Status(false, 'Your licence needs to check in. Connect to the internet to continue.');
  if (payload.machine !== await machineId()) return Status(false, 'The saved licence was issued for a different device.');
  if (!(payload.products || []).includes(PRODUCT)) return Status(false, "This licence key doesn't include BAL Check & Compare.");
  return Status(true, 'ok (offline)', { exp: payload.exp, offline: true });
}

export async function check() {
  const key = await KV('api_key');
  if (!key) return Status(false, 'No licence key set. Enter your key to activate.');
  const payload = decodeToken(await KV('token'));
  const checkedAt = await KV('checked_at');
  if (payload && Date.parse(payload.exp) > Date.now() && payload.machine === await machineId()
      && checkedAt && nowS() - checkedAt < FRESH_SECS && (payload.products || []).includes(PRODUCT)) {
    return Status(true, 'ok (recent check)', { exp: payload.exp });
  }
  let resp;
  // give up after 12 s: on a weak or sign-in Wi-Fi the request can hang for minutes,
  // which used to leave the app stuck on its loading screen
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 12000) : null;
  try {
    resp = await fetchNative((await baseUrl()).replace(/\/$/, '') + '/api/activate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: key, product: PRODUCT, machine_id: await machineId(), machine_info: machineInfo() }),
      signal: ctl ? ctl.signal : undefined,
    });
  } catch (e) { return offlineCheck(); }               // no connection: trust the saved licence
  finally { if (timer) clearTimeout(timer); }
  let data = {};
  try { data = await resp.json(); } catch (e) { /* not JSON */ }
  if (!resp.ok) {
    if (resp.status >= 500) return offlineCheck();      // server trouble: don't lock anyone out
    await UNSET('token'); await UNSET('checked_at');
    if (data.error === 'seat_limit_exceeded') {
      return Status(false, 'Your licence is already in use on another device. Remove one below to use this device instead.', { seats: true });
    }
    const d = data.detail || data.error || '';
    if (/not.entitled/i.test(d)) return Status(false, "This licence key doesn't include BAL Check & Compare. Check you've used the key from your BAL Check & Compare welcome email.");
    if (resp.status === 401) return Status(false, d || 'Invalid licence key.');
    return Status(false, d || 'Subscription inactive, expired, or not entitled to BAL Check & Compare.');
  }
  const p = decodeToken(data.token || '');
  if (!p || p.machine !== await machineId()) return Status(false, 'The licence server returned an invalid licence.');
  await SET('token', data.token); await SET('checked_at', nowS());
  return Status(true, 'ok', { exp: p.exp });
}

let cache = null, cacheAt = 0, checking = null;
export function status(force = false) {
  const keep = cache && cache.ok ? RECHECK_SECS : 60;
  if (cache && !force && nowS() - cacheAt < keep) return Promise.resolve(cache);
  // several parts of the app ask at once at start-up: they share one check
  if (!checking) {
    checking = check()
      .catch((e) => Status(false, "The licence couldn't be checked (" + e.message + ')'))
      .then((st) => { cache = st; cacheAt = nowS(); checking = null; return st; });
  }
  return checking;
}
export async function setKey(key) {
  key = (key || '').trim();
  if (!isValidKey(key)) return Status(false, "That doesn't look like a licence key. Copy it from your welcome email and paste it in.");
  if (key !== await KV('api_key')) { await SET('api_key', key); await UNSET('token'); await UNSET('checked_at'); }
  return status(true);
}
export async function describe(st) {
  const k = (await KV('api_key')) || '';
  let days = null;
  if (st.ok && st.exp) days = Math.max(0, Math.floor((Date.parse(st.exp) - Date.now()) / 86400000));
  return { ok: !!st.ok, reason: st.reason, offline: !!st.offline, has_key: !!k, days_left: days, seats: !!st.seats,
           key_hint: k.length > 10 ? k.slice(0, 4) + '…' + k.slice(-4) : '' };
}

// ── your devices ─────────────────────────────────────────────────────────────
// The customer manages their own devices: the list, and removing one (when they
// replace a computer, or to make room for this one). The rules (one swap a week;
// a device not used for 14 days is free to remove) are the server's.
async function deviceCall(path, extra) {
  const key = await KV('api_key');
  if (!key) return { error: 'no_key' };
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 12000) : null;
  try {
    const resp = await fetchNative((await baseUrl()).replace(/\/$/, '') + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: key, product: PRODUCT, machine_id: await machineId(), ...extra }),
      signal: ctl ? ctl.signal : undefined,
    });
    let data = {};
    try { data = await resp.json(); } catch (e) { /* not JSON */ }
    return resp.ok ? data : { ...data, error: data.error || 'failed' };
  } catch (e) { return { error: 'offline' }; }
  finally { if (timer) clearTimeout(timer); }
}
export const devices = () => deviceCall('/api/devices', {});
export async function removeDevice(deviceId, isThis) {
  const out = await deviceCall('/api/devices/remove', { device_id: deviceId });
  if (out.ok) {
    cache = null;                                      // seats changed: check again next time
    // this device is signed out: forget the key too, or the next check would simply re-activate it
    if (isThis) { await UNSET('token'); await UNSET('checked_at'); await UNSET('api_key'); }
  }
  return out;
}

// the real network fetch (api.js replaces window.fetch for /api/ calls)
let fetchNative = (...a) => window.fetch(...a);
export function useNativeFetch(f) { fetchNative = f; }
