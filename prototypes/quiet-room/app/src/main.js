// The screens. One plain question at a time; everything that guards a name is in room.js.
import qrcode from 'qrcode-generator';
import * as R from './room.js';
import { twoPhones } from './two.js';
const { C, Identity, Phone, Mailbox } = R;
const BUILD = __BUILD__;
const D = window.LUDLOW;
const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));

// ---------- small helpers ----------
let es = false; try { es = localStorage.es === '1'; } catch { /* fine */ }
const L = (en, sp) => (es ? sp : en);
const h = (tag, props, ...kids) => {
  const [t, ...cls] = tag.split('.'), el = document.createElement(t || 'div'); if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style') el.style.cssText = v; else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v); }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false).map((x) => (x instanceof Node ? x : String(x)))); return el;
};
const p = (...k) => h('p', null, ...k), muted = (...k) => h('p.muted', null, ...k);
const btn = (text, fn, kind = 'go') => { const b = h('button.' + (kind === 'txt' ? 'txt' : 'btn.' + kind), { type: 'button' }, text); b.addEventListener('click', async () => { if (busy) return; buzz(8); await fn(b); }); return b; };
const buzz = (ms) => { try { window.Android?.buzz(ms); } catch { /* no buzzer */ } };
const paint = () => new Promise((r) => setTimeout(r, 40));
let busy = false;

// ---------- made-up people and places ----------
const PEOPLE = [
  { n: 'Rosa', full: 'Rosa Delgado', c: '#ffb648' }, { n: 'Theo', full: 'Theo Marsh', c: '#8fd0c2' }, { n: 'Imani', full: 'Imani Cole', c: '#f2a7a0' },
  { n: 'Priya', full: 'Priya Nair', c: '#b9b4f5' }, { n: 'Kyle', full: 'Kyle Brandt', c: '#c9ccd8' },
];
const BY = { 1: [0], 2: [1], 3: [0, 1], 4: [2, 3] }; // who met whom, face to face
const PLACES = {
  shop: { name: 'Pickle & Plank Subs', heads: 5, scale: 1, goal: 4, hide: true, namesGoal: 3, boss: 'Dale Crump' },
  warehouse: { name: 'Boxwell Fulfillment', heads: 1200, scale: 25, goal: 29, hide: false, namesGoal: 25, boss: L('the site manager', 'el gerente') },
};
let S = null, tab = 'room', ask = null, readyP = null;
// Proofs run on helper threads. If this phone's browser won't start one, fall back to a single thread instead of hanging.
const probe = () => new Promise((ok) => { let w; const no = () => { try { w?.terminate(); } catch { /* gone */ } window.Worker = undefined; ok(false); }, t = setTimeout(no, 3000); try { w = new Worker('data:application/javascript;base64,' + btoa('postMessage(1)')); w.onmessage = () => { clearTimeout(t); w.terminate(); ok(true); }; w.onerror = () => { clearTimeout(t); no(); }; } catch { clearTimeout(t); no(); } });
const boot = () => (readyP ||= (async () => { await C.ready; await probe(); R.setArtifacts({ wasm: bytes(D.wasm), zkey: bytes(D.zkey) }); })());

async function start(id) {
  await boot(); const place = PLACES[id], W = id === 'warehouse' ? D.warehouse : null;
  const ids = W ? W.people.map((x) => Identity.import(x)) : PEOPLE.map(() => new Identity());
  const keys = W ? W.keys : [0, 1, 2].map(() => C.newKeypairs());
  const room = W ? W.room : R.startRoom({ founder: ids[0], founderKeys: keys[0], headcount: place.heads, goal: place.goal, hideCount: place.hide });
  S = { id, place, W, ids, keys, room, phone: new Phone(room), mail: new Mailbox(room), me: 0, in: 1, said: {}, held: [], signed: {}, slots: {}, week: 0, shown: 0, turned: [], opened: null, party: false, kyleNames: ['Imani', 'Priya'] };
  await take(W ? W.roster : R.makeRoster(room, keys[0], { k: 2, namesGoal: place.namesGoal, trustees: keys.map((k, i) => ({ index: i + 1, boxPublicKey: k.boxPublicKey, signPublicKey: k.signPublicKey })) }));
  tab = 'room'; draw();
}
async function take(e) { const why = await S.phone.apply(e); if (!why && e.t !== 'yes' && e.t !== 'card') S.mail.post(e); return why; }
async function bringIn(i) {
  const c = S.ids[i].commitment; if (S.W) { const why = await take(S.W.first[i - 1]); if (why) throw new Error(why); S.in = i + 1; return; }
  const vouches = [];
  for (const b of BY[i]) { const slot = S.slots[b] || 0; S.slots[b] = slot + 1; vouches.push(await R.makeVouch({ room: S.room, phone: S.phone, identity: S.ids[b], commitment: c, week: 0, slot })); }
  const why = await take(R.joinEntry(c, vouches)); if (why) throw new Error(why); S.in = i + 1;
}
// A phone hands its yes to the mailbox; the mailbox decides when anyone sees it. Then this phone checks each one.
async function deliver(onStep) { const batch = S.mail.daily(); let i = 0; for (const e of batch) { await S.phone.apply(e); onStep?.(++i, batch.length); } S.shown = S.phone.yesCount(); return batch.length; }
// A yes waits on its owner's phone until the room is big enough to hide in (see crowdFor in room.js). Then the waiting ones go out together.
const roomy = () => S.phone.members.length >= R.crowdFor(S.room);
async function sendHeld() { if (!roomy()) return; for (const i of S.held.splice(0)) S.mail.post(await R.makeYes({ room: S.room, phone: S.phone, identity: S.ids[i] })); }
async function sayYes(i, open) {
  S.held.push(i); await sendHeld();
  if (open) {
    const confirms = []; for (const b of BY[i]) confirms.push(await R.confirmName({ room: S.room, phone: S.phone, identity: S.ids[b], commitment: S.ids[i].commitment, name: PEOPLE[i].n }));
    // the pack's own people were vouched by proofs made on another day; the nullifiers still match because the same people confirm
    const why = await take(R.makeOpenName({ room: S.room, identity: S.ids[i], name: PEOPLE[i].n, confirms })); if (why) throw new Error(why);
  }
  S.said[i] = open ? 'open' : 'yes'; await deliver();
}

