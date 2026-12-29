// The two-phone test, without any screens. Rosa's phone starts the room and Theo's joins it; they pass everything as square codes.
// Imani, Priya and Kyle are pretend and live on Rosa's phone, so there are enough people in the room to hide among.
// Rosa's phone also does the mailbox's job here. That is the one thing this test can't show: a real mailbox would sit between the phones,
// so here Rosa's phone (not its screen) could tell what Theo answered.
import * as R from './room.js';
import { pack, unpack, slim, fill } from './carry.js';
const { C, Identity, Phone, Mailbox } = R;
export const NAMES_GOAL = 3, K = 2;
export const KIND = { ticket: 'T', answer: 'A', welcome: 'W', reply: 'Y', results: 'R', name: 'N', cards: 'C', key: 'K' };
const fail = (why) => { throw new Error(why); };
const need = (why) => { if (why) fail(why); };
const pub = (index, k) => ({ index, boxPublicKey: k.boxPublicKey, signPublicKey: k.signPublicKey });
const nullifier = (e) => String(BigInt(e.proof.nullifier));

// An answer is locked to the mailbox and always the same length, so a picture of it can't tell a yes from a "not now".
const LOCKED = { reply: 700, name: 1500 };
const lock = (box, size, entry) => {
  const v = pack({ entry: entry && slim(entry) }), u = new Uint8Array(size); if (v.length + 2 > size) fail('too_big');
  u[0] = v.length >> 8; u[1] = v.length & 255; u.set(v, 2); return C.unb64(C.boxSeal(box, u)); // the rest stays zero, and the lock hides where it starts
};
const unlock = (keys, room, data) => { let v; try { const u = C.boxOpen(C.b64(data), keys.boxPublicKey, keys.boxSecretKey); v = unpack(u.subarray(2, 2 + u[0] * 256 + u[1])); } catch { fail('bad_code'); } return v?.entry && fill(room, v.entry); };
const read = (data, ...fields) => { const v = unpack(data); if (!v || typeof v !== 'object' || fields.some((f) => !(f in v))) fail('bad_code'); return v; };

export class Host {
  static async create(onStep = () => {}) {
    const h = new Host(); h.id = new Identity(); h.bots = [0, 1, 2].map(() => new Identity()); h.keys = C.newKeypairs(); h.botKeys = C.newKeypairs();
    h.room = R.startRoom({ founder: h.id, founderKeys: h.keys, headcount: 5, goal: 4, hideCount: true });
    h.phone = new Phone(h.room); h.mail = new Mailbox(h.room); h.log = []; h.used = new Set(); h.said = null; h.signed = null;
    const [imani, priya, kyle] = h.bots; let n = 0;
    for (const [who, by] of [[imani, [[h.id, 0]]], [priya, [[imani, 0]]], [kyle, [[imani, 1], [priya, 0]]]]) { await h.letIn(who.commitment, by); await onStep(++n / 3); }
    return h;
  }
  async letIn(commitment, by) {
    const vouches = []; for (const [identity, slot] of by) vouches.push(await R.makeVouch({ room: this.room, phone: this.phone, identity, commitment, week: 0, slot }));
    const e = R.joinEntry(commitment, vouches); need(await this.phone.apply(e)); this.log.push(e);
  }
  newTicket(now) { this.ticket = R.newTicket(this.room, now); this.answer = null; const { id, ...room } = this.room; return pack({ room, nonce: this.ticket.nonce }); }
  // The minute runs until the answer reaches this phone; after that the two people can take their time over the words.
  takeAnswer(data, now) {
    const a = read(data, 'answer').answer, why = R.checkAnswer(this.ticket, a || {}, now, this.used, { wordsMatch: true, sawInPerson: true }); need(why);
    if (!/^\d{10,80}$/.test(a.commitment) || [a.boxPublicKey, a.signPublicKey].some((x) => typeof x !== 'string' || C.unb64(x).length !== 32)) fail('bad_code');
    this.used.add(this.ticket.nonce); this.answer = a; this.words = R.matchWords(this.ticket, a); return this.words;
  }
  dropAnswer() { this.answer = null; this.words = null; }
  // Theo is the fourth to join, so two people have to have met him: Rosa, and (pretend) Priya.
  async welcome() {
    if (!this.answer) fail('not_in_person');
    await this.letIn(this.answer.commitment, [[this.id, 1], [this.bots[1], 1]]);
    const roster = R.makeRoster(this.room, this.keys, { k: K, namesGoal: NAMES_GOAL, trustees: [pub(1, this.keys), pub(2, this.answer), pub(3, this.botKeys)] });
    need(await this.phone.apply(roster)); this.log.push(roster);
    return pack({ entries: this.log.map(slim) });
  }
  sayYes(yes) { this.said = yes; }
  takeReply(data) { const e = unlock(this.keys, this.room, data); if (e && e.t !== 'yes') fail('bad_code'); this.theirs = e; }
  async results(onStep = () => {}) {
    if (this.theirs) this.mail.post(this.theirs);
    const mine = this.said ? [this.id, ...this.bots] : this.bots; let n = 0;
    for (const identity of R.secureShuffle(mine)) { this.mail.post(await R.makeYes({ room: this.room, phone: this.phone, identity })); await onStep(++n / (mine.length + 1)); }
    this.out = this.mail.daily(); for (const e of this.out) need(await this.phone.apply(e));
    return pack({ entries: this.out.map(slim) });
  }
  async sign(name) { if (name) await this.addCard(this.id, name); this.signed = !!name; }
  async addCard(identity, name) { const e = await R.makeCard({ room: this.room, phone: this.phone, identity, payload: { name, signed: name } }); need(await this.phone.apply(e)); this.mail.post(e); }
  async takeName(data) { const e = unlock(this.keys, this.room, data); if (e && e.t !== 'card') fail('bad_code'); if (e) { need(await this.phone.apply(e)); this.mail.post(e); } }
  // Two of the pretend coworkers sign too. The names stay locked unless enough people signed.
  async cards(onStep = () => {}) {
    await this.addCard(this.bots[0], 'Imani Cole'); await onStep(.5); await this.addCard(this.bots[1], 'Priya Nair');
    const r = this.mail.openCards(NAMES_GOAL); if (r.refused) return { have: r.have, data: pack({ met: false, entries: [] }) };
    this.pile = R.secureShuffle(this.mail.cards); return { have: this.pile.length, data: pack({ met: true, entries: this.pile.map(slim) }) };
  }
  async openWith(data) {
    const { shares } = read(data, 'shares'); if (!Array.isArray(shares) || shares.length !== this.pile.length) fail('bad_code');
    const names = [];
    for (const [i, e] of this.pile.entries()) {
      const mine = C.openShare(e.sealed.sealedShares.find((x) => x.trusteeIndex === 1).sealed, this.keys.boxPublicKey, this.keys.boxSecretKey); let theirs; try { theirs = C.boxOpen(shares[i], this.keys.boxPublicKey, this.keys.boxSecretKey); } catch { fail('bad_code'); }
      names.push((await C.decryptCard({ campaignId: this.room.id, templateVersion: e.sealed.templateVersion, ciphertext: e.sealed.ciphertext, nonce: e.sealed.nonce }, [mine, theirs])).name);
    }
    return names;
  }
}

