// The two-phone screens: show a code, scan a code, one plain question at a time. The rules are in room.js; the message passing is in pair.js.
import qrcode from 'qrcode-generator';
import jsQR from 'jsqr';
import { Host, Guest, KIND, NAMES_GOAL } from './pair.js';
import { TICKET_SECONDS } from './room.js';
import { frames, Collector } from './carry.js';

export function twoPhones({ h, L, p, muted, btn, sheet, holdBtn, draw, boot, buzz, paint, setBusy, leave }) {
  let T = null; // { role, step, me, note, code }
  const reset = () => { cam.stop(); bright(false); T = { role: null, step: 'pick' }; };
  const go = (step, note = null) => { cam.stop(); T.step = step; T.note = note; T.sure = false; draw(); window.scrollTo(0, 0); };
  const bright = (on) => { try { window.Android?.bright(on); } catch { /* a browser, not the app */ } };

  // ---------- showing a code ----------
  function code(kind, data) {
    const pics = frames(kind, data).map((f) => { const q = qrcode(0, 'L'); q.addData(String.fromCharCode(...f), 'Byte'); q.make(); return q; });
    const cv = h('canvas.code', { role: 'img', 'aria-label': L('A moving square code for the other phone to scan', 'Un código que se mueve, para que lo escanee el otro teléfono') }); let at = 0;
    const paintOne = () => { const q = pics[at++ % pics.length], n = q.getModuleCount(), s = Math.max(4, Math.floor(1000 / (n + 8))), w = (n + 8) * s; if (cv.width !== w) { cv.width = w; cv.height = w; } const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, w); g.fillStyle = '#000'; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * s, (y + 4) * s, s, s); };
    paintOne(); bright(true); if (pics.length > 1) { const t = setInterval(() => { if (!cv.isConnected) return clearInterval(t); paintOne(); }, 220); }
    return h('div', null, cv, pics.length > 1 ? h('p.muted', { style: 'text-align:center;margin-top:8px' }, L('It keeps changing. That\'s normal, just hold still.', 'Sigue cambiando. Es normal, solo no te muevas.')) : null);
  }

  // ---------- scanning a code ----------
  const cam = { off: null, stop() { const f = this.off; this.off = null; f?.(); } };
  function scan(kind, done) {
    bright(false); const video = h('video', { playsinline: true, muted: true, autoplay: true }), still = h('canvas', { hidden: true }), box = h('.finder', null, video, still, h('i')), say = h('h3', { 'aria-live': 'polite', style: 'text-align:center;min-height:44px' }, L('Point this phone at the other one', 'Apunta este teléfono al otro')), bar = h('i'), wrap = h('div', null, box, h('.bar', { style: 'margin:12px 0' }, bar), say);
    const eye = new Collector(kind), work = document.createElement('canvas'), ctx = work.getContext('2d', { willReadFrequently: true }); let live = true, stream = null, seen = 0;
    const read = (rgba, w, ht) => {
      const hit = jsQR(rgba, w, ht, { inversionAttempts: 'dontInvert' }); if (!hit || !live) return; const r = eye.add(Uint8Array.from(hit.binaryData)); if (!r) return;
      if (r.wrong) { say.textContent = L('That code is for a different step. Check the other phone.', 'Ese código es de otro paso. Revisa el otro teléfono.'); return; }
      if (r.have > seen) { seen = r.have; buzz(6); } bar.style.width = `${Math.round((r.have / r.total) * 100)}%`; if (r.total > 1) say.textContent = L(`Got ${r.have} of ${r.total}. Keep it steady.`, `${r.have} de ${r.total}. No lo muevas.`);
      if (r.data) { live = false; cam.stop(); buzz(40); done(r.data); }
    };
    const stop = () => { live = false; stream?.getTracks().forEach((t) => t.stop()); try { window.Android?.camStop(); } catch { /* not in the app */ } window.LUDLOW_FRAME = null; };
    const trouble = (why, again) => { if (!live) return; say.textContent = again ? L('Ludlow needs the camera for this. Tap Try again and choose Allow. If nothing pops up, turn on the camera for Ludlow in your phone\'s settings.', 'Ludlow necesita la cámara para esto. Toca Intentar otra vez y elige Permitir. Si no aparece nada, activa la cámara para Ludlow en los ajustes del teléfono.') : L('The camera didn\'t open on this phone.', 'La cámara no se abrió en este teléfono.'); wrap.append(btn(L('Try again', 'Intentar otra vez'), () => draw()), h('p.muted', null, `${L('Code for bug reports', 'Código para reportar')}: ${why}`)); };
    const loop = () => { if (!live) return; if (video.videoWidth && !document.hidden) { const s = Math.min(video.videoWidth, video.videoHeight), n = Math.min(s, 640); if (work.width !== n) { work.width = n; work.height = n; } ctx.drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, n, n); read(ctx.getImageData(0, 0, n, n).data, n, n); } setTimeout(loop, 25); };
    // Second way in, for phones whose built-in browser won't hand over the camera: the app's own Java code sends plain grey frames.
    const native = (why) => {
      if (!window.Android?.camStart) return trouble(why);
      video.hidden = true; still.hidden = false;
      window.LUDLOW_FRAME = (b64, w, ht) => { if (!live) return; const y = atob(b64), img = new ImageData(w, ht); for (let i = 0; i < y.length; i++) { const v = y.charCodeAt(i); img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; } still.width = w; still.height = ht; still.getContext('2d').putImageData(img, 0, 0); read(img.data, w, ht); };
      window.LUDLOW_CAM = (state) => { if (state !== 'on') trouble(`${why}/${state}`, state === 'denied'); }; window.Android.camStart();
    };
    cam.off = stop;
    (async () => {
      try { if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'NoCameraApi' }); const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } }); if (!live) { s.getTracks().forEach((t) => t.stop()); return; } stream = s; video.srcObject = s; video.play().catch(() => {}); loop(); setTimeout(() => { if (live && !video.videoWidth) { stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; native('NoPicture'); } }, 5000); } catch (e) { if (live) { if (e.name === 'NotAllowedError' && !window.Android?.camStart) trouble(e.name, true); else native(e.name); } }
    })();
    return wrap;
  }

  // ---------- doing the math, with a bar ----------
  async function run(text, back, fn) {
    cam.stop(); T.step = 'busy'; T.text = text; draw(); setBusy(true); await paint(); const step = async (x) => { const b = document.getElementById('two-bar'); if (b) b.style.width = `${Math.round(x * 100)}%`; await paint(); };
    try { await step(.05); const next = await fn(step); buzz(25); setBusy(false); go(next); } catch (e) { setBusy(false); buzz(150); go(back, trouble(e.message)); }
  }
  const trouble = (why) => ({
    ticket_expired: L('That code ran out. It only lives for a minute, so make a new one.', 'Ese código caducó. Solo dura un minuto, así que haz otro.'), ticket_used: L('That code was already used. Make a new one.', 'Ese código ya se usó. Haz otro.'), wrong_ticket: L('Theo\'s phone answered an older code. Have it scan the new one.', 'El teléfono de Theo respondió a un código viejo. Que escanee el nuevo.'),
    bad_code: L('That code didn\'t read right. Scan it again.', 'Ese código no se leyó bien. Escanéalo otra vez.'), yes_missing: L('Your own yes is missing from what Rosa\'s phone sent. Your phone won\'t accept it.', 'Falta tu propio sí en lo que mandó el teléfono de Rosa. Tu teléfono no lo acepta.'),
  })[why] || L(`Something didn't check out, so this phone refused it. (${why})`, `Algo no cuadró, así que este teléfono lo rechazó. (${why})`);

  // ---------- the screens ----------
  const HOST = ['ticket', 'answer', 'words', 'welcome', 'ask', 'reply', 'results', 'sign', 'name', 'cards', 'key', 'end'], GUEST = ['g-ticket', 'g-answer', 'g-welcome', 'g-ask', 'g-reply', 'g-results', 'g-met', 'g-name', 'g-cards', 'g-turn', 'g-key', 'g-end'];
  const where = () => { const list = T.role === 'host' ? HOST : GUEST, i = list.indexOf(T.step); return T.role ? h('p.muted', { style: 'margin:0' }, `${T.role === 'host' ? L('Rosa\'s phone', 'Teléfono de Rosa') : L('Theo\'s phone', 'Teléfono de Theo')}${i >= 0 ? ` · ${L('step', 'paso')} ${i + 1} ${L('of', 'de')} ${list.length}` : ''}`) : null; };
  const quit = () => (T.sure ? h('div', null, p(L('Stop this test and erase it from this phone?', '¿Parar esta prueba y borrarla de este teléfono?')), h('.two', null, btn(L('Keep going', 'Seguir'), () => { T.sure = false; draw(); }, 'alt'), btn(L('Stop', 'Parar'), () => { reset(); leave(); }, 'alt'))) : btn(L('Stop this test', 'Parar esta prueba'), () => { T.sure = true; draw(); }, 'txt'));
  const note = () => (T.note ? h('p.stop', { role: 'alert' }, T.note) : null);
  const showing = (title, words, kind, data, label, next) => sheet(h('h2', null, title), code(kind, data), words && p(words), btn(label, () => go(next)));
  const scanning = (title, kind, done, back) => sheet(h('h2', null, title), scan(kind, done), back ? btn(L('Back', 'Atrás'), () => go(back), 'txt') : null);
  const yesNo = (who, onPick) => [h('h2', null, L(`${who}, do you want a union here?`, `${who}, ¿quieres un sindicato aquí?`)), p(L('The other phone\'s screen never says what you picked.', 'La pantalla del otro teléfono nunca dice qué elegiste.')), btn(L('Yes, quietly', 'Sí, en silencio'), () => onPick(true)), btn(L('Not now', 'Ahora no'), () => onPick(false), 'alt')];
  const signAsk = (full, onSign, onSkip) => [h('h2', null, L(`Give your name, ${full}?`, `¿Dar tu nombre, ${full}?`)), p(L(`It stays locked until ${NAMES_GOAL} people have signed. Then it takes both of your phones to open the names.`, `Queda bajo llave hasta que firmen ${NAMES_GOAL} personas. Después hacen falta los dos teléfonos para abrir los nombres.`)), holdBtn(L('Hold to sign', 'Mantén presionado para firmar'), onSign), btn(L('Not yet', 'Todavía no'), onSkip, 'alt')];
  const notYet = () => sheet(h('h2', null, L('Not yet', 'Todavía no')), p(L('Not enough people said yes. Nobody was named, and neither screen says how many did.', 'No dijeron que sí suficientes personas. No se nombró a nadie, y ninguna pantalla dice cuántos fueron.')), again());
  const again = () => btn(L('Start over', 'Empezar de nuevo'), () => { reset(); draw(); }, 'alt');
  const honest = () => muted(L('One thing this test can\'t show: Rosa\'s phone is also playing the server here, so the phone itself could work out Theo\'s answer. In a real version a mailbox sits between you.', 'Algo que esta prueba no puede mostrar: el teléfono de Rosa también hace de servidor, así que podría deducir la respuesta de Theo. En una versión real hay un buzón entre ustedes.'));

  const S = {
    pick: () => [h('h1', null, L('Two phones, side by side', 'Dos teléfonos, lado a lado')), p(L('Put this app on both phones. You\'ll each play a made-up sandwich shop worker.', 'Instala esta app en los dos teléfonos. Cada quien juega a ser un trabajador inventado de una tienda de sándwiches.')), h('h3', null, L('Which phone is this?', '¿Cuál es este teléfono?')),
      btn(L('This one starts it (Rosa)', 'Este empieza (Rosa)'), () => { T.role = 'host'; return run(L('Three pretend coworkers are joining Rosa…', 'Tres compañeros inventados se unen a Rosa…'), 'pick', async (s) => { await boot(); T.me = await Host.create(s); T.ticket = null; return 'ticket'; }); }),
      btn(L('This one joins (Theo)', 'Este se une (Theo)'), async () => { T.role = 'guest'; await boot(); T.me = new Guest(); go('g-ticket'); }, 'alt'), note(), btn(L('Back', 'Atrás'), () => { reset(); leave(); }, 'txt')],
    busy: () => sheet(h('h3', { 'aria-live': 'polite' }, T.text), h('.bar', null, h('i', { id: 'two-bar' })), muted(L('Your phone is doing the math. This can take a few seconds.', 'Tu teléfono está haciendo los cálculos. Puede tardar unos segundos.'))),

    // Rosa's phone
    ticket: () => {
      if (!T.ticket || Date.now() > T.ends) { T.ticket = T.me.newTicket(Date.now()); T.ends = Date.now() + TICKET_SECONDS * 1000; }
      const left = h('b', null, ''), next = btn(L('Theo\'s phone shows a code', 'El teléfono de Theo muestra un código'), () => go('answer')), box = sheet(h('h2', null, L('Let Theo scan this', 'Deja que Theo escanee esto')), code(KIND.ticket, T.ticket), p(L('It dies in ', 'Caduca en '), left, L('. It doesn\'t say who you are or where you work.', '. No dice quién eres ni dónde trabajas.')), next);
      const tick = () => { if (!left.isConnected && left.textContent) return; const s = Math.ceil((T.ends - Date.now()) / 1000); if (s <= 0) { box.replaceChildren(h('h2', null, L('That code ran out', 'Ese código caducó')), p(L('It only lives for a minute, so a photo of it is no use later.', 'Solo dura un minuto, así que una foto no sirve después.')), btn(L('New code', 'Código nuevo'), () => go('ticket'))); return; } left.textContent = L(`${s} seconds`, `${s} segundos`); setTimeout(tick, 500); }; tick(); return box;
    },
    answer: () => scanning(L('Now scan Theo\'s phone', 'Ahora escanea el teléfono de Theo'), KIND.answer, (d) => { try { T.me.takeAnswer(d, Date.now()); go('words'); } catch (e) { T.ends = 0; go('ticket', trouble(e.message)); } }, 'ticket'),
    words: () => sheet(h('h2', null, L('Do both phones show the same words?', '¿Los dos teléfonos muestran las mismas palabras?')), h('.words.huge', { lang: 'en' }, T.me.words.join(' ')), p(L('Look at Theo\'s screen yourself. If the words match, it really is the phone in front of you.', 'Mira tú la pantalla de Theo. Si las palabras coinciden, de verdad es el teléfono que tienes enfrente.')),
      btn(L('Yes, they match', 'Sí, coinciden'), () => run(L('Letting Theo in…', 'Dejando entrar a Theo…'), 'ticket', async (s) => { await s(.3); T.code = await T.me.welcome(); return 'welcome'; })), btn(L('No, stop', 'No, parar'), () => { T.me.dropAnswer(); T.ends = 0; go('ticket', L('Good call. Nobody was let in.', 'Bien hecho. No entró nadie.')); }, 'alt')),
    welcome: () => showing(L('Theo is in. Let him scan the room', 'Theo ya entró. Que escanee la sala'), L('His phone checks everyone who joined, so it doesn\'t have to trust yours.', 'Su teléfono comprueba a todos los que entraron, así no tiene que confiar en el tuyo.'), KIND.welcome, T.code, L('Theo\'s phone says he\'s in', 'El teléfono de Theo dice que ya entró'), 'ask'),
    ask: () => sheet(...yesNo('Rosa', (y) => { T.me.sayYes(y); go('reply'); })),
    reply: () => scanning(L('Scan Theo\'s answer', 'Escanea la respuesta de Theo'), KIND.reply, (d) => run(L('Mixing the answers…', 'Mezclando las respuestas…'), 'reply', async (s) => { T.me.takeReply(d); T.code = await T.me.results(s); return 'results'; })),
    results: () => { const met = T.me.phone.goalMet(); return [showing(met ? L('Enough people are in', 'Ya somos suficientes') : L('Not yet', 'Todavía no'), met ? L('Let Theo scan this, so his phone can check it too. Nobody\'s name is in it.', 'Deja que Theo escanee esto para que su teléfono también lo compruebe. No lleva el nombre de nadie.') : L('Let Theo scan this. It only says "not yet".', 'Deja que Theo escanee esto. Solo dice "todavía no".'), KIND.results, T.code, L('Theo\'s phone checked it', 'El teléfono de Theo lo comprobó'), met ? 'sign' : 'end')]; },
    sign: () => sheet(...signAsk('Rosa Delgado', () => run(L('Locking your name…', 'Guardando tu nombre bajo llave…'), 'sign', async (s) => { await s(.4); await T.me.sign('Rosa Delgado'); return 'name'; }), async () => { await T.me.sign(null); go('name'); })),
    name: () => scanning(L('Scan Theo\'s phone again', 'Escanea otra vez el teléfono de Theo'), KIND.name, (d) => run(L('Two pretend coworkers are signing too…', 'Dos compañeros inventados también firman…'), 'name', async (s) => { await T.me.takeName(d); const r = await T.me.cards(s); T.code = r.data; T.have = r.have; return 'cards'; })),
    cards: () => (T.have < NAMES_GOAL ? showing(L('The names stay locked', 'Los nombres siguen bajo llave'), L(`It takes ${NAMES_GOAL} signed names, and there aren't enough. Nobody can open them, not even with both phones.`, `Hacen falta ${NAMES_GOAL} nombres firmados y no hay suficientes. Nadie puede abrirlos, ni con los dos teléfonos.`), KIND.cards, T.code, L('Theo\'s phone saw it', 'El teléfono de Theo lo vio'), 'end')
      : showing(L('The locked names', 'Los nombres bajo llave'), L('Your phone holds one key. Theo\'s holds another. Let him scan these, then he can turn his.', 'Tu teléfono tiene una llave y el de Theo otra. Que escanee esto y luego podrá girar la suya.'), KIND.cards, T.code, L('Theo turned his key', 'Theo giró su llave'), 'key')),
    key: () => scanning(L('Scan Theo\'s key', 'Escanea la llave de Theo'), KIND.key, (d) => run(L('Two keys, turning together…', 'Dos llaves, girando juntas…'), 'key', async (s) => { await s(.5); T.names = await T.me.openWith(d); return 'end'; }), 'cards'),
    end: () => (T.names ? [sheet(h('h1', null, L('The names are open.', 'Los nombres están abiertos.')), h('.names', null, T.names.map((n) => h('span', null, n))), p(L('It took two phones, in the same place, after enough people signed.', 'Hicieron falta dos teléfonos, en el mismo lugar, después de que firmaran suficientes personas.')), again()), honest()] : T.have ? [sheet(h('h2', null, L('Nobody was named', 'Nadie quedó expuesto')), p(L('The names that were signed stay locked for good.', 'Los nombres firmados se quedan bajo llave.')), again()), honest()] : [notYet(), honest()]),

    // Theo's phone
    'g-ticket': () => scanning(L('Scan Rosa\'s phone', 'Escanea el teléfono de Rosa'), KIND.ticket, (d) => { try { T.me = new Guest(); T.code = T.me.takeTicket(d); go('g-answer'); } catch (e) { go('g-ticket', trouble(e.message)); } }),
    'g-answer': () => sheet(h('h2', null, L('Let Rosa scan this', 'Deja que Rosa escanee esto')), code(KIND.answer, T.code), p(L('Then compare. Rosa\'s phone must show these same words:', 'Después comparen. El teléfono de Rosa debe mostrar estas mismas palabras:')), h('.words.huge', { lang: 'en' }, T.me.words.join(' ')), btn(L('They match', 'Coinciden'), () => go('g-welcome')), btn(L('They don\'t match', 'No coinciden'), () => go('g-ticket', L('Good call. Scan Rosa\'s new code.', 'Bien hecho. Escanea el código nuevo de Rosa.')), 'alt')),
    'g-welcome': () => scanning(L('Scan Rosa\'s phone again', 'Escanea otra vez el teléfono de Rosa'), KIND.welcome, (d) => run(L('Checking everyone in the room…', 'Comprobando a todos los de la sala…'), 'g-welcome', async (s) => { await T.me.takeWelcome(d, s); return 'g-ask'; }), 'g-answer'),
    'g-ask': () => sheet(h('p.fine', null, L('You\'re in. Your phone checked all 5 people.', 'Ya entraste. Tu teléfono comprobó a las 5 personas.')), ...yesNo('Theo', (y) => run(L('Hiding your answer…', 'Escondiendo tu respuesta…'), 'g-ask', async (s) => { await s(.4); T.code = await T.me.reply(y); return 'g-reply'; }))),
    'g-reply': () => showing(L('Let Rosa scan your answer', 'Deja que Rosa escanee tu respuesta'), L('It looks the same whether you said yes or not now.', 'Se ve igual si dijiste que sí o que ahora no.'), KIND.reply, T.code, L('Rosa\'s phone shows a new code', 'El teléfono de Rosa muestra un código nuevo'), 'g-results'),
    'g-results': () => scanning(L('Scan the room\'s answers', 'Escanea las respuestas de la sala'), KIND.results, (d) => run(L('Checking every yes…', 'Comprobando cada sí…'), 'g-results', async (s) => ((await T.me.takeResults(d, s)) ? 'g-met' : 'g-end')), 'g-reply'),
    'g-met': () => sheet(h('h1', null, L('Enough people are in.', 'Ya somos suficientes.')), p(L('Your phone checked every yes itself', 'Tu teléfono comprobó cada sí'), T.me.found ? L(', and found yours in the pile.', ' y encontró el tuyo.') : '.', L(' It can\'t tell whose the others are.', ' No puede saber de quién son los demás.')), h('hr'), ...signAsk('Theo Marsh', () => run(L('Locking your name…', 'Guardando tu nombre bajo llave…'), 'g-met', async (s) => { await s(.4); T.code = await T.me.name('Theo Marsh'); return 'g-name'; }), () => run(L('Hiding your answer…', 'Escondiendo tu respuesta…'), 'g-met', async (s) => { await s(.4); T.code = await T.me.name(null); return 'g-name'; }))),
    'g-name': () => showing(L('Let Rosa scan this', 'Deja que Rosa escanee esto'), L('It looks the same whether you signed or not.', 'Se ve igual si firmaste o no.'), KIND.name, T.code, L('Rosa\'s phone shows a new code', 'El teléfono de Rosa muestra un código nuevo'), 'g-cards'),
    'g-cards': () => scanning(L('Scan the locked names', 'Escanea los nombres bajo llave'), KIND.cards, (d) => run(L('Checking each locked name…', 'Comprobando cada nombre bajo llave…'), 'g-cards', async (s) => { T.have = await T.me.takeCards(d, s); return T.have ? 'g-turn' : 'g-end'; }), 'g-name'),
    'g-turn': () => sheet(h('h2', null, L('You hold one of the keys', 'Tienes una de las llaves')), p(L(`${T.have} people signed. The names only open if you turn your key too.`, `Firmaron ${T.have} personas. Los nombres solo se abren si tú también giras tu llave.`)), holdBtn(L('Hold to turn your key', 'Mantén presionado para girar tu llave'), () => run(L('Turning your key…', 'Girando tu llave…'), 'g-turn', async () => { T.code = T.me.turnKey(); return 'g-key'; })), btn(L('No, leave them locked', 'No, déjalos bajo llave'), () => { T.kept = true; go('g-end'); }, 'alt')),
    'g-key': () => showing(L('Let Rosa scan your key', 'Deja que Rosa escanee tu llave'), L('Only her phone can use it.', 'Solo su teléfono puede usarla.'), KIND.key, T.code, L('Rosa\'s phone opened the names', 'El teléfono de Rosa abrió los nombres'), 'g-end'),
    'g-end': () => (T.kept ? [sheet(h('h2', null, L('The names stay locked', 'Los nombres siguen bajo llave')), p(L('Rosa can\'t open them without you.', 'Rosa no puede abrirlos sin ti.')), again()), honest()] : T.have ? [sheet(h('h1', null, L('You did it.', 'Lo lograron.')), p(L('Two phones met, checked each other, and opened the names together. Nothing went over the internet.', 'Dos teléfonos se conocieron, se comprobaron y abrieron los nombres juntos. Nada pasó por internet.')), again()), honest()] : T.me.phone.goalMet() ? [sheet(h('h2', null, L('The names stay locked', 'Los nombres siguen bajo llave')), p(L('Not enough people signed, so nobody can open them.', 'No firmaron suficientes personas, así que nadie puede abrirlos.')), again()), honest()] : [notYet(), honest()]),
  };
  // Leaving the app closes the camera; coming back opens it again on the same step.
  document.addEventListener('visibilitychange', () => { if (!T.role || T.step === 'busy') return; if (document.hidden) { T.wasScanning = !!cam.off; cam.stop(); } else if (T.wasScanning) { T.wasScanning = false; draw(); } });
  reset();
  return {
    view() { cam.stop(); bright(false); const v = S[T.step](), out = [where(), T.step === 'pick' ? null : note(), ...[v].flat()]; if (!['pick', 'busy', 'end', 'g-end'].includes(T.step)) out.push(quit()); return out.filter(Boolean); },
    back() { if (T.step === 'pick') { reset(); return false; } if (!T.sure) { T.sure = true; draw(); window.scrollTo(0, 9999); } return true; }, // the back button never throws a test away by accident
    get T() { return T; },
  };
}