// ---------- the camp at night: one lit tent for each group of people who said yes ----------
let raf = 0;
function scene() {
  const cv = h('canvas', { role: 'img', 'aria-label': L('A tent camp at night. Tents light up as people say yes.', 'Un campamento de noche. Las tiendas se encienden cuando la gente dice que sí.') });
  const met = S.phone.goalMet(), hide = S.place.hide && !met, n = hide ? 0 : S.phone.yesCount(), pct = Math.floor((n / (S.place.heads / S.place.scale)) * 10) * 10;
  const total = S.place.hide ? 5 : 48, lit = hide ? 0 : S.place.hide ? total : met ? n : Math.round(total * pct / 100);
  const head = met ? L('Enough people are in', 'Ya somos suficientes') : hide ? L('Not yet', 'Todavía no') : pct ? L(`About ${pct}% are in`, `Cerca del ${pct}% dijo que sí`) : L('Not many yet', 'Todavía pocos');
  const sub = met ? L('Your phone checked every yes itself. No names.', 'Tu teléfono comprobó cada sí. Sin nombres.') : hide ? L('The number stays hidden so nobody can guess who.', 'El número queda oculto para que nadie adivine quién.') : L('Rounded, and updated once a week.', 'Redondeado y actualizado una vez por semana.');
  cancelAnimationFrame(raf);
  const key = `${met}${lit}`, fresh = S.sceneKey !== key; S.sceneKey = key; const t0 = performance.now() - (fresh ? 0 : 60000), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const made = performance.now(), go = (t) => {
    if (!cv.isConnected && t - made > 500) return; const w = cv.clientWidth || 340, H = 164, d = devicePixelRatio || 1; if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = H * d; }
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); const dawn = met ? Math.min(1, (t - t0) / 1800) : 0;
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, mix('#0b1128', '#33407f', dawn)); sky.addColorStop(.62, mix('#23305f', '#f0935a', dawn)); sky.addColorStop(1, '#151b38'); g.fillStyle = sky; g.fillRect(0, 0, w, H);
    for (let i = 0; i < 40; i++) { g.globalAlpha = (1 - dawn) * (.3 + .5 * Math.abs(Math.sin(i * 7.3 + (calm ? 0 : t / 1500)))); g.fillStyle = '#fff'; g.fillRect((i * 97.3) % w, (i * 41.7) % 70, 1.6, 1.6); } g.globalAlpha = 1;
    g.fillStyle = mix('#18214a', '#5a4a72', dawn); g.beginPath(); g.moveTo(0, 96); [[.1, 76], [.22, 76], [.3, 90], [.45, 66], [.62, 64], [.7, 88], [.84, 72], [1, 82]].forEach(([x, y]) => g.lineTo(x * w, y)); g.lineTo(w, H); g.lineTo(0, H); g.fill();
    g.fillStyle = '#12183a'; g.fillRect(0, 100, w, H);
    const cols = total > 5 ? 12 : 5, rows = Math.ceil(total / cols), size = total > 5 ? w / 15 : w / 7.5;
    for (let i = 0; i < total; i++) {
      const r = Math.floor(i / cols), k = i % cols, x = (k + .5 + (r % 2) * .25) * (w / (cols + .4)), y = (total > 5 ? 102 : 128) + r * 15, on = [...order(total)].indexOf(i) < lit && t - t0 > (calm ? 0 : 120 + i * (total > 5 ? 22 : 160));
      const fl = calm ? 1 : .88 + .12 * Math.sin(t / 230 + i * 2.1); if (on) { const gl = g.createRadialGradient(x, y, 1, x, y, size * 1.1); gl.addColorStop(0, `rgba(255,182,72,${.55 * fl})`); gl.addColorStop(1, 'rgba(255,182,72,0)'); g.fillStyle = gl; g.fillRect(x - size * 1.2, y - size * 1.2, size * 2.4, size * 2.4); }
      g.fillStyle = on ? '#ffcf82' : '#2a3568'; g.beginPath(); g.moveTo(x, y - size * .55); g.lineTo(x + size * .5, y + size * .25); g.lineTo(x - size * .5, y + size * .25); g.fill(); g.fillStyle = on ? '#a35a00' : '#1a2250'; g.beginPath(); g.moveTo(x, y - size * .2); g.lineTo(x + size * .11, y + size * .25); g.lineTo(x - size * .11, y + size * .25); g.fill();
    }
    if (!calm || t - made < 200) raf = requestAnimationFrame(go);
  }; raf = requestAnimationFrame(go);
  return h('.scene', null, cv, h('.say', { 'aria-live': 'polite' }, h('b', null, head), h('span', null, sub)));
}
const order = (n) => Array.from({ length: n }, (_, i) => (i * 29 + 7) % n === undefined ? i : (i * (n > 5 ? 29 : 3) + 7) % n);
const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');

// ---------- screens ----------
const app = document.getElementById('app');
const ribbon = () => h('.ribbon', null, L('Test version. Made-up people only. Not for real organizing.', 'Versión de prueba. Gente inventada. No es para organizar de verdad.'));
const top = () => h('.top', null, h('b', null, 'Ludlow'), h('button.lang', { type: 'button', onclick: () => { es = !es; try { localStorage.es = es ? '1' : '0'; } catch { /* fine */ } document.documentElement.lang = es ? 'es' : 'en'; draw(); } }, es ? 'English' : 'Español'));
const sheet = (...k) => h('section.sheet', null, ...k);
let page = 'home', arg = null;
const go = (pg, a = null) => { page = pg; arg = a; draw(); window.scrollTo(0, 0); };
function draw() {
  const parts = [ribbon(), top()];
  if (!S) parts.push(h('main', null, page === 'two' ? two.view() : page === 'where' ? where() : page === 'before' ? before() : home()));
  else parts.push(who(), h('main', null, tab === 'tricks' ? tricks() : tab === 'next' ? next() : room()), nav());
  app.replaceChildren(...parts);
}
const home = () => [h('div', { style: 'flex:1;min-height:40px' }), h('h1', null, L('If you can order a pizza, you can create a union.', 'Si puedes pedir una pizza, puedes crear un sindicato.')),
  p(L('Nobody gives a name until enough coworkers say yes. Then each person decides.', 'Nadie da su nombre hasta que suficientes compañeros digan que sí. Después, cada quien decide.')),
  btn(L('Start one', 'Empezar uno'), () => go('where')),
  btn(L('Use two phones', 'Usar dos teléfonos'), () => go('two'), 'alt'),
  btn(L('How this test works', 'Cómo funciona esta prueba'), (b) => b.replaceWith(sheet(p(L('You play five made-up coworkers on this one phone. Tap a face to hold that person\'s phone. The locks and checks are real, the people are not.', 'Juegas con cinco compañeros inventados en este teléfono. Toca una cara para usar el teléfono de esa persona. Los candados y las comprobaciones son reales; las personas, no.')), p(L('This app has no internet access. With two phones, they only pass codes from screen to camera.', 'Esta app no tiene acceso a internet. Con dos teléfonos, solo se pasan códigos de la pantalla a la cámara.')))), 'txt'),
  h('p.muted', { style: 'text-align:center;margin-top:8px' }, `${L('Version', 'Versión')} ${BUILD}`)];
