// Carrying things from one phone to another as square codes, with no network. Two jobs, and neither is trusted:
//  1. pack/unpack: turn an entry into few bytes and back. What a proof must be ABOUT is never carried; the reader fills that in itself.
//  2. frames/Collector: cut the bytes into pictures small enough for a phone camera, and put them back together.
// Everything that comes out of here is still checked by Phone.apply() in room.js. A bad picture can waste time, nothing more.
import * as R from './room.js';
const { C } = R;

// ---------- a tiny, strict byte format (numbers, text, 32-byte values, lists, and objects with known field names only) ----------
const KEYS = ['t', 'commitment', 'vouches', 'week', 'slot', 'who', 'use', 'root', 'nullifier', 'points', 'k', 'trustees', 'namesGoal', 'index', 'boxPublicKey', 'signPublicKey', 'sig', 'round', 'proof', 'sealed',
  'ciphertext', 'nonce', 'sealedShares', 'trusteeIndex', 'templateVersion', 'sealMode', 'room', 'v', 'founder', 'founderSign', 'headcount', 'goal', 'hideCount', 'salt', 'ticket', 'answer', 'entries', 'met', 'shares', 'entry'];
const TOP = 2n ** 256n, enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });
const isBig = (s) => /^[1-9]\d{20,77}$/.test(s) && BigInt(s) < TOP;
const isB64 = (s) => { if (s.length < 16 || !/^[\w-]+$/.test(s)) return false; try { return C.b64(C.unb64(s)) === s; } catch { return false; } };
const bigBytes = (n) => { const u = new Uint8Array(32); for (let i = 31; i >= 0; i--) { u[i] = Number(n & 255n); n >>= 8n; } return u; };
export function pack(value) {
  const out = [], len = (n) => { if (n > 65535) throw new Error('too_big'); out.push(n >> 8, n & 255); };
  const put = (x) => {
    if (x === null) out.push(0); else if (x === true) out.push(1); else if (x === false) out.push(2);
    else if (Number.isInteger(x) && x >= 0 && x < 2 ** 32) out.push(3, x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255);
    else if (typeof x === 'string') { if (isBig(x)) out.push(4, ...bigBytes(BigInt(x))); else { const raw = isB64(x), u = raw ? C.unb64(x) : enc.encode(x); out.push(raw ? 5 : 6); len(u.length); out.push(...u); } }
    else if (Array.isArray(x)) { out.push(7); len(x.length); x.forEach(put); }
    else if (x && typeof x === 'object') { const ks = Object.keys(x); out.push(8, ks.length); for (const k of ks) { const i = KEYS.indexOf(k); if (i < 0) throw new Error('unknown_field ' + k); out.push(i); put(x[k]); } }
    else throw new Error('cannot_pack');
  };
  put(value); return Uint8Array.from(out);
}
export function unpack(u) {
  let at = 0; const bad = () => { throw new Error('bad_code'); };
  const take = (n) => { if (at + n > u.length) bad(); at += n; return u.subarray(at - n, at); }, len = () => { const [a, b] = take(2); return a * 256 + b; };
  const get = (deep) => {
    if (deep > 8) bad(); const kind = take(1)[0];
    if (kind < 3) return [null, true, false][kind];
    if (kind === 3) { const [a, b, c, d] = take(4); return a * 2 ** 24 + b * 65536 + c * 256 + d; }
    if (kind === 4) return String(BigInt('0x' + [...take(32)].map((x) => x.toString(16).padStart(2, '0')).join('')));
    if (kind === 5) return C.b64(take(len()));
    if (kind === 6) { try { return dec.decode(take(len())); } catch { return bad(); } }
    if (kind === 7) { const n = len(); if (n > u.length - at) bad(); return Array.from({ length: n }, () => get(deep + 1)); }
    if (kind === 8) { const o = {}; for (let n = take(1)[0]; n > 0; n--) { const k = KEYS[take(1)[0]]; if (!k || Object.hasOwn(o, k)) bad(); o[k] = get(deep + 1); } return o; }
    return bad();
  };
  const v = get(0); if (at !== u.length) bad(); return v;
}

// ---------- proofs travel without saying what they claim to be about; the reader works that out from the entry and its own room ----------
const thin = (p) => ({ root: String(p.merkleTreeRoot), nullifier: String(p.nullifier), points: p.points.map(String) });
const full = (p, message, scope) => ({ merkleTreeDepth: R.DEPTH, merkleTreeRoot: p.root, nullifier: p.nullifier, message: String(message), scope: String(scope), points: p.points });
export const slim = (e) => (e.t === 'join' ? { ...e, vouches: e.vouches.map((v) => ({ ...v, who: thin(v.who), use: thin(v.use) })) } : e.proof ? { ...e, proof: thin(e.proof) } : e);
export function fill(room, e) {
  try {
    if (e.t === 'join') return { ...e, vouches: e.vouches.map((v) => ({ ...v, who: full(v.who, R.VOUCH(), R.scopes.who(room.id, e.commitment)), use: full(v.use, R.field(e.commitment), R.scopes.slot(room.id, v.week, v.slot)) })) };
    if (e.t === 'yes') return { ...e, proof: full(e.proof, R.YES(), R.scopes.yes(room.id, e.round)) };
    if (e.t === 'card') return { ...e, proof: full(e.proof, R.field(C.canonicalJson(e.sealed)), R.scopes.card(room.id)) };
    return e;
  } catch { throw new Error('bad_code'); }
}

// ---------- pictures ----------
// One picture: "L", kind, 6-byte fingerprint of the whole message, piece number, pieces in all, piece. The fingerprint only tells messages apart.
export const PIECE = 300, MAX_PIECES = 64;
export function frames(kind, data) {
  const id = C.unb64(C.b64(Uint8Array.from(C.sha256Hex(kind + '|' + C.b64(data)).slice(0, 12).match(/../g), (x) => parseInt(x, 16)))), n = Math.max(1, Math.ceil(data.length / PIECE));
  if (n > MAX_PIECES) throw new Error('too_big');
  return Array.from({ length: n }, (_, i) => Uint8Array.from([76, kind.charCodeAt(0), ...id, i, n, ...data.subarray(i * PIECE, (i + 1) * PIECE)]));
}
export class Collector {
  constructor(kind) { this.kind = kind; this.key = ''; this.got = new Map(); this.total = 0; }
  // Feed it whatever the camera read. Returns null (not one of ours), { wrong } (one of ours, for another step), or progress, with data once complete.
  add(u) {
    if (!u || u.length < 11 || u[0] !== 76) return null; const kind = String.fromCharCode(u[1]), n = u[9], i = u[8], key = [...u.slice(1, 8), n].join();
    if (n < 1 || n > MAX_PIECES || i >= n || u.length > 10 + PIECE) return null; if (kind !== this.kind) return { wrong: kind };
    if (key !== this.key) { this.key = key; this.got = new Map(); this.total = n; } // the other phone moved on to a new message
    if (!this.got.has(i)) this.got.set(i, Uint8Array.from(u.slice(10)));
    const r = { have: this.got.size, total: n }; if (r.have < n) return r;
    const all = Uint8Array.from(Array.from({ length: n }, (_, k) => [...this.got.get(k)]).flat()), check = frames(kind, all)[0];
    if (check[9] !== n || [2, 3, 4, 5, 6, 7].some((k) => check[k] !== u[k])) { this.key = ''; return { have: 0, total: n }; } // a misread piece: start over
    return { ...r, data: all };
  }
}
