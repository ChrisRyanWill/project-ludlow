// Two phones passing everything by camera: the honest run, and what a crooked phone or a stranger with a camera could try.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../app/src/room.js';
import { pack, unpack, slim, fill, frames, Collector, PIECE } from '../app/src/carry.js';
import { Host, Guest, KIND } from '../app/src/pair.js';
const { C } = R; const T0 = 1e12; let host, guest, ticket, answer, welcome;
before(async () => {
  await C.ready; R.setArtifacts({ wasm: new Uint8Array(fs.readFileSync('zk/semaphore-6.wasm')), zkey: new Uint8Array(fs.readFileSync('zk/semaphore-6.zkey')) });
  host = await Host.create(); guest = new Guest(); ticket = host.newTicket(T0); answer = guest.takeTicket(ticket);
});
const over = (kind, data) => { const c = new Collector(kind); let r; for (const f of R.secureShuffle(frames(kind, data))) r = c.add(f); return r.data; }; // through the pictures, in any order
const code = async (fn) => { try { await fn(); return null; } catch (e) { return e.message; } };

test('bytes in, the same bytes out, and nonsense is refused', () => {
  const v = { t: 'x', index: 7, week: 4294967295, hideCount: false, met: true, entry: null, sealMode: 'ñ hello', salt: C.newToken(), commitment: '19005108032342975442425131342409', entries: [[], '12', '0123456789012345678901234', 'AAAA', 'not_base64_at_all!!'] };
  assert.deepEqual(unpack(pack(v)), v); assert.throws(() => pack({ surprise: 1 }), /unknown_field/);
  const u = pack(v); for (let i = 0; i < u.length; i++) assert.throws(() => unpack(u.slice(0, i)), /bad_code/); assert.throws(() => unpack(Uint8Array.from([...u, 0])), /bad_code/);
  for (let i = 0; i < 4000; i++) { try { unpack(C.randomBytes(1 + C.randomBelow(80))); } catch (e) { assert.equal(e.message, 'bad_code'); } }
});
test('pictures: any order, repeats, another message in between, misreads, and the wrong step', () => {
  const a = C.randomBytes(PIECE * 3 + 7), b = C.randomBytes(PIECE * 2), fa = frames('W', a), fb = frames('W', b), c = new Collector('W');
  assert.equal(fa.length, 4); c.add(fa[2]); c.add(fa[2]); assert.deepEqual(c.add(fa[0]), { have: 2, total: 4 });
  c.add(fb[1]); assert.deepEqual([...c.add(fb[0]).data], [...b]); // the other phone moved on
  c.add(fa[3]); c.add(fa[1]); c.add(fa[0]); const broken = Uint8Array.from(fa[2]); broken[50] ^= 1; assert.equal(c.add(broken).data, undefined); // caught by the fingerprint
  for (const f of fa) c.add(f); assert.deepEqual([...c.add(fa[0]).data], [...a]);
  assert.deepEqual(new Collector('W').add(frames('T', a)[0]), { wrong: 'T' }); assert.equal(c.add(new TextEncoder().encode('https://example.com/pay')), null);
  assert.ok(frames('W', new Uint8Array(PIECE * 64)).length === 64); assert.throws(() => frames('W', new Uint8Array(PIECE * 65)), /too_big/);
});
test('both phones show the same words, and a stranger or a swapped key shows different ones', async () => {
  assert.equal(await code(() => host.takeAnswer(answer, T0 + 61_000)), 'ticket_expired');
  const boss = new Guest(); boss.takeTicket(ticket); assert.notDeepEqual(boss.words, guest.words);
  const swapped = unpack(answer); swapped.answer.boxPublicKey = C.newKeypairs().boxPublicKey; const h = Object.assign(Object.create(Host.prototype), host, { used: new Set() });
  assert.notDeepEqual(h.takeAnswer(pack(swapped), T0 + 1000), guest.words); // somebody changed Theo's key on the way
  assert.equal(await code(() => { const x = Object.assign(Object.create(Host.prototype), host, { used: new Set() }); x.answer = null; return x.welcome(); }), 'not_in_person');
  assert.deepEqual(host.takeAnswer(over(KIND.answer, answer), T0 + 30_000), guest.words);
  assert.equal(await code(() => host.takeAnswer(answer, T0 + 31_000)), 'ticket_used');
});
test('the newcomer checks the whole room himself', async () => {
  welcome = await host.welcome(); assert.equal(host.phone.members.length, 5);
  const stranger = new Guest(); stranger.takeTicket(ticket); assert.equal(await code(() => stranger.takeWelcome(welcome)), 'not_in_room'); // photographed the welcome
  const v = unpack(welcome); v.entries[1].vouches[0].who.points[0] = v.entries[0].vouches[0].who.points[0]; assert.equal(await code(() => guest.takeWelcome(pack(v))), 'bad_proof');
  const w = unpack(welcome); w.entries = w.entries.filter((e) => e.t !== 'roster'); assert.equal(await code(() => guest.takeWelcome(pack(w))), 'forged');
  await guest.takeWelcome(over(KIND.welcome, welcome)); assert.deepEqual(guest.phone.members, host.phone.members);
});
test('yes and "not now" look the same from outside', async () => {
  const no = await guest.reply(false), yes = await guest.reply(true); assert.equal(no.length, yes.length); assert.equal(frames('Y', no).length, frames('Y', yes).length);
  const boss = C.newKeypairs(); assert.throws(() => C.boxOpen(C.b64(yes), boss.boxPublicKey, boss.boxSecretKey)); // a photo of it opens for nobody else
  host.sayYes(true); host.takeReply(over(KIND.reply, yes));
});
test('the goal is checked on both phones, and a yes cannot be quietly dropped', async () => {
  const out = await host.results(); assert.equal(host.phone.goalMet(), true);
  const v = unpack(out), at = v.entries.findIndex((e) => String(BigInt(e.nullifier || e.proof.nullifier)) === guest.mine), g = Object.assign(Object.create(Guest.prototype), guest, { phone: Object.assign(Object.create(R.Phone.prototype), guest.phone, { used: new Map(guest.phone.used), yes: new Map() }) });
  assert.equal(await code(() => g.takeResults(pack({ entries: v.entries.filter((_, i) => i !== at) }))), 'yes_missing');
  assert.equal(await guest.takeResults(over(KIND.results, out)), true); assert.equal(guest.phone.yesCount(), 5);
});
test('names open only with both phones\' keys, and only once enough have signed', async () => {
  const no = await guest.name(null), yes = await guest.name('Theo Marsh'); assert.equal(no.length, yes.length);
  await host.sign('Rosa Delgado'); await host.takeName(over(KIND.name, yes)); const { have, data } = await host.cards(); assert.equal(have, 4);
  assert.ok(!Buffer.from(data).toString('latin1').match(/Theo|Rosa|Imani|Priya/));
  assert.equal(await guest.takeCards(over(KIND.cards, data)), 4); const key = guest.turnKey();
  assert.deepEqual((await host.openWith(over(KIND.key, key))).sort(), ['Imani Cole', 'Priya Nair', 'Rosa Delgado', 'Theo Marsh']);
  const v = unpack(key); assert.equal(await code(() => host.openWith(pack({ shares: v.shares.slice(1) }))), 'bad_code');
  assert.equal(await code(() => host.openWith(pack({ shares: [...v.shares].reverse() }))), 'unlock_failed');
});
test('nobody says yes: nothing leaves the mailbox, and too few names stay locked', async () => {
  const h = await Host.create(), g = new Guest(), a = g.takeTicket(h.newTicket(T0)); h.takeAnswer(a, T0); await g.takeWelcome(await h.welcome());
  h.sayYes(false); h.takeReply(await g.reply(false)); const out = await h.results(); assert.deepEqual(unpack(out).entries, []); assert.equal(await g.takeResults(out), false);
  assert.equal(await code(() => h.addCard(h.bots[0], 'Imani Cole')), 'too_early');
});