const icon = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 64 64'); for (const [path, f] of d) { const q = document.createElementNS('http://www.w3.org/2000/svg', 'path'); q.setAttribute('d', path); q.setAttribute('fill', f); s.append(q); } return s; };
const SHOP = [['M8 26h48v30H8z', '#f8edd6'], ['M6 12h52l4 14H2z', '#c5482f'], ['M16 12h8l-2 14H12zM40 12h8l4 14H42z', '#fff3da'], ['M14 34h16v14H14z', '#8fd0c2'], ['M38 34h12v22H38z', '#7a4a1c']];
const WARE = [['M2 24 32 8l30 16v32H2z', '#8b96c9'], ['M10 32h12v24H10zM26 32h12v24H26zM42 32h12v24H42z', '#1b2650'], ['M12 48h8v8h-8zM28 44h8v12h-8zM44 50h8v6h-8z', '#ffb648']];
const tile = (ic, t, d, fn) => h('button.tile', { type: 'button', onclick: fn }, icon(ic), h('div', null, h('b', null, t), h('span', null, d)));
const where = () => [h('h1', null, L('Where do you work?', '¿Dónde trabajas?')),
  tile(SHOP, 'Pickle & Plank Subs', L('Sandwich shop, one of a chain. 5 workers, and an owner who watches everything.', 'Tienda de sándwiches de una cadena. 5 trabajadores y un dueño que vigila todo.'), () => go('before', 'shop')),
  tile(WARE, 'Boxwell Fulfillment', L('Giant warehouse. 1,200 workers who mostly don\'t know each other.', 'Almacén gigante. 1,200 trabajadores que casi no se conocen.'), () => go('before', 'warehouse')),
  btn(L('Back', 'Atrás'), () => go('home'), 'txt')];
function before() {
  const small = arg === 'shop';
  return sheet(h('h2', null, L('One thing to know first', 'Algo que debes saber primero')),
    small ? [p(L('With 5 people, hiding only goes so far. Dale can guess, and a guess can cost someone their job.', 'Con 5 personas, ocultarse tiene un límite. Dale puede adivinar, y eso puede costarle el trabajo a alguien.')), p(L('So this room never shows a number. It only says "not yet" or "enough".', 'Por eso esta sala nunca muestra un número. Solo dice "todavía no" o "suficientes".'))]
      : [p(L('With 1,200 people, you are easy to hide. The danger is strangers: fake sign-ups, and managers who sneak in.', 'Con 1,200 personas es fácil pasar desapercibido. El peligro son los extraños: registros falsos y gerentes que se cuelan.')), p(L('So two coworkers must meet each new person, face to face.', 'Por eso dos compañeros deben conocer en persona a cada persona nueva.')), muted(L('In this test, 48 pretend phones each stand for 25 workers.', 'En esta prueba, 48 teléfonos representan a 25 trabajadores cada uno.'))],
    btn(L('Start quietly', 'Empezar en silencio'), async (b) => { b.disabled = true; b.textContent = L('Making a room with no names…', 'Creando una sala sin nombres…'); await paint(); await start(arg); }), btn(L('Back', 'Atrás'), () => go('where'), 'txt'));
}
const who = () => h('.who', { role: 'tablist', 'aria-label': L('Whose phone you are holding', 'De quién es el teléfono') }, PEOPLE.map((x, i) => h(`button.face${S.me === i ? '.on' : ''}${i >= S.in ? '.out' : ''}`, { type: 'button', role: 'tab', 'aria-selected': S.me === i, disabled: i >= S.in || busy, style: `--c:${x.c}`, onclick: () => { if (busy) return; S.me = i; tab = 'room'; ask = null; draw(); } }, h('i', null, x.n[0]), x.n)));
const nav = () => h('nav.nav', null, [['room', L('Room', 'Sala')], ['tricks', L('Try to break it', 'Intenta romperla')], ['next', L('What comes next', 'Qué sigue')]].map(([k, t]) => h(`button${tab === k ? '.on' : ''}`, { type: 'button', onclick: () => { if (busy) return; tab = k; ask = null; draw(); window.scrollTo(0, 0); } }, t)));
async function work(b, text, fn) { busy = true; const card = b.closest('.sheet') || b.parentElement, bar = h('i'); card.replaceChildren(h('h3', { 'aria-live': 'polite' }, text), h('.bar', null, bar), muted(L('Your phone is doing the math. This can take a few seconds.', 'Tu teléfono está haciendo los cálculos. Puede tardar unos segundos.'))); await paint(); const step = async (x) => { bar.style.width = `${Math.round(x * 100)}%`; await paint(); }; await step(.06); try { await fn(step); buzz(25); } catch (e) { card.replaceChildren(h('h3.stop', null, L('That did not work', 'Eso no funcionó')), p(String(e.message))); busy = false; card.append(btn(L('Go back', 'Volver'), draw)); return; } busy = false; ask = null; draw(); window.scrollTo(0, 0); }

