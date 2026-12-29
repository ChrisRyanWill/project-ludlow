// Pre-plays the big made-up warehouse: 43 pretend phones join and answer with REAL proofs, so a real phone has real work to check.
// Pretend keys only. They ship inside the app, which is one reason this build can never be used for real organizing.
import fs from 'node:fs';
import * as R from '../app/src/room.js';
const { C, Identity, Phone } = R;
await C.ready;
R.setArtifacts({ wasm: new Uint8Array(fs.readFileSync('zk/semaphore-6.wasm')), zkey: new Uint8Array(fs.readFileSync('zk/semaphore-6.zkey')) });
const NAMES = 'Marcus Webb,Lucia Ortega,Dee Franklin,Tomas Reyes,Aisha Khan,Ben Oduya,Carla Mendez,Joel Pruitt,Nadia Petrov,Sam Whitehorse,Gloria Tran,Andre Bishop,Yesenia Cruz,Pete Larkin,Fatima Noor,Luis Aguilar,Hannah Boyle,Omar Farah,Tess Holloway,Miguel Santos,Keisha Grant,Ivan Horvat,Rosalind Page,Diego Luna,Mei Chen,Curtis Boone,Alma Vega,Trent Fisk,Leila Haddad,Cody Ames,Bianca Rossi,Hector Paz,Joy Adeyemi,Nate Sorensen,Paloma Rios,Ruth Ekberg,Vince Tully,Zainab Ali,Elias Stone,Marta Kowal,Drew Hatch,Ines Duarte,Gus Moreau'.split(',');
const people = Array.from({ length: 5 }, () => new Identity()), bots = NAMES.map(() => new Identity());
const keys = [0, 1, 2].map(() => C.newKeypairs());
const room = R.startRoom({ founder: people[0], founderKeys: keys[0], headcount: 48, goal: 29, hideCount: false });
const phone = new Phone(room), used = new Map(), all = [...people, ...bots];
const ok = async (e) => { const why = await phone.apply(e); if (why) throw new Error(why); return e; };
const vouch = async (id, commitment, week) => { const k = id.export() + week, slot = used.get(k) || 0; used.set(k, slot + 1); return R.makeVouch({ room, phone, identity: id, commitment, week, slot }); };
const joinBy = async (who, by, week) => ok(R.joinEntry(who.commitment, await Promise.all(by.map((b) => vouch(b, who.commitment, week)))));
const [rosa, theo, imani, priya, kyle] = people;
const first = [await joinBy(theo, [rosa], 0), await joinBy(imani, [theo], 0), await joinBy(priya, [rosa, theo], 0), await joinBy(kyle, [imani, priya], 0)];
const roster = await ok(R.makeRoster(room, keys[0], { k: 2, namesGoal: 25, trustees: keys.map((k, i) => ({ index: i + 1, boxPublicKey: k.boxPublicKey, signPublicKey: k.signPublicKey })) }));
const weeks = []; let b = 0, inRoom = 5; const yesBots = [];
for (const [week, joins, yeses] of [[1, 12, 6], [2, 16, 10], [3, 15, 11]]) {
  phone.week = week; const j = [], y = [];
  for (let i = 0; i < joins; i++, b++) {
    const free = all.slice(1, inRoom).filter((x) => (used.get(x.export() + week) || 0) < 3); // Rosa, who started it, is never used here
    const [p, q] = R.secureShuffle(free); j.push(await joinBy(bots[b], [p, q], week)); inRoom++;
  }
  for (const x of R.secureShuffle(bots.slice(0, b).filter((x) => !yesBots.includes(x))).slice(0, yeses)) { yesBots.push(x); y.push(await ok(await R.makeYes({ room, phone, identity: x }))); }
  weeks.push({ joins: j, yes: R.secureShuffle(y) }); console.log('week', week, inRoom, 'in room,', phone.yesCount(), 'yes');
}
const cards = [];
for (const x of R.secureShuffle(yesBots).slice(0, 22)) { const n = NAMES[bots.indexOf(x)]; cards.push(await R.makeCard({ room, phone, identity: x, payload: { name: n, signed: n } })); }
fs.mkdirSync('build', { recursive: true });
fs.writeFileSync('build/warehouse.json', JSON.stringify({ room, people: people.map((p) => p.export()), keys, first, roster, weeks, cards }));
console.log('pack', fs.statSync('build/warehouse.json').size); process.exit(0);
