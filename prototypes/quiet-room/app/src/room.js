// Project Ludlow, quiet-room protocol (test version). One small file holds every rule that guards a name.
// Nothing here is home-made cryptography: anonymous membership proofs are Semaphore v4, everything sealed or
// signed is libsodium, key splitting is shamir-secret-sharing (both through Project Ludlow's own shared/crypto.js).
//
// The idea: names do not exist anywhere until enough people have said a quiet yes. A phone proves "I am one of the
// people in this room, and I have not said yes before" without saying which one it is, and every phone checks that itself.
import { Identity } from '@semaphore-protocol/identity';
import { Group } from '@semaphore-protocol/group';
import { generateProof, verifyProof } from '@semaphore-protocol/proof';
import * as C from './crypto.js';

export { C, Identity };
export const DEPTH = 6;             // rooms of up to 64 phones in this test version
export const VOUCHES_PER_WEEK = 3;  // how many people one phone can help bring in each week
export const TICKET_SECONDS = 60;   // how long a face-to-face invitation lives
// A proof says "someone in the room AS IT WAS THEN". Made when two people were in, it points at those two. So a yes or a name has to be
// made against a room of at least this many people, and every phone refuses one that isn't. Until then a yes waits on its owner's phone.
export const MAX_CROWD = 15;
export const crowdFor = (room) => Math.min(room.goal, MAX_CROWD);

let artifacts;                      // the proving files, bundled in the app
export const setArtifacts = (a) => { artifacts = a; };

export const field = (...parts) => BigInt('0x' + C.sha256Hex(parts.join('|')));
const same = (a, b) => { try { return BigInt(a) === BigInt(b); } catch { return false; } };
export const YES = () => field('yes'), VOUCH = () => field('vouch');
export const scopes = {
  yes: (room, round) => field(room, 'yes', round),
  who: (room, commitment) => field(room, 'who-vouches-for', commitment),
  slot: (room, week, s) => field(room, 'vouch-slot', week, s),
  card: (room) => field(room, 'name-card'),
};
// Semaphore hashes the scope and message it is given, so a verifier compares with the same hash it would have made.
const prove = (id, group, message, scope) => generateProof(id, group, message, scope, DEPTH, { ...artifacts });

const rosterText = (roomId, r) => C.canonicalJson({ roomId, k: r.k, trustees: r.trustees, namesGoal: r.namesGoal });
const noticeText = (roomId, n) => C.canonicalJson({ roomId, text: n.text, no: n.no });
const { sign, checkSig } = C;

// ---------- making things (done on the phone of the person who acts) ----------
export function startRoom({ founder, founderKeys, headcount, goal, hideCount }) {
  const room = { v: 1, founder: String(founder.commitment), founderSign: founderKeys.signPublicKey, headcount, goal, hideCount, salt: C.newToken() };
  return { ...room, id: C.sha256Hex(C.canonicalJson(room)) }; // the id commits to every rule, so nobody can quietly change one
}
export const roomWords = (room) => C.keyWords(room.id + '.....').split('-').slice(0, 4).join(' ');

// The face-to-face handshake. The inviter's screen shows a ticket; the newcomer's phone answers it; both show the same three words.
export const newTicket = (room, now) => ({ roomId: room.id, nonce: C.newToken(), expires: now + TICKET_SECONDS * 1000 });
// A newcomer who will also hold a key sends its two public keys along; the words cover them, so nobody can swap them on the way.
export const answerTicket = (ticket, identity, keys) => ({ nonce: ticket.nonce, commitment: String(identity.commitment), ...(keys ? { boxPublicKey: keys.boxPublicKey, signPublicKey: keys.signPublicKey } : {}) });
export const matchWords = (ticket, answer) => C.keyWords(C.sha256Hex(C.canonicalJson({ roomId: ticket.roomId, ticket: ticket.nonce, answer }))).split('-').slice(0, 3);
export function checkAnswer(ticket, answer, now, used, { wordsMatch, sawInPerson }) {
  if (now > ticket.expires) return 'ticket_expired';
  if (used.has(ticket.nonce)) return 'ticket_used';
  if (answer.nonce !== ticket.nonce) return 'wrong_ticket';
  if (!sawInPerson) return 'not_in_person';
  if (!wordsMatch) return 'words_differ';
  return null;
}
// A vouch is two anonymous proofs: "a member vouches for this newcomer" and "this uses one of my few weekly slots".
export async function makeVouch({ room, phone, identity, commitment, week, slot }) {
  const g = phone.group();
  return { week, slot, who: await prove(identity, g, VOUCH(), scopes.who(room.id, commitment)), use: await prove(identity, g, field(commitment), scopes.slot(room.id, week, slot)) };
}
export const joinEntry = (commitment, vouches) => ({ t: 'join', commitment: String(commitment), vouches });
const crowded = (room, phone) => { if (phone.members && phone.members.length < crowdFor(room)) throw new Error('too_few_to_hide'); }; // a phone never even makes a proof that would point at a handful of people
export async function makeYes({ room, phone, identity, round = 1 }) { crowded(room, phone); return { t: 'yes', round, proof: await prove(identity, phone.group(), YES(), scopes.yes(room.id, round)) }; }
// Saying yes by name. The same people who vouched for you confirm the name, so nobody can put a coworker's name up for them.
export async function confirmName({ room, phone, identity, commitment, name }) { return prove(identity, phone.group(), field('name', name), scopes.who(room.id, commitment)); }
export function makeOpenName({ room, identity, name, confirms }) {
  const s = identity.signMessage(field(room.id, 'open-name', name));
  return { t: 'open', name, commitment: String(identity.commitment), publicKey: identity.publicKey.map(String), sig: { R8: s.R8.map(String), S: String(s.S) }, confirms };
}
export const makeRoster = (room, founderKeys, { k, trustees, namesGoal }) => { const r = { k, trustees, namesGoal }; return { t: 'roster', ...r, sig: sign(founderKeys.signSecretKey, rosterText(room.id, r)) }; };
export async function makeCard({ room, phone, identity, payload }) {
  crowded(room, phone);
  const sealed = await C.encryptCard({ campaignId: room.id, templateVersion: 'card-v1', payload, trustees: phone.roster.trustees, k: phone.roster.k });
  return { t: 'card', sealed, proof: await prove(identity, phone.group(), field(C.canonicalJson(sealed)), scopes.card(room.id)) };
}
export const makeNotice = (room, no, text, signers) => { const n = { text, no }; return { t: 'notice', ...n, sigs: signers.map((s) => ({ index: s.index, sig: sign(s.keys.signSecretKey, noticeText(room.id, n)) })) }; };