function room() {
  const me = PEOPLE[S.me];
  if (ask === 'invite') return [invite()];
  if (ask === 'open') return [openAsk()];
  if (ask === 'sign') return [nameStep(me)];
  const out = [scene()];
  if (S.phone.open.length) out.push(p(L('Out in the open: ', 'Dieron su nombre: '), h('b', null, S.phone.open.map((o) => o.name).join(', '))));
  if (S.opened) out.push(names()); else if (S.phone.goalMet()) out.push(S.party ? nameStep(me) : party()); else out.push(quiet(me));
  if (S.me === 4) out.push(kyle());
  out.push(btn(L('Start over', 'Empezar de nuevo'), (b) => b.replaceWith(h('div', null, p(L('Erase this pretend room?', '¿Borrar esta sala de prueba?')), h('.two', null, btn(L('Keep it', 'Conservarla'), draw, 'alt'), btn(L('Erase', 'Borrar'), () => { S = null; page = 'home'; draw(); }, 'alt')))), 'txt'));
  return out;
}
function quiet(me) {
  const i = S.me;
  if (!S.said[i]) return sheet(h('h2', null, L(`${me.n}, do you want a union here?`, `${me.n}, ¿quieres un sindicato aquí?`)),
    p(i === 0 ? L('The room never shows that you answered, or that you started it.', 'La sala nunca muestra que respondiste ni que tú la empezaste.') : L(`Nobody sees your answer. Not even ${BY[i].map((b) => PEOPLE[b].n).join(L(' and ', ' y '))}, who let you in.`, `Nadie ve tu respuesta. Ni siquiera ${BY[i].map((b) => PEOPLE[b].n).join(' y ')}, que te dejó entrar.`)),
    btn(L('Yes, quietly', 'Sí, en silencio'), (b) => work(b, L('Hiding your yes among everyone in the room…', 'Escondiendo tu sí entre todos los de la sala…'), async (s) => { await s(.4); await sayYes(i, false); await s(1); })),
    i > 0 ? btn(L('Yes, and coworkers can see my name', 'Sí, y mis compañeros pueden ver mi nombre'), () => { ask = 'open'; draw(); }, 'alt') : null,
    btn(L('Not now', 'Ahora no'), () => { S.said[i] = 'no'; draw(); }, 'txt'));
  const mine = S.said[i] === 'no' ? L('You said not now. Nobody is told.', 'Dijiste que ahora no. Nadie se entera.') : S.said[i] === 'open' ? L('You said yes, by name.', 'Dijiste que sí, con tu nombre.') : S.held.includes(i) ? L('Your yes is saved, on this phone only.', 'Tu sí está guardado, solo en este teléfono.') : L('Your yes is in, and hidden.', 'Tu sí está dentro, y oculto.');
  const nxt = PEOPLE.findIndex((_, k) => k < S.in && !S.said[k]);
  const weeksLeft = S.W && S.week < 3;
  let act;
  if (S.in === 1) act = btn(L('Bring in a coworker', 'Invitar a un compañero'), () => { ask = 'invite'; draw(); });
  else if (nxt >= 0) act = btn(L(`Hand the phone to ${PEOPLE[nxt].n}`, `Pasarle el teléfono a ${PEOPLE[nxt].n}`), () => { S.me = nxt; ask = null; draw(); window.scrollTo(0, 0); });
  else if (S.in < 5) act = btn(L('They bring in the other three', 'Ellos invitan a los otros tres'), (b) => work(b, L('Meeting face to face, one at a time…', 'Conociéndose en persona, uno por uno…'), async (s) => { while (S.in < 5) { await bringIn(S.in); await s((S.in - 2) / 4); } await sendHeld(); await deliver(); S.me = 2; }));
  else if (weeksLeft) act = btn(L('Skip ahead one week', 'Adelantar una semana'), (b) => work(b, L('New people came in. Your phone is checking each one…', 'Entró gente nueva. Tu teléfono comprueba a cada persona…'), async (s) => { const w = S.W.weeks[S.week]; S.week++; S.phone.week = S.week; let i = 0; for (const e of w.joins) { const why = await take(e); if (why) throw new Error(why); await s(++i / (w.joins.length + 4) * .9); } await sendHeld(); w.yes.forEach((e) => S.mail.post(e)); await deliver(); await s(1); }));
  else act = [p(L('Not enough people said yes. Nobody is exposed, and nobody was named. Someone can change their mind.', 'No dijeron que sí suficientes personas. Nadie quedó expuesto ni fue nombrado. Alguien puede cambiar de opinión.')), btn(L('Let someone change their mind', 'Que alguien cambie de opinión'), () => { const k = PEOPLE.findIndex((_, q) => S.said[q] === 'no'); if (k >= 0) { delete S.said[k]; S.me = k; } draw(); })];
  return sheet(h('h2', null, mine), S.held.includes(i) ? p(L(`It goes out by itself once ${R.crowdFor(S.room)} ${S.W ? 'phones' : 'people'} are in the room. Any sooner, and it would be easy to tell it was yours.`, `Se envía solo cuando haya ${R.crowdFor(S.room)} ${S.W ? 'teléfonos' : 'personas'} en la sala. Antes de eso, sería fácil saber que es tuyo.`)) : null, S.in === 1 ? p(L('Next, bring in one person you trust. In person, never by text.', 'Ahora invita a una persona de confianza. En persona, nunca por mensaje.')) : S.in < 5 && nxt < 0 ? p(L('Each new person is met face to face. After the third, it takes two coworkers.', 'A cada persona nueva se la conoce en persona. Después de la tercera, hacen falta dos compañeros.')) : null, act,
    S.said[i] === 'no' && i < S.in ? btn(L('I changed my mind', 'Cambié de opinión'), () => { delete S.said[i]; draw(); }, 'txt') : null);
}
const openAsk = () => sheet(h('h2', null, L('Show your name to the whole room?', '¿Mostrar tu nombre a toda la sala?')), p(L('Someone in the room could tell the boss. You can\'t take it back.', 'Alguien de la sala podría contárselo al jefe. No se puede deshacer.')),
  btn(L('No, keep my yes quiet', 'No, mantener mi sí en silencio'), () => { ask = null; draw(); }), btn(L('Show my name', 'Mostrar mi nombre'), (b) => work(b, L('The people who met you are confirming it\'s you…', 'Quienes te conocieron confirman que eres tú…'), async (s) => { await s(.3); await sayYes(S.me, true); await s(1); }), 'alt'));
