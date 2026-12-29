// Two phones, side by side, in one test: each page's "camera" is a slightly crooked, blurry, noisy view of the other page's screen.
//   node test/two.mjs            both say yes, both sign, both turn a key
//   node test/two.mjs no         both say not now
//   node test/two.mjs unsigned   both say yes, nobody real signs
//   node test/two.mjs far        the first run, with the phones held further apart
//   node test/two.mjs es         the first run, in Spanish
import chromium from '@sparticuz/chromium'; import { chromium as pw } from 'playwright-core'; import path from 'node:path'; import fs from 'node:fs';
const how = process.argv[2] || 'yes', es = how === 'es', out = `build/shots/two-${how}`; fs.mkdirSync(out, { recursive: true });
const b = await pw.launch({ executablePath: await chromium.executablePath(), args: ['--no-sandbox', '--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader'], headless: true });
const errs = [], net = [], T0 = Date.now(), log = (s) => console.log(((Date.now() - T0) / 1000).toFixed(1), s);
const phone = async (who, tilt) => {
  const c = await b.newContext({ viewport: { width: 393, height: 830 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'en-US' }), pg = await c.newPage(); pg.who = who; pg.n = 0;
  pg.on('pageerror', (e) => errs.push(who + ' ' + e)); pg.on('console', (m) => m.type() === 'error' && errs.push(who + ' ' + m.text())); pg.on('request', (r) => /^https?:/.test(r.url()) && net.push(r.url()));
  await pg.addInitScript(([tilt, es, how]) => {
    if (es) try { localStorage.es = '1'; } catch { /* fine */ }
    const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720; const g = cv.getContext('2d'); g.fillRect(0, 0, 1280, 720); window.eyes = 0;
    navigator.mediaDevices.getUserMedia = async () => { window.eyes++; const s = cv.captureStream(15), t = s.getTracks()[0], stop = t.stop.bind(t); t.stop = () => { window.eyes--; stop(); }; return s; };
    window.see = async (url, aim) => { const im = new Image(); im.src = url; await im.decode(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#3a352f'; g.fillRect(0, 0, 1280, 720); g.filter = 'blur(0.7px) brightness(.92)'; const k = (how === 'far' ? 330 : 560) / 330; g.setTransform(k * Math.cos(tilt), k * Math.sin(tilt), -k * Math.sin(tilt + .03), k * Math.cos(tilt), 640, 360); g.drawImage(im, -aim.x, -aim.y, 393, 830); g.filter = 'none'; g.setTransform(1, 0, 0, 1, 0, 0); for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},.25)`; g.fillRect(Math.random() * 1280, Math.random() * 720, 2, 2); } };
  }, [tilt, es, how]);
  await pg.goto('file://' + path.resolve('build/assets/index.html')); return pg;
};
const rosa = await phone('rosa', .07), theo = await phone('theo', -.09);
let on = true; const watch = (async () => { while (on) { for (const [a, z] of [[rosa, theo], [theo, rosa]]) { if (on && await a.evaluate(() => window.eyes > 0).catch(() => 0)) { const aim = await z.evaluate(() => { const c = document.querySelector('canvas.code'); if (!c) return { x: 196, y: 415 }; if (c.getBoundingClientRect().top < 0 || c.getBoundingClientRect().bottom > innerHeight) c.scrollIntoView(); const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }).catch(() => ({ x: 196, y: 415 })); const j = await z.screenshot({ type: 'jpeg', quality: 80 }).catch(() => null); if (j) await a.evaluate(([u, aim]) => window.see(u, aim), ['data:image/jpeg;base64,' + j.toString('base64'), aim]).catch(() => {}); } } await new Promise((r) => setTimeout(r, 15)); } })();
const at = (pg, step) => pg.waitForFunction((s) => window.LAB.T.step === s, step, { timeout: 40000 }).catch(async () => { await pg.screenshot({ path: `${out}/STUCK-${pg.who}.png` }); throw new Error(`${pg.who} never reached ${step}, is at ${await pg.evaluate(() => LAB.T.step + ' ' + document.querySelector('main').innerText)}`); });
const shot = async (pg, name) => { const o = await pg.evaluate(() => { scrollTo(0, 0); return document.documentElement.scrollWidth - innerWidth; }); if (o > 0) errs.push(`overflow ${name} ${o}`); await pg.waitForTimeout(350); await pg.screenshot({ path: `${out}/${pg.who}-${String(++pg.n).padStart(2, '0')}-${name}.png` }); };
const press = async (pg, i) => { await pg.locator('main .btn').nth(i).click(); }; // by place, so the same run works in both languages
const hold = async (pg) => { const x = pg.locator('.hold'); await x.scrollIntoViewIfNeeded(); const r = await x.boundingBox(); await pg.mouse.move(r.x + 40, r.y + 20); await pg.mouse.down(); await pg.waitForTimeout(2000); await pg.mouse.up(); };
try {
  for (const pg of [rosa, theo]) { await press(pg, 1); await at(pg, 'pick'); } await shot(rosa, 'pick');
  await press(rosa, 0); await at(rosa, 'ticket'); log('room made'); await shot(rosa, 'ticket'); await press(theo, 1); await at(theo, 'g-ticket'); await at(theo, 'g-answer'); log('theo scanned'); await shot(theo, 'answer');
  await press(rosa, 0); await at(rosa, 'answer'); await shot(rosa, 'camera'); await at(rosa, 'words'); const w = await Promise.all([rosa, theo].map((x) => x.locator('.huge').innerText())); log('words: ' + w.join(' / ')); if (w[0] !== w[1]) errs.push('the words differ'); await shot(rosa, 'words');
  await press(rosa, 0); await at(rosa, 'welcome'); await shot(rosa, 'welcome'); await press(theo, 0); await at(theo, 'g-ask'); log('theo is in'); await shot(theo, 'ask');
  await press(rosa, 0); await at(rosa, 'ask'); const yes = how === 'no' ? 1 : 0; await press(rosa, yes); await press(theo, yes); await at(theo, 'g-reply'); await shot(theo, 'reply'); await at(rosa, 'results'); log('rosa mixed the answers'); await shot(rosa, 'results');
  await press(theo, 0);
  if (how === 'no') { await at(theo, 'g-end'); await shot(theo, 'end'); await press(rosa, 0); await at(rosa, 'end'); await shot(rosa, 'end'); if (await rosa.evaluate(() => LAB.T.me.phone.goalMet() || LAB.T.me.log.some((e) => e.t === 'yes'))) errs.push('something got out'); }
  else {
    await at(theo, 'g-met'); log('theo checked every yes'); await shot(theo, 'met'); await press(rosa, 0); await at(rosa, 'sign'); await shot(rosa, 'sign');
    if (how === 'unsigned') { await press(rosa, 1); await press(theo, 1); } else { await hold(rosa); await hold(theo); }
    await at(theo, 'g-name'); await at(rosa, 'cards'); log('names locked'); await shot(rosa, 'cards'); await press(theo, 0);
    if (how === 'unsigned') { await at(theo, 'g-end'); await shot(theo, 'end'); await press(rosa, 0); await at(rosa, 'end'); await shot(rosa, 'end'); if (await rosa.evaluate(() => !!LAB.T.names)) errs.push('names opened too early'); }
    else { await at(theo, 'g-turn'); await shot(theo, 'turn'); await hold(theo); await at(theo, 'g-key'); await press(rosa, 0); await at(rosa, 'end'); log('opened: ' + (await rosa.evaluate(() => LAB.T.names.join(', ')))); await shot(rosa, 'end'); await press(theo, 0); await at(theo, 'g-end'); await shot(theo, 'end'); }
  }
} catch (e) { errs.push(e.message); }
on = false; await watch; console.log({ errs, net }); await b.close(); process.exit(errs.length || net.length ? 1 : 0);