// ---------- checking things (done by every phone, for every entry; the mailbox is never believed) ----------
export class Phone {
  constructor(room) {
    const { id, ...rest } = room;
    if (C.sha256Hex(C.canonicalJson(rest)) !== id) throw new Error('room_altered');
    this.room = room; this.members = [room.founder]; this.roots = new Map(); this.used = new Map();
    this.yes = new Map(); this.open = []; this.cards = []; this.notices = []; this.roster = null; this.round = 1; this.week = 0; this.checked = 0;
    this.vouchers = new Map(); this.addRoot();
  }
  group() { return new Group(this.members.map(BigInt)); }
  addRoot() { this.roots.set(String(this.group().root), this.members.length); } // every past room this phone has seen, and how many were in it
  yesCount() { return this.yes.get(this.round)?.size || 0; }
  newRound(n) { if (!Number.isInteger(n) || n <= this.round) throw new Error('rounds only move forward'); this.round = n; } // every yes expires; people who left stop counting
  goalMet() { return this.yesCount() >= this.room.goal; }
  // One proof: made by someone in this room, about exactly this, and not used before.
  async good(proof, message, scope, { reuse = false, crowd = 1 } = {}) {
    this.checked++;
    if (!proof || proof.merkleTreeDepth !== DEPTH) return 'bad_proof';
    if (!this.roots.has(String(proof.merkleTreeRoot))) return 'not_in_room';
    if (this.roots.get(String(proof.merkleTreeRoot)) < crowd) return 'too_few_to_hide';
    if (!same(proof.scope, scope)) return 'wrong_purpose';
    if (!same(proof.message, message)) return 'altered';
    let n; try { n = String(BigInt(proof.nullifier)); } catch { return 'bad_proof'; }
    if (!reuse && this.used.has(n)) return 'already_used';
    let ok = false; try { ok = await verifyProof(proof); } catch { ok = false; }
    return ok ? null : 'bad_proof';
  }
  async apply(e) {
    const spend = (...ps) => ps.forEach((p) => this.used.set(String(BigInt(p.nullifier)), 1));
    const R = this.room;
    if (e?.t === 'join') {
      if (!/^\d{10,80}$/.test(e.commitment) || this.members.includes(e.commitment)) return 'already_in';
      if (this.members.length >= 2 ** DEPTH) return 'room_full';
      const need = this.members.length >= 3 ? 2 : 1;
      if (!Array.isArray(e.vouches) || e.vouches.length !== need) return 'needs_two_people';
      const who = new Set();
      for (const v of e.vouches) {
        if (!Number.isInteger(v.slot) || v.slot < 0 || v.slot >= VOUCHES_PER_WEEK || !Number.isInteger(v.week) || v.week > this.week || v.week < this.week - 1) return 'no_slots_left';
        const bad = await this.good(v.who, VOUCH(), scopes.who(R.id, e.commitment)); if (bad) return bad;
        const bad2 = await this.good(v.use, field(e.commitment), scopes.slot(R.id, v.week, v.slot)); if (bad2) return bad2 === 'already_used' ? 'no_slots_left' : bad2;
        who.add(String(BigInt(v.who.nullifier)));
        who.add('u' + String(BigInt(v.use.nullifier)));
      }
      if (who.size !== need * 2) return 'needs_two_people';
      e.vouches.forEach((v) => spend(v.who, v.use));
      this.vouchers.set(e.commitment, e.vouches.map((v) => String(BigInt(v.who.nullifier))).sort());
      this.members.push(e.commitment); this.addRoot();
      return null;
    }
    if (e?.t === 'yes') {
      if (e.round !== this.round) return 'stale';
      const bad = await this.good(e.proof, YES(), scopes.yes(R.id, e.round), { crowd: crowdFor(R) }); if (bad) return bad;
      spend(e.proof);
      if (!this.yes.has(e.round)) this.yes.set(e.round, new Set());
      this.yes.get(e.round).add(String(BigInt(e.proof.nullifier)));
      return null;
    }
    if (e?.t === 'open') {
      if (e.commitment === R.founder) return 'founder_stays_quiet';
      if (!this.members.includes(e.commitment)) return 'not_in_room';
      if (typeof e.name !== 'string' || !e.name.trim() || e.name.length > 60 || this.open.some((o) => o.commitment === e.commitment)) return 'already_used';
      try {
        const pk = e.publicKey.map(BigInt), sig = { R8: e.sig.R8.map(BigInt), S: BigInt(e.sig.S) };
        if (String(Identity.generateCommitment(pk)) !== e.commitment || !Identity.verifySignature(field(R.id, 'open-name', e.name), sig, pk)) return 'bad_proof';
      } catch { return 'bad_proof'; }
      const got = [];
      for (const p of e.confirms || []) { const bad = await this.good(p, field('name', e.name), scopes.who(R.id, e.commitment), { reuse: true }); if (bad) return bad; got.push(String(BigInt(p.nullifier))); }
      if (got.sort().join() !== (this.vouchers.get(e.commitment) || ['none']).join()) return 'not_confirmed'; // must be the very people who met them
      this.open.push({ name: e.name, commitment: e.commitment });
      return null;
    }
    if (e?.t === 'roster') {
      if (this.roster) return 'already_used';
      if (!checkSig(R.founderSign, e.sig, rosterText(R.id, e))) return 'forged';
      this.roster = { k: e.k, trustees: e.trustees, namesGoal: e.namesGoal };
      return null;
    }
    if (e?.t === 'card') {
      if (!this.goalMet()) return 'too_early'; // no phone accepts a name before the goal, whatever the mailbox says
      if (!this.roster) return 'no_committee';
      const bad = await this.good(e.proof, field(C.canonicalJson(e.sealed)), scopes.card(R.id), { crowd: crowdFor(R) }); if (bad) return bad;
      spend(e.proof); this.cards.push(e.sealed);
      return null;
    }
    if (e?.t === 'notice') {
      if (!this.roster) return 'forged';
      const text = noticeText(R.id, e), ok = new Set();
      for (const s of e.sigs || []) { const t = this.roster.trustees.find((x) => x.index === s.index); if (t && checkSig(t.signPublicKey, s.sig, text)) ok.add(s.index); }
      if (ok.size < this.roster.k) return 'forged';
      if (this.notices.some((n) => n.no >= e.no)) return 'already_used';
      this.notices.push({ no: e.no, text: e.text });
      return null;
    }
    return 'unknown';
  }
}