const qr = (text) => { const q = qrcode(0, 'L'); q.addData(text); q.make(); return h('img', { src: q.createDataURL(4, 2), alt: L('A square code for the other phone to scan', 'Un código para que lo escanee el otro teléfono') }); };
let ticket = null;
function invite() {
  if (!ticket) ticket = { t: R.newTicket(S.room, Date.now()), step: 0 };
  const { t } = ticket, words = R.matchWords(t, R.answerTicket(t, S.ids[1])).join(' ');
  if (ticket.step === 0) return sheet(h('h2', null, L('Stand next to Theo', 'Ponte al lado de Theo')), h('.two', null, h('.ph', null, h('b', null, L('Rosa\'s phone', 'Teléfono de Rosa')), qr(t.nonce)), h('.ph', null, h('b', null, L('Theo\'s phone', 'Teléfono de Theo')), h('span', null, L('Camera is ready', 'Cámara lista')))),
    p(L('Theo points his phone at yours. The code dies in one minute, and says nothing about where you work.', 'Theo apunta su teléfono al tuyo. El código caduca en un minuto y no dice dónde trabajas.')), btn(L('Theo scans it', 'Theo lo escanea'), () => { ticket.step = 1; draw(); }), btn(L('Cancel', 'Cancelar'), () => { ticket = null; ask = null; draw(); }, 'txt'));
  return sheet(h('h2', null, L('Do both phones show the same words?', '¿Los dos teléfonos muestran las mismas palabras?')), h('.two', null, h('.ph', null, h('b', null, 'Rosa'), h('.words', { lang: 'en' }, words)), h('.ph', null, h('b', null, 'Theo'), h('.words', { lang: 'en' }, words))),
    p(L('If they match, it really is Theo in front of you.', 'Si coinciden, de verdad es Theo quien está frente a ti.')),
    btn(L('Yes, they match', 'Sí, coinciden'), (b) => { const why = R.checkAnswer(t, R.answerTicket(t, S.ids[1]), Date.now(), new Set(), { wordsMatch: true, sawInPerson: true }); ticket = null; if (why) { b.closest('.sheet').replaceChildren(h('h2', null, L('That code ran out', 'Ese código caducó')), p(L('It only lives for a minute. Make a new one.', 'Solo dura un minuto. Haz otro.')), btn(L('New code', 'Código nuevo'), draw)); return; } return work(b, L('Letting Theo in…', 'Dejando entrar a Theo…'), async (s) => { await s(.3); await bringIn(1); await s(1); S.me = 1; }); }),
    btn(L('No, stop', 'No, parar'), () => { ticket = null; ask = null; draw(); }, 'alt'));
}
const kyle = () => { const met = S.phone.goalMet(), small = S.place.hide; return h('details.sheet', { open: true }, h('summary', { style: 'font-weight:700;min-height:32px' }, L('Kyle is the boss\'s friend. What can he report?', 'Kyle es amigo del jefe. ¿Qué puede contar?')),
  h('ul.ul', null, h('li', null, h('span.stop', null, L('He knows: ', 'Sabe: ')), L('there is a union room, and that Imani and Priya let him in.', 'que hay una sala del sindicato, y que Imani y Priya lo dejaron entrar.')),
    S.phone.open.filter((o) => o.name !== 'Kyle').length ? h('li', null, h('span.stop', null, L('He knows: ', 'Sabe: ')), S.phone.open.filter((o) => o.name !== 'Kyle').map((o) => o.name).join(', '), L(': chose to show their name.', ': decidió mostrar su nombre.')) : null,
    h('li', null, h('span.stop', null, L('He knows: ', 'Sabe: ')), L(`how many phones are in the room (${S.phone.members.length * S.place.scale}).`, `cuántos teléfonos hay en la sala (${S.phone.members.length * S.place.scale}).`)),
    h('li', null, h('span.fine', null, L('He can\'t see: ', 'No puede ver: ')), L('who said yes, who said no, who started it, or who else let people in.', 'quién dijo que sí, quién dijo que no, quién empezó ni quién más dejó entrar gente.')),
    small ? h('li', null, h('span.stop', null, L('But here he can guess. ', 'Pero aquí puede adivinar. ')), met ? L('"Enough" means at least 4 of 5 said yes.', '"Suficientes" significa que al menos 4 de 5 dijeron que sí.') : L('With 5 people, two names is almost half the shop.', 'Con 5 personas, dos nombres son casi la mitad de la tienda.')) : null)); };
const party = () => sheet(h('h1', null, L('You did it.', 'Lo lograron.')), p(L(`Enough people at ${S.place.name} want a union. The app can\'t tell anyone who.`, `Suficientes personas en ${S.place.name} quieren un sindicato. La app no puede decirle a nadie quiénes.`)), p(L('This is not a union yet. Next, people who are ready can put their name on it.', 'Esto todavía no es un sindicato. Ahora, quien esté listo puede poner su nombre.')), btn(L('See the next step', 'Ver el siguiente paso'), () => { S.party = true; draw(); }));