export class Guest {
  constructor() { this.id = new Identity(); this.keys = C.newKeypairs(); this.said = null; this.signed = null; }
  takeTicket(data) {
    const { room, nonce } = read(data, 'room', 'nonce'); if (!room || typeof nonce !== 'string') fail('bad_code');
    this.room = { ...room, id: C.sha256Hex(C.canonicalJson(room)) }; this.phone = new Phone(this.room); // from here on the rules can't change without this phone noticing
    const ticket = { roomId: this.room.id, nonce }, answer = R.answerTicket(ticket, this.id, this.keys);
    this.words = R.matchWords(ticket, answer); return pack({ answer });
  }
  async takeEntries(data, allowed, onStep = () => {}) {
    const { entries } = read(data, 'entries'); if (!Array.isArray(entries) || entries.length > 16) fail('bad_code'); const out = [];
    for (const [i, x] of entries.entries()) { if (!x || !allowed.includes(x.t)) fail('bad_code'); const e = fill(this.room, x); need(await this.phone.apply(e)); out.push(e); await onStep((i + 1) / entries.length); }
    return out;
  }
  async takeWelcome(data, onStep) {
    const fresh = this.phone; this.phone = new Phone(this.room); // a second try starts clean
    try {
      await this.takeEntries(data, ['join', 'roster'], onStep);
      if (!this.phone.members.includes(String(this.id.commitment))) fail('not_in_room');
      if (!this.phone.roster?.trustees.some((t) => t.boxPublicKey === this.keys.boxPublicKey && t.signPublicKey === this.keys.signPublicKey)) fail('forged');
    } catch (e) { this.phone = fresh; throw e; }
  }
  box() { return this.phone.roster.trustees.find((t) => t.index === 1).boxPublicKey; }
  // The proof is made either way, so "not now" takes as long as "yes".
  async reply(yes) { const e = await R.makeYes({ room: this.room, phone: this.phone, identity: this.id }); this.said = yes; this.mine = yes ? nullifier(e) : null; return lock(this.box(), LOCKED.reply, yes ? e : null); }
  async takeResults(data, onStep) {
    const seen = await this.takeEntries(data, ['yes'], onStep);
    this.found = this.mine ? seen.some((e) => nullifier(e) === this.mine) : null; if (seen.length && this.found === false) fail('yes_missing'); // my own yes must be in the pile
    return this.phone.goalMet();
  }
  async name(name) { const e = await R.makeCard({ room: this.room, phone: this.phone, identity: this.id, payload: { name: name || '', signed: name || '' } }); this.signed = !!name; this.myCard = name ? nullifier(e) : null; return lock(this.box(), LOCKED.name, name ? e : null); }
  async takeCards(data, onStep) {
    if (!read(data, 'met').met) return 0; const pile = await this.takeEntries(data, ['card'], onStep); if (this.myCard && !pile.some((e) => nullifier(e) === this.myCard)) fail('card_missing');
    if (pile.length < this.phone.roster.namesGoal) fail('too_early'); this.pile = pile; return pile.length; // this phone won't turn its key for fewer than agreed
  }
  // This phone's half of each lock, readable only by Rosa's phone.
  turnKey() { const me = this.phone.roster.trustees.find((t) => t.boxPublicKey === this.keys.boxPublicKey).index; return pack({ shares: this.pile.map((e) => C.boxSeal(this.box(), C.openShare(e.sealed.sealedShares.find((x) => x.trusteeIndex === me).sealed, this.keys.boxPublicKey, this.keys.boxSecretKey))) }); }
}