// ---------- the mailbox (the server's whole job): hold sealed things, mix them, hand them out late ----------
export class Mailbox {
  constructor(room) { this.room = room; this.out = []; this.waiting = []; this.cards = []; this.yesSeen = 0; }
  post(e) {
    if (e.t === 'yes') { this.waiting.push(e); this.yesSeen++; }
    else if (e.t === 'card') this.cards.push(e);
    else this.out.push(e);
  }
  // Once a day. In a small workplace the yeses are held back until the goal is met, so nobody can watch the number move.
  daily(random = secureShuffle) {
    if (!this.waiting.length || (this.room.hideCount && this.yesSeen < this.room.goal)) return [];
    const batch = random(this.waiting); this.waiting = []; this.out.push(...batch); return batch;
  }
  openCards(namesGoal) { if (this.cards.length < namesGoal) return { refused: true, have: this.cards.length, need: namesGoal }; return { cards: secureShuffle(this.cards).map((c) => c.sealed) }; }
  dump() { return { room: this.room, posted: this.out, waiting: this.waiting, cards: this.cards }; }
}
export function secureShuffle(a) { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = C.randomBelow(i + 1); [r[i], r[j]] = [r[j], r[i]]; } return r; }

// k of the committee, together, in one place. Fewer than k shares open nothing.
export async function openCards(room, sealed, trusteeKeys) {
  const out = [];
  for (const s of sealed) {
    const shares = trusteeKeys.map((t) => C.openShare(s.sealedShares.find((x) => x.trusteeIndex === t.index).sealed, t.keys.boxPublicKey, t.keys.boxSecretKey));
    out.push(await C.decryptCard({ campaignId: room.id, templateVersion: s.templateVersion, ciphertext: s.ciphertext, nonce: s.nonce }, shares));
  }
  return out;
}

// Colorado's second vote (C.R.S. 8-3-108): a majority of everyone eligible, or three-quarters of those who vote, whichever is greater.
export const secondVoteNeeds = (eligible, voting) => Math.max(Math.floor(eligible / 2) + 1, Math.ceil(voting * 0.75));