function holdBtn(text, done) {
  const fill = h('i'), b = h('button.btn.hold', { type: 'button', 'aria-label': text }, fill, h('span', null, text)); let t = 0, r = 0;
  const stop = () => { cancelAnimationFrame(r); t = 0; fill.style.transform = 'scaleX(0)'; };
  const run = (now) => { if (!t) t = now; const x = Math.min(1, (now - t) / 1600); fill.style.transform = `scaleX(${x})`; if (x >= 1) { stop(); buzz(60); done(b); } else r = requestAnimationFrame(run); };
  b.addEventListener('pointerdown', (e) => { if (busy) return; e.preventDefault(); stop(); r = requestAnimationFrame(run); }); for (const k of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(k, stop);
  b.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && !busy) { e.preventDefault(); r = requestAnimationFrame(run); } }); b.addEventListener('keyup', stop); b.addEventListener('contextmenu', (e) => e.preventDefault()); return b;
}
async function sign(i, s) { const e = await R.makeCard({ room: S.room, phone: S.phone, identity: S.ids[i], payload: { name: PEOPLE[i].full, signed: PEOPLE[i].full } }); await s?.(.8); const why = await S.phone.apply(e); if (why) throw new Error(why); S.mail.post(e); S.signed[i] = 'yes'; }
function nameStep(me) {
  const i = S.me, need = S.place.namesGoal, have = S.mail.cards.length, sc = S.place.scale;
  if (ask === 'sign') return sheet(h('h2', null, L(`Give your name, ${me.full}?`, `¿Dar tu nombre, ${me.full}?`)), h('ul.ul', null,
    h('li', null, L(`It stays locked until ${need * sc} people have signed.`, `Queda bajo llave hasta que ${need * sc} personas hayan firmado.`)), h('li', null, L('Then two key holders open the names together.', 'Después, dos encargados abren los nombres juntos.')), h('li', null, L('Signed names go to the labor board, not to your boss. Word can still get out.', 'Los nombres firmados van a la junta laboral, no a tu jefe. Aun así, alguien podría contarlo.'))),
    holdBtn(L('Hold to sign', 'Mantén presionado para firmar'), (b) => work(b, L('Locking your name…', 'Guardando tu nombre bajo llave…'), async (s) => { await s(.3); await sign(i, s); await s(1); })), btn(L('Go back', 'Volver'), () => { ask = null; draw(); }, 'alt'));
  if (!S.signed[i]) return sheet(h('h2', null, L(`${me.n}, are you ready to put your name on it?`, `${me.n}, ¿listo para poner tu nombre?`)), p(L('This is the part the law counts. It\'s your choice, and nobody is told if you wait.', 'Esta es la parte que cuenta para la ley. Tú decides, y nadie se entera si esperas.')), btn(L('Yes, sign with my name', 'Sí, firmar con mi nombre'), () => { ask = 'sign'; draw(); }), btn(L('Not yet', 'Todavía no'), () => { S.signed[i] = 'no'; draw(); }, 'alt'));
  const nxt = PEOPLE.findIndex((_, k) => !S.signed[k]);
  const head = S.signed[i] === 'yes' ? L('Your name is in, and locked.', 'Tu nombre está dentro, bajo llave.') : L('You\'re staying unnamed. That\'s fine.', 'Sigues sin dar tu nombre. Está bien.');
  if (nxt >= 0) return sheet(h('h2', null, head), btn(L(`Hand the phone to ${PEOPLE[nxt].n}`, `Pasarle el teléfono a ${PEOPLE[nxt].n}`), () => { S.me = nxt; ask = null; draw(); window.scrollTo(0, 0); }));
  if (S.W && !S.botsSigned) return sheet(h('h2', null, head), btn(L('Let everyone else decide', 'Que los demás decidan'), (b) => work(b, L('Checking each locked name…', 'Comprobando cada nombre bajo llave…'), async (s) => { let k = 0; for (const e of S.W.cards) { const why = await S.phone.apply(e); if (why) throw new Error(why); S.mail.post(e); await s(++k / S.W.cards.length); } S.botsSigned = true; })));
  if (have < need) return sheet(h('h2', null, L('The names stay locked', 'Los nombres siguen bajo llave')), p(L(`${have * sc} have signed and it takes ${need * sc}. Nobody can open them, not even the key holders.`, `Han firmado ${have * sc} y hacen falta ${need * sc}. Nadie puede abrirlos, ni los encargados.`)), btn(L('Ask someone again', 'Preguntar otra vez'), () => { const k = PEOPLE.findIndex((_, q) => S.signed[q] === 'no'); if (k >= 0) { delete S.signed[k]; S.me = k; } draw(); }));
  const turn = (k) => btn(S.turned.includes(k) ? L(`${PEOPLE[k].n}'s key is in`, `La llave de ${PEOPLE[k].n} está puesta`) : L(`Turn ${PEOPLE[k].n}'s key`, `Girar la llave de ${PEOPLE[k].n}`), async (b) => { if (S.turned.includes(k)) return; S.turned.push(k); if (S.turned.length < 2) { draw(); return; } await work(b, L('Two keys. Opening the names…', 'Dos llaves. Abriendo los nombres…'), async (s) => { await s(.4); const { cards } = S.mail.openCards(need); S.opened = (await R.openCards(S.room, cards, S.turned.map((x) => ({ index: x + 1, keys: S.keys[x] })))).map((c) => c.name).sort(); await s(1); }); }, S.turned.includes(k) ? 'alt' : 'go');
  return sheet(h('h2', null, L('Enough names are in', 'Ya hay suficientes nombres')), p(L('Any two of the three key holders can open them. One alone opens nothing.', 'Dos de los tres encargados pueden abrirlos. Uno solo no abre nada.')), [0, 1, 2].map(turn));
}
const names = () => sheet(h('h2', null, L('These people signed', 'Estas personas firmaron')), h('.names', null, S.opened.map((n) => h('span', null, n))), S.place.scale > 1 ? muted(L('Each stands for 25 workers in this test.', 'Cada uno representa a 25 trabajadores en esta prueba.')) : null,
  p(L('Anyone who said yes but didn\'t sign is still unknown, even to the key holders.', 'Quien dijo que sí pero no firmó sigue siendo desconocido, incluso para los encargados.')), btn(L('What comes next in Colorado', 'Qué sigue en Colorado'), () => { tab = 'next'; draw(); window.scrollTo(0, 0); }));

// ---------- what comes next (Colorado) ----------
function next() {
  const small = S.place.hide, H = S.place.heads, f = (n) => n.toLocaleString('en-US'), third = Math.ceil(H * .3); let T = H;
  const big = h('.big'), line = h('p'), calc = () => { const n = R.secondVoteNeeds(H, T); big.textContent = f(n); line.textContent = L(`yes votes needed if ${f(T)} of ${f(H)} vote`, `votos a favor necesarios si votan ${f(T)} de ${f(H)}`); };
  const r = h('input', { type: 'range', min: Math.min(H, Math.floor(H / 2) + 1), max: H, value: H, step: H > 100 ? 10 : 1, 'aria-label': L('How many people vote', 'Cuántas personas votan'), oninput: (e) => { T = +e.target.value; calc(); } }); calc();
  const step = (n, t, ...k) => h('.step', null, h('i', null, n), h('div', null, h('h3', null, t), ...k));
  return [h('h1', null, L('From names to a union', 'De los nombres al sindicato')), p(L('This app gets people together safely. It can\'t make a union by itself. These are the steps after it.', 'Esta app reúne a la gente con seguridad. No puede crear un sindicato por sí sola. Estos son los pasos que siguen.')),
    small ? sheet(h('h3', null, L('First: which law covers a shop this small?', 'Primero: ¿qué ley cubre una tienda tan pequeña?')), p(L('If the owner\'s business sells $500,000 a year or more, federal labor law covers you. If not, Colorado\'s own union law starts at 8 workers, so a 5-person shop may fall between the two.', 'Si el negocio del dueño vende $500,000 o más al año, los cubre la ley laboral federal. Si no, la ley sindical de Colorado empieza con 8 trabajadores, así que una tienda de 5 puede quedar entre las dos.')), p(L('Even then, Colorado protects any worker who speaks up about safety. A lawyer should check this first.', 'Aun así, Colorado protege a cualquier trabajador que hable sobre la seguridad. Un abogado debe revisarlo primero.'))) : null,
    sheet(step('1', L('Ask for a vote', 'Pedir una votación'), p(L(`At least 3 in 10 workers sign, here ${f(third)}. Signatures go to the labor board, not the boss. More than half is much safer, because support usually drops once the boss pushes back.`, `Al menos 3 de cada 10 firman, aquí ${f(third)}. Las firmas van a la junta laboral, no al jefe. Más de la mitad es mucho más seguro, porque el apoyo suele bajar cuando el jefe presiona.`))),
      step('2', L('Win the first vote', 'Ganar la primera votación'), p(L('More than half of the people who vote say yes. Now it\'s a union, and the employer has to bargain.', 'Más de la mitad de quienes votan dicen que sí. Ya es un sindicato, y el empleador tiene que negociar.'))),
      step('3', L('Colorado\'s second vote', 'La segunda votación de Colorado'), p(L('Only Colorado has this one. It decides whether the contract can ask everyone to chip in for the union\'s costs.', 'Solo Colorado la tiene. Decide si el contrato puede pedir que todos aporten a los gastos del sindicato.')), big, line, r, muted(L('It takes more than half of everyone, or three-quarters of those who vote, whichever is more.', 'Hace falta más de la mitad de todos, o tres cuartos de quienes votan, lo que sea mayor.')))),
    muted(L('Rules checked December 29, 2026. Lawmakers may change the second vote in 2027. Not legal advice.', 'Reglas revisadas el 29 de diciembre de 2026. La segunda votación podría cambiar en 2027. No es asesoría legal.'))];
}

