// Every attack in the threat model that code can stop, played against the real protocol. Made-up people only.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../app/src/room.js';
import { Group } from '@semaphore-protocol/group';
import { generateProof } from '@semaphore-protocol/proof';
const { C, Identity, Phone, Mailbox } = R;
const art = { wasm: new Uint8Array(fs.readFileSync('zk/semaphore-6.wasm')), zkey: new Uint8Array(fs.readFileSync('zk/semaphore-6.zkey')) };
let room, fk, ids, phone, mail, keys;
const join = async (ph, commitment, whos, slots, week = 0) => R.joinEntry(commitment, await Promise.all(whos.map((id, i) => R.makeVouch({ room, phone: ph, identity: id, commitment, week, slot: slots[i] }))));
const clone = (p) => Object.assign(Object.create(Phone.prototype), p, { members: [...p.members], roots: new Map(p.roots), used: new Map(p.used), yes: new Map([...p.yes].map(([k, v]) => [k, new Set(v)])), open: [...p.open], cards: [...p.cards], notices: [...p.notices], vouchers: new Map(p.vouchers) });
before(async () => {
  await C.ready; R.setArtifacts(art);
  ids = Array.from({ length: 6 }, () => new Identity()); fk = C.newKeypairs(); keys = [fk, C.newKeypairs(), C.newKeypairs()];
  room = R.startRoom({ founder: ids[0], founderKeys: fk, headcount: 6, goal: 4, hideCount: true });
  phone = new Phone(room); mail = new Mailbox(room);
  // 0 starts; 1 and 2 come in on one vouch each; 3 and 4 need two.
  for (const e of [[1, [0], [0]], [2, [1], [0]], [3, [0, 1], [1, 1]], [4, [2, 3], [0, 0]]]) assert.equal(await phone.apply(await join(phone, ids[e[0]].commitment, e[1].map((x) => ids[x]), e[2])), null);
  assert.equal(await phone.apply(R.makeRoster(room, fk, { k: 2, trustees: keys.map((k, i) => ({ index: i + 1, boxPublicKey: k.boxPublicKey, signPublicKey: k.signPublicKey })), namesGoal: 3 })), null);
});

