import chromium from '@sparticuz/chromium'; import { chromium as pw } from 'playwright-core'; import path from 'node:path'; import fs from 'node:fs';
const which = process.argv[2], es = process.argv[3] === 'es', out = `build/shots/${which}${es ? '-es' : ''}`; fs.mkdirSync(out, { recursive: true });
const b = await pw.launch({ executablePath: await chromium.executablePath(), args: ['--no-sandbox', '--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader'], headless: true });
const pg = await b.newPage({ viewport: { width: 393, height: 830 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true });
const errs = [], net = []; pg.on('pageerror', (e) => errs.push(String(e))); pg.on('console', (m) => m.type() === 'error' && errs.push(m.text())); pg.on('request', (r) => /^https?:/.test(r.url()) && net.push(r.url()));
if (process.argv.includes('nothreads')) await pg.addInitScript(() => { window.Worker = class { constructor() { throw new Error('no'); } }; });
await pg.goto('file://' + path.resolve('build/assets/index.html'));
let n = 0; const shot = async (name) => { await pg.waitForTimeout(700); const o = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (o > 0) errs.push(`overflow ${name} ${o}`); await pg.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png` }); };
const T0 = Date.now(), log = (s) => console.log(((Date.now() - T0) / 1000).toFixed(1), s);
const tap = async (t) => { await pg.getByRole('button', { name: t, exact: true }).first().click({ timeout: 60000 }); await pg.waitForTimeout(80); };
const idle = async () => { await pg.waitForFunction(() => !document.querySelector('.bar'), null, { timeout: 90000 }); };
const W = es ? { s: 'Empezar uno', q: 'Empezar en silencio', y: 'Sí, en silencio' } : { s: 'Start one', q: 'Start quietly', y: 'Yes, quietly' };
if (es) await tap('Español'); await shot('home'); await tap(W.s); await shot('where');
await pg.locator('.tile').nth(which === 'warehouse' ? 1 : 0).click(); await shot('before'); await tap(W.q); await pg.waitForSelector('.scene'); log('room'); await shot('rosa');
if (es) { await tap(W.y); await idle(); await shot('dentro'); await tap('Intenta romperla'); await shot('trucos'); await tap('Qué sigue'); await shot('sigue'); console.log({ errs, net }); await b.close(); process.exit(errs.length || net.length ? 1 : 0); }
await tap('Yes, quietly'); await idle(); log('yes'); await tap('Bring in a coworker'); await shot('invite'); await tap('Theo scans it'); await shot('words'); await tap('Yes, they match'); await idle(); log('theo in'); await shot('theo');
await tap('Yes, and coworkers can see my name'); await shot('open'); await tap('Show my name'); await idle(); log('theo open'); await tap('They bring in the other three'); await idle(); log('three in'); await shot('imani');
await tap('Yes, quietly'); await idle(); await tap('Hand the phone to Priya'); if (which === 'shop') { await tap('Not now'); } else { await tap('Yes, quietly'); await idle(); }
await tap('Hand the phone to Kyle'); await shot('kyle'); await tap('Yes, quietly'); await idle();
if (which === 'warehouse') for (let i = 0; i < 3; i++) { await tap('Skip ahead one week'); await idle(); log('week ' + (i + 1)); await shot('week' + (i + 1)); }
const count = await pg.evaluate(() => LAB.S.phone.yesCount()); console.log('yes', count, 'met', await pg.evaluate(() => LAB.S.phone.goalMet()));
await shot('goal'); await tap('See the next step'); await shot('name');
const hold = async () => { await tap('Yes, sign with my name'); const h = pg.getByRole('button', { name: 'Hold to sign' }), bx = await h.boundingBox(); await pg.mouse.click(bx.x + 40, bx.y + 20); await pg.waitForTimeout(150); if (await pg.locator('.bar').count()) errs.push('a tap signed!'); if (n < 99) await shot('confirm'); await pg.mouse.move(bx.x + 40, bx.y + 20); await pg.mouse.down(); await pg.waitForTimeout(2000); await pg.mouse.up(); await idle(); };
await tap('Not yet').catch(() => {}); 
for (let i = 0; i < 4; i++) { const hand = pg.getByRole('button', { name: /^Hand the phone/ }); if (await hand.count()) await hand.click(); await pg.waitForTimeout(80); if (i < 3) await hold(); else if (await pg.getByRole('button', { name: 'Not yet', exact: true }).count()) await tap('Not yet'); }
if (which === 'warehouse') { await tap('Let everyone else decide'); await idle(); log('names checked'); }
await shot('keys'); await tap("Turn Rosa's key"); await tap("Turn Imani's key"); await idle(); await shot('opened'); console.log('opened', await pg.evaluate(() => LAB.S.opened.length));
await tap('What comes next in Colorado'); await shot('next'); await pg.evaluate(() => scrollTo(0, 9999)); await shot('next2');
await tap('Try to break it'); await shot('tricks'); if (which === 'shop') for (let i = 0; i < 7; i++) { await pg.locator('.row').nth(i).click(); await tap('Try it'); await pg.waitForSelector('.verdict', { timeout: 60000 }); if (!(await pg.locator('.verdict.b').count())) errs.push('trick ' + i + ' ' + await pg.locator('.sheet').innerText()); if (i === 0 || i === 2 || i === 6) await shot('trick' + i); log('trick ' + i); await tap('All tricks'); }
console.log({ errs, net }); await b.close(); process.exit(errs.length || net.length ? 1 : 0);