// ---------- try to break it: every one of these runs the real checks ----------
async function lab() { // a separate pretend room, so tricks never touch the story
  await boot(); const ids = PEOPLE.map(() => new Identity()), keys = [0, 1, 2].map(() => C.newKeypairs()), room = R.startRoom({ founder: ids[0], founderKeys: keys[0], headcount: 5, goal: 4, hideCount: true }), ph = new Phone(room);
  ph.members = ids.map((x) => String(x.commitment)); ph.addRoot(); await ph.apply(R.makeRoster(room, keys[0], { k: 2, namesGoal: 3, trustees: keys.map((k, i) => ({ index: i + 1, boxPublicKey: k.boxPublicKey, signPublicKey: k.signPublicKey })) }));
  return { ids, keys, room, ph };
}
const TRICKS = () => [
  { t: L('The boss gets a photo of an invite', 'El jefe consigue una foto de una invitación'), d: L('Someone snaps the square code on Rosa\'s phone and texts it to the boss. He scans it.', 'Alguien fotografía el código del teléfono de Rosa y se lo manda al jefe. Él lo escanea.'),
    run: async ({ room, ids }) => { const t = R.newTicket(room, 0), boss = R.answerTicket(t, new Identity()), late = R.checkAnswer(t, boss, 61000, new Set(), { wordsMatch: true, sawInPerson: true }); return { ok: late === 'ticket_expired', say: [L('After one minute the code is dead.', 'Después de un minuto el código ya no sirve.'), L(`Inside the minute, his phone says "${R.matchWords(t, boss).join(' ')}" and Theo's says "${R.matchWords(t, R.answerTicket(t, ids[1])).join(' ')}". Rosa also has to be looking at him.`, `Dentro del minuto, su teléfono dice "${R.matchWords(t, boss).join(' ')}" y el de Theo dice "${R.matchWords(t, R.answerTicket(t, ids[1])).join(' ')}". Además, Rosa tendría que estar mirándolo.`)] }; } },
  { t: L('Say yes five times', 'Decir que sí cinco veces'), d: L('Priya wants it so badly that she keeps pressing yes.', 'Priya lo quiere tanto que sigue diciendo que sí.'),
    run: async ({ room, ids, ph }) => { let n = 0; for (let i = 0; i < 5; i++) if (!(await ph.apply(await R.makeYes({ room, phone: ph, identity: ids[3] })))) n++; return { ok: n === 1, say: [L(`5 tries, ${n} counted.`, `5 intentos, ${n} contado.`), L('Every phone can tell it\'s the same person, and still can\'t tell which person.', 'Cada teléfono nota que es la misma persona, pero no puede saber cuál.')] }; } },
  { t: L('The boss studies the earliest yes', 'El jefe estudia el primer sí'), d: L('Rosa started the room. If her yes was made while she was alone in it, it could only be hers.', 'Rosa empezó la sala. Si su sí se hizo cuando estaba sola, solo puede ser suyo.'),
    run: async ({ room, ids, ph }) => { const alone = new Phone(room); let stopped = false; try { await R.makeYes({ room, phone: alone, identity: ids[0] }); } catch { stopped = true; } const g = alone.group(), n = await ph.apply(await R.makeYes({ room, phone: { group: () => g }, identity: ids[0] })); ph.roots.set(String(g.root), 1); const why = await ph.apply(await R.makeYes({ room, phone: { group: () => g }, identity: ids[0] })); return { ok: stopped && !!n && why === 'too_few_to_hide', say: [L('Her phone won\'t send it that early. It waits until 4 people are in the room.', 'Su teléfono no lo envía tan pronto. Espera a que haya 4 personas en la sala.'), L('And if a tampered phone sends one anyway, every other phone refuses it.', 'Y si un teléfono alterado lo envía, todos los demás lo rechazan.')] }; } },
  { t: L('An outsider fakes a yes', 'Alguien de afuera finge un sí'), d: L('The owner\'s cousin builds his own copy of the room and sends a yes from it.', 'El primo del dueño hace su propia copia de la sala y manda un sí.'),
    run: async ({ room, ids, ph }) => { const me = new Identity(), fake = new Phone(room); fake.members = [...ph.members, String(me.commitment)]; const e = await R.makeYes({ room, phone: fake, identity: me }), a = await ph.apply(e); e.proof.merkleTreeRoot = String(ph.group().root); const b = await ph.apply(e); return { ok: a === 'not_in_room' && b === 'bad_proof', say: [L('Every phone refused it. The proof only works for someone who was let in face to face.', 'Todos los teléfonos lo rechazaron. La prueba solo funciona para quien entró en persona.'), L('He tried again pretending it came from the real room. The math didn\'t add up.', 'Lo intentó otra vez fingiendo ser de la sala real. Las cuentas no salieron.')] }; } },
  { t: L('Kyle signs up a fake friend', 'Kyle inscribe a un amigo falso'), d: L('Kyle is inside. He vouches for a made-up coworker, twice, to look like two people.', 'Kyle está dentro. Responde por un compañero inventado, dos veces, para parecer dos personas.'),
    run: async ({ room, ids, ph }) => { const c = new Identity().commitment, v = []; for (const slot of [0, 1]) v.push(await R.makeVouch({ room, phone: ph, identity: ids[4], commitment: c, week: 0, slot })); const why = await ph.apply(R.joinEntry(c, v)); return { ok: why === 'needs_two_people', say: [L('Refused. It takes two different people, and each can only help three people a week.', 'Rechazado. Hacen falta dos personas distintas, y cada una solo puede ayudar a tres por semana.'), L('Two insiders working together could still do it, slowly.', 'Dos infiltrados juntos todavía podrían hacerlo, poco a poco.')] }; } },
  { t: L('A fake message from the organizers', 'Un mensaje falso de los organizadores'), d: L('"Hi all, send your full names to this link by Friday."', '"Hola a todos, manden sus nombres completos a este enlace antes del viernes."'),
    run: async ({ room, keys, ph }) => { const b = C.newKeypairs(), T = keys.map((k, i) => ({ index: i + 1, keys: k })), a = await ph.apply(R.makeNotice(room, 1, 'x', [{ index: 1, keys: b }, { index: 2, keys: b }])), one = await ph.apply(R.makeNotice(room, 1, 'x', [T[0]])); return { ok: a === 'forged' && one === 'forged', say: [L('The app never showed it. Two key holders must sign every message.', 'La app nunca lo mostró. Dos encargados deben firmar cada mensaje.'), L('And there\'s one easy rule for people: Ludlow never sends links. A link is always a fake.', 'Y hay una regla fácil: Ludlow nunca manda enlaces. Un enlace siempre es falso.')] }; } },
  { t: L('The boss gets the whole server', 'El jefe se queda con todo el servidor'), d: L('By lawsuit or by hacking, he gets every single thing that is stored.', 'Con una demanda o un hackeo, consigue absolutamente todo lo guardado.'),
    run: async ({ room, ids, ph }) => { const m = new Mailbox(room); for (const i of [0, 1, 2, 3]) { const e = await R.makeYes({ room, phone: ph, identity: ids[i] }); m.post(e); await ph.apply(e); } m.daily(); for (const i of [1, 2, 3]) m.post(await R.makeCard({ room, phone: ph, identity: ids[i], payload: { name: PEOPLE[i].full, signed: PEOPLE[i].full } })); const raw = JSON.stringify(m.dump()), hits = PEOPLE.filter((x) => raw.includes(x.n)).length; return { ok: hits === 0, raw: raw.slice(0, 2500) + '…', say: [L(`Names found: ${hits}. This is what he gets:`, `Nombres encontrados: ${hits}. Esto es lo que consigue:`)], after: L('He does learn that a room exists, how many people are in it, and when it was busy.', 'Sí se entera de que existe una sala, cuánta gente hay y cuándo hubo actividad.') }; } },
];
const LEAKS = () => [
  L('Guessing. In a 5-person shop, the boss can work it out by watching who talks to whom.', 'Adivinar. En una tienda de 5, el jefe puede deducirlo viendo quién habla con quién.'),
  L('A person you let in telling the boss that you let them in.', 'Que alguien a quien dejaste entrar le diga al jefe que fuiste tú.'),
  L('Someone picking up your unlocked phone, or reading over your shoulder.', 'Que alguien tome tu teléfono desbloqueado o lea por encima de tu hombro.'),
  L('Work Wi-Fi. The boss could see that your phone uses the app.', 'El Wi-Fi del trabajo. El jefe podría ver que tu teléfono usa la app.'),
  L('Illegal firing. The law may punish it later, but that can take months.', 'El despido ilegal. La ley puede castigarlo después, pero puede tardar meses.')];