test('a quiet yes counts once, and says nothing about who', async () => {
  const p = clone(phone), e = await R.makeYes({ room, phone: p, identity: ids[2] });
  assert.equal(await p.apply(e), null); assert.equal(p.yesCount(), 1);
  assert.equal(await p.apply(e), 'already_used');
  assert.equal(await p.apply(await R.makeYes({ room, phone: p, identity: ids[2] })), 'already_used');
  assert.equal(p.yesCount(), 1);
  const text = JSON.stringify(e); for (const id of ids) assert.ok(!text.includes(String(id.commitment)));
});
test('the same yes written another way is still the same yes', async () => {
  const p = clone(phone), e = await R.makeYes({ room, phone: p, identity: ids[1] }); assert.equal(await p.apply(e), null);
  const P = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
  for (const n of ['0' + e.proof.nullifier, '0x' + BigInt(e.proof.nullifier).toString(16), String(BigInt(e.proof.nullifier) + P)]) assert.notEqual(await p.apply({ ...e, proof: { ...e.proof, nullifier: n } }), null);
  assert.equal(p.yesCount(), 1);
});
test('an outsider cannot say yes, even with a room of their own', async () => {
  const p = clone(phone), boss = new Identity(), fake = new Group([...p.members.map(BigInt), boss.commitment]);
  assert.equal(await p.apply(await R.makeYes({ room, phone: { group: () => fake }, identity: boss })), 'not_in_room');
  const e = await R.makeYes({ room, phone: { group: () => fake }, identity: boss }); e.proof.merkleTreeRoot = String(p.group().root);
  assert.equal(await p.apply(e), 'bad_proof');
});
test('a yes cannot be turned into anything else, or moved to another room or round', async () => {
  const p = clone(phone), e = await R.makeYes({ room, phone: p, identity: ids[3] });
  const other = { ...room, id: 'f'.repeat(64) };
  assert.equal(await p.apply({ ...e, proof: { ...e.proof, message: '1' } }), 'altered');
  assert.equal(await p.apply({ t: 'card', sealed: {}, proof: e.proof }), 'too_early');
  assert.equal(await p.apply(await R.makeYes({ room: other, phone: p, identity: ids[3] })), 'wrong_purpose');
  assert.equal(await p.apply(await R.makeYes({ room, phone: p, identity: ids[3], round: 2 })), 'stale');
  assert.equal(await p.apply({ ...(await R.makeYes({ room, phone: p, identity: ids[3], round: 2 })), round: 1 }), 'wrong_purpose');
});
test('one mole cannot bring in a fake coworker alone, by any trick', async () => {
  const p = clone(phone), fake = new Identity().commitment, mole = ids[4];
  assert.equal(await p.apply(await join(p, fake, [mole], [0])), 'needs_two_people');
  assert.equal(await p.apply(await join(p, fake, [mole, mole], [0, 1])), 'needs_two_people');
  const v = await R.makeVouch({ room, phone: p, identity: mole, commitment: fake, week: 0, slot: 0 });
  assert.equal(await p.apply(R.joinEntry(fake, [v, v])), 'needs_two_people');
  assert.equal(await p.apply(await join(p, fake, [mole, new Identity()], [0, 0]).catch(() => ({ t: 'join', commitment: String(fake), vouches: [v, { ...v, who: { ...v.who, nullifier: '5' }, use: { ...v.use, nullifier: '6' } }] }))), 'bad_proof');
});
test('two moles together are limited to three people a week, and cannot borrow slots from another week', async () => {
  const p = clone(phone); p.week = 0; const [a, b] = [ids[2], ids[4]];
  const f = () => new Identity().commitment;
  assert.equal(await p.apply(await join(p, f(), [a, b], [1, 0])), null);  // it works: two insiders CAN add a stranger
  assert.equal(await p.apply(await join(p, f(), [a, b], [2, 1])), null);
  assert.equal(await p.apply(await join(p, f(), [a, b], [0, 2])), 'no_slots_left'); // a's three are gone (one was spent honestly)
  assert.equal(await p.apply(await join(p, f(), [a, b], [3, 2])), 'no_slots_left');
  assert.equal(await p.apply(await join(p, f(), [a, b], [0, 0], 1)), 'no_slots_left'); // next week has not come
  p.week = 1; assert.equal(await p.apply(await join(p, f(), [a, b], [0, 0], 1)), null);
});
test('a vouch for one person cannot be used for another', async () => {
  const p = clone(phone), e = await join(p, ids[5].commitment, [ids[1], ids[3]], [2, 1]);
  assert.equal(await p.apply({ ...e, commitment: String(new Identity().commitment) }), 'wrong_purpose');
});
test('a photographed invitation is no good: late, reused, for someone else, or not face to face', async () => {
  const t0 = 1e12, t = R.newTicket(room, t0), ok = { wordsMatch: true, sawInPerson: true }, me = new Identity(), boss = new Identity();
  const mine = R.answerTicket(t, me), his = R.answerTicket(t, boss);
  assert.equal(R.checkAnswer(t, mine, t0 + 5000, new Set(), ok), null);
  assert.equal(R.checkAnswer(t, his, t0 + 61_000, new Set(), ok), 'ticket_expired');
  assert.equal(R.checkAnswer(t, his, t0 + 5000, new Set([t.nonce]), ok), 'ticket_used');
  assert.equal(R.checkAnswer(t, { ...his, nonce: 'x' }, t0 + 5000, new Set(), ok), 'wrong_ticket');
  assert.equal(R.checkAnswer(t, his, t0 + 5000, new Set(), { wordsMatch: true, sawInPerson: false }), 'not_in_person');
  assert.notDeepEqual(R.matchWords(t, mine), R.matchWords(t, his)); // the words on the two phones would differ
  assert.ok(!JSON.stringify(t).match(/employer|union|name/i)); // the picture itself says nothing about where or who
});
test('nobody can put a coworker\'s name up for them', async () => {
  const p = clone(phone), mole = ids[4], victim = ids[3];
  const by = async (names, whos, c) => Promise.all(whos.map((w) => R.confirmName({ room, phone: p, identity: w, commitment: c, name: names })));
  const real = R.makeOpenName({ room, identity: victim, name: 'Priya', confirms: await by('Priya', [ids[0], ids[1]], victim.commitment) });
  assert.equal(await p.apply({ ...real, name: 'Someone Else' }), 'bad_proof');
  assert.equal(await p.apply(R.makeOpenName({ room, identity: mole, name: 'Priya', confirms: await by('Priya', [mole, ids[1]], mole.commitment) })), 'not_confirmed');
  assert.equal(await p.apply(R.makeOpenName({ room, identity: mole, name: 'Priya', confirms: [] })), 'not_confirmed');
  assert.equal(await p.apply(R.makeOpenName({ room, identity: ids[0], name: 'Rosa', confirms: [] })), 'founder_stays_quiet');
  assert.equal(await p.apply(real), null); assert.equal(p.open[0].name, 'Priya');
});
const toGoal = async (p, n = 4) => { for (let i = 0; i < n; i++) assert.equal(await p.apply(await R.makeYes({ room, phone: p, identity: ids[i] })), null); };
const card = (p, i, name) => R.makeCard({ room, phone: p, identity: ids[i], payload: { name, signed: name } });
test('no phone takes a name before the goal, whoever asks', async () => {
  const p = clone(phone); await toGoal(p, 3); const e = await card(p, 1, 'Theo');
  assert.equal(p.goalMet(), false); assert.equal(await p.apply(e), 'too_early');
  assert.equal(await p.apply(await R.makeYes({ room, phone: p, identity: ids[3] })), null); assert.equal(await p.apply(e), null);
});
test('names stay sealed until enough are in, then need two of the three key holders', async () => {
  const p = clone(phone), m = new Mailbox(room); await toGoal(p);
  for (const [i, n] of [[1, 'Theo'], [2, 'Imani']]) { const e = await card(p, i, n); assert.equal(await p.apply(e), null); m.post(e); }
  assert.deepEqual(m.openCards(3), { refused: true, have: 2, need: 3 });
  const e = await card(p, 3, 'Priya'); await p.apply(e); m.post(e);
  const { cards } = m.openCards(3), T = keys.map((k, i) => ({ index: i + 1, keys: k }));
  assert.deepEqual((await R.openCards(room, cards, [T[0], T[2]])).map((c) => c.name).sort(), ['Imani', 'Priya', 'Theo']);
  await assert.rejects(R.openCards(room, cards, [T[1]])); await assert.rejects(R.openCards(room, cards, [T[1], T[1]]));
  assert.ok(!JSON.stringify(m.dump()).match(/Theo|Imani|Priya/));
});
test('a sealed card cannot be swapped, and one person cannot sign twice', async () => {
  const p = clone(phone); await toGoal(p); const e = await card(p, 1, 'Theo'), x = await card(p, 2, 'Fake');
  assert.equal(await p.apply({ ...e, sealed: x.sealed }), 'altered');
  assert.equal(await p.apply(e), null); assert.equal(await p.apply(await card(p, 1, 'Theo again')), 'already_used');
});
test('a fake message from "the committee" is refused', async () => {
  const p = clone(phone), T = keys.map((k, i) => ({ index: i + 1, keys: k })), boss = C.newKeypairs();
  assert.equal(await p.apply(R.makeNotice(room, 1, 'Everyone send your names here', [{ index: 1, keys: boss }, { index: 2, keys: boss }])), 'forged');
  assert.equal(await p.apply(R.makeNotice(room, 1, 'One key holder alone', [T[0]])), 'forged');
  assert.equal(await p.apply(R.makeNotice(room, 1, 'Same one twice', [T[0], T[0]])), 'forged');
  const good = R.makeNotice(room, 1, 'Meet Thursday', [T[0], T[1]]);
  assert.equal(await p.apply({ ...good, text: 'Meet Friday' }), 'forged');
  assert.equal(await p.apply(good), null); assert.equal(await p.apply(good), 'already_used');
});
test('the mailbox cannot slip in its own keys or change the rules', async () => {
  const p = new Phone(room), evil = C.newKeypairs();
  const swapped = { t: 'roster', k: 2, namesGoal: 3, trustees: [1, 2, 3].map((index) => ({ index, boxPublicKey: evil.boxPublicKey, signPublicKey: evil.signPublicKey })) };
  assert.equal(await p.apply({ ...swapped, sig: 'AAAA' }), 'forged');
  assert.equal(await p.apply({ ...R.makeRoster(room, evil, swapped) }), 'forged');
  assert.throws(() => new Phone({ ...room, goal: 1 }), /room_altered/); assert.throws(() => new Phone({ ...room, hideCount: false }), /room_altered/);
});
test('small workplace: the mailbox gives out nothing until the goal, then everything at once and mixed', async () => {
  const m = new Mailbox(room); for (let i = 0; i < 3; i++) m.post({ t: 'yes', i }); assert.deepEqual(m.daily(), []);
  m.post({ t: 'yes', i: 3 }); assert.deepEqual(m.daily().map((e) => e.i).sort(), [0, 1, 2, 3]);
});
test('a stolen mailbox holds no name, employer, or who-invited-whom', async () => {
  const m = new Mailbox(room), p = clone(phone); for (let i = 0; i < 4; i++) m.post(await R.makeYes({ room, phone: p, identity: ids[i] }));
  m.post(await join(p, ids[5].commitment, [ids[1], ids[3]], [2, 1]));
  const d = JSON.stringify(m.dump()); assert.ok(!d.match(/employer|email|phone|name"/i));
  for (const e of m.dump().posted) for (const v of e.vouches) for (const id of [ids[1], ids[3]]) assert.ok(!JSON.stringify(v).includes(String(id.commitment)));
});
test('Colorado second vote: the bar is the greater of the two tests', () => {
  assert.equal(R.secondVoteNeeds(5, 5), 4); assert.equal(R.secondVoteNeeds(5, 3), 3); assert.equal(R.secondVoteNeeds(1200, 1200), 900); assert.equal(R.secondVoteNeeds(1200, 700), 601); assert.equal(R.secondVoteNeeds(1200, 1000), 750);
});

test('old yeses expire: a new round starts at zero, and the same person can renew once', async () => {
  const p = clone(phone), old = await R.makeYes({ room, phone: p, identity: ids[1] }); assert.equal(await p.apply(old), null);
  for (const i of [0, 2, 3]) await p.apply(await R.makeYes({ room, phone: p, identity: ids[i] })); assert.equal(p.goalMet(), true);
  p.newRound(2); assert.equal(p.yesCount(), 0); assert.equal(p.goalMet(), false); assert.equal(await p.apply(old), 'stale');
  assert.equal(await p.apply(await R.makeYes({ room, phone: p, identity: ids[1], round: 2 })), null); assert.equal(await p.apply(await R.makeYes({ room, phone: p, identity: ids[1], round: 2 })), 'already_used');
  assert.equal(p.yesCount(), 1); assert.throws(() => p.newRound(1));
});
test('the mole\'s phone holds nothing that tells one person\'s yes from another\'s', async () => {
  const a = await R.makeYes({ room, phone, identity: ids[2] }), b = await R.makeYes({ room, phone, identity: ids[3] });
  const publicPart = ({ proof: { points, nullifier, ...rest }, ...e }) => JSON.stringify({ ...e, rest }); // everything except the random-looking proof itself
  assert.equal(publicPart(a), publicPart(b)); assert.notEqual(a.proof.nullifier, b.proof.nullifier);
  for (const e of [a, b]) for (const id of ids) for (const v of [id.commitment, ...id.publicKey]) assert.ok(!JSON.stringify(e).includes(String(v)));
  const again = await R.makeYes({ room, phone, identity: ids[2] }); assert.notDeepEqual(again.proof.points, a.proof.points); // fresh every time
});
test('a yes from when the room was tiny is refused, because it would point at the few people who were in', async () => {
  const early = new Phone(room); // the founder, alone: a proof made now can only be the founder's
  await assert.rejects(R.makeYes({ room, phone: early, identity: ids[0] }), /too_few_to_hide/);
  const alone = await R.makeYes({ room, phone: { group: () => early.group() }, identity: ids[0] }); // a careless or tampered phone makes one anyway
  assert.equal(String(alone.proof.merkleTreeRoot), String(early.group().root)); // this is what would give the founder away
  const p = clone(phone); assert.equal(await p.apply(alone), 'too_few_to_hide'); assert.equal(p.yesCount(), 0);
  await toGoal(p); const named = await R.makeCard({ room, phone: { group: () => early.group(), roster: p.roster }, identity: ids[0], payload: { name: 'x', signed: 'x' } });
  assert.equal(await p.apply(named), 'too_few_to_hide');
  assert.equal(R.crowdFor({ goal: 4 }), 4); assert.equal(R.crowdFor({ goal: 700 }), R.MAX_CROWD);
});