let result = null;
function tricks() {
  const T = TRICKS(); if (typeof ask === 'number') {
    const x = T[ask], box = sheet(h('h2', null, x.t), p(x.d));
    if (result) box.append(...[h('.verdict.' + (result.ok ? 'b' : 't'), null, result.ok ? L('Blocked', 'Bloqueado') : L('It got through', 'Pasó')), ...result.say.map((s) => p(s)), result.raw ? h('.raw', { tabindex: 0 }, result.raw) : null, result.after ? p(result.after) : null, ask < T.length - 1 ? btn(L('Next trick', 'Siguiente truco'), () => { ask++; result = null; draw(); window.scrollTo(0, 0); }) : btn(L('What still gets through', 'Qué sí puede pasar'), () => { ask = 'leaks'; result = null; draw(); window.scrollTo(0, 0); })].filter(Boolean));
    else box.append(btn(L('Try it', 'Probar'), async (b) => { busy = true; b.disabled = true; b.textContent = L('Trying…', 'Probando…'); await paint(); try { result = await x.run(await lab()); } catch (e) { result = { ok: false, say: [String(e.message)] }; } busy = false; buzz(result.ok ? 25 : 200); draw(); }));
    return [box, btn(L('All tricks', 'Todos los trucos'), () => { ask = null; result = null; draw(); }, 'txt')];
  }
  if (ask === 'leaks') return [sheet(h('h2', null, L('What no app can stop', 'Lo que ninguna app puede evitar')), h('ul.ul', null, LEAKS().map((x) => h('li', null, x)))), btn(L('All tricks', 'Todos los trucos'), () => { ask = null; draw(); }, 'txt')];
  return [h('h1', null, L('Be the boss. Try to break in.', 'Sé el jefe. Intenta entrar.')), p(L('Each one runs a real attack on this phone.', 'Cada uno hace un ataque real en este teléfono.')), h('.list', null, T.map((x, i) => h('button.row', { type: 'button', onclick: () => { ask = i; result = null; draw(); window.scrollTo(0, 0); } }, x.t)), h('button.row', { type: 'button', style: 'border-color:var(--lamp)', onclick: () => { ask = 'leaks'; draw(); } }, L('What still gets through', 'Qué sí puede pasar')))];
}

// Android's back button: true when the app handled it.
window.HP = { back() { if (busy) return true; if (S) { if (ask != null) { ask = null; result = null; ticket = null; draw(); return true; } if (tab !== 'room') { tab = 'room'; draw(); return true; } return false; } if (page === 'two' && two.back()) return true; if (page !== 'home') { go(page === 'before' ? 'where' : 'home'); return true; } return false; } };
const two = twoPhones({ h, L, p, muted, btn, sheet, holdBtn, draw, boot, buzz, paint, setBusy: (x) => { busy = x; }, leave: () => go('home') });
window.LAB = { get S() { return S; }, get T() { return two.T; } };
document.documentElement.lang = es ? 'es' : 'en'; draw(); boot();
