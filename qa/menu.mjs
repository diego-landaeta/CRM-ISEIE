// Diez rondas del menú con todo a la vista y «Fijar arriba». Base desechable de la CI, datos inventados.
import fs from 'node:fs'; import { createRequire } from 'node:module';
const { chromium } = createRequire(process.cwd() + '/package.json')('@playwright/test');
const [CRM, OUT] = process.argv.slice(2); const BASE = CRM === '360' ? '/crm' : ''; const ORG = 'http://localhost:5173'; fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch(); let malas = 0; const arbol = {};
async function sesion(rol, o = {}) {
  const ctx = await b.newContext({ viewport: { width: o.w || 1280, height: o.h || 800 }, colorScheme: o.tema || 'light', locale: 'es-ES' });
  await ctx.addInitScript((t) => { localStorage.setItem('crm_theme', t); localStorage.setItem('theme', t); }, o.tema || 'light');
  let r; for (let i = 0; i < 4; i++) { r = await ctx.request.post(`${ORG}${BASE}/api/auth/login`, { data: { email: `qa-${rol}@ejemplo.test`, password: process.env.QA_PASS } }); if (r.ok()) break; await new Promise((x) => setTimeout(x, 3000)); }
  if (!r.ok()) throw new Error(`no entra ${rol}: ${r.status()}`);
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.err = []; p.on('pageerror', (e) => p.err.push(e.message.slice(0, 140))); return p;
}
async function ir(p, ruta) {
  await p.goto(ORG + BASE + ruta, { waitUntil: 'domcontentloaded', timeout: 25000 }); await p.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await p.waitForTimeout(400);
  for (let i = 0; i < 3; i++) { const n = p.getByRole('button', { name: /^(Ahora no|Entendido|Saltar|Omitir|Cerrar aviso)$/ }).locator('visible=true').first(); if (!(await n.count())) break; await n.click().catch(() => {}); await p.waitForTimeout(250); }
}
const foto = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
const ronda = async (n, t, fn) => { const f = []; const ok = (c, m) => { if (!c) f.push(m); }; try { await fn(ok); } catch (e) { f.push('no se pudo probar: ' + e.message.split('\n')[0].slice(0, 200)); } malas += f.length; console.log(`RONDA ${n} · ${t} · ${f.length ? 'FALLA: ' + f.join(' | ') : 'LIMPIA'}`); };
const lado = (p) => p.locator('aside').locator('visible=true').first();
const bloques = async (p) => { for (const n of ['Captación', 'Más', 'Comercial', 'Dinero', 'Alumnos y campus', 'Registros']) { const x = lado(p).getByRole('button', { name: new RegExp(`^${n}\\s*\\d*$`) }).first(); if (await x.count() && await x.getAttribute('aria-expanded') === 'false') await x.click(); } };
const flechas = async (p) => { for (let i = 0; i < 40; i++) { const x = lado(p).locator('button[aria-label^="Pantallas de"][aria-expanded=false]').first(); if (!(await x.count())) break; await x.click(); } };
const enlaces = (p) => lado(p).evaluate((a) => [...a.querySelectorAll('nav a, a')].map((x) => ({ n: x.innerText.trim(), h: x.getAttribute('href') })).filter((x) => x.n && x.h));
const guardado = (p) => p.waitForResponse((r) => /\/users\/\d+\/views/.test(r.url()) && r.request().method() === 'PATCH');
const fijar = async (p, n) => { const x = lado(p).getByRole('button', { name: `Fijar «${n}» arriba` }).first(); await x.scrollIntoViewIfNeeded(); await x.hover({ force: true }); const g = guardado(p); await x.click(); const r = await g; await p.waitForTimeout(700); return r.status(); };
const fijadas = async (p) => { const f = lado(p).getByTestId('menu-fijado'); return (await f.count()) ? (await f.locator('a').allInnerTexts()).map((x) => x.trim()) : []; };
const cabe = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const d = await sesion('superadmin', { h: 1000 });
await ronda(1, 'Dirección: Links de pago a la vista y todo desplegable', async (ok) => {
  await ir(d, '/'); await foto(d, '1a-direccion'); ok((await enlaces(d)).some((x) => x.n === 'Links de pago'), 'Links de pago no está a la vista'); await bloques(d); await flechas(d); const l = await enlaces(d); ok(l.length > 40, `solo ${l.length} enlaces`); arbol.superadmin = l; await foto(d, '1b-direccion-todo'); ok(await cabe(d) <= 1, 'se sale por la derecha');
});
await ronda(2, 'Fijar y que siga tras recargar y en otro ordenador', async (ok) => {
  ok(await fijar(d, 'Links de pago') === 200, 'no se guardó'); ok((await fijadas(d))[0] === 'Links de pago', 'no sale arriba'); await ir(d, '/'); ok((await fijadas(d))[0] === 'Links de pago', 'se perdió al recargar'); const o = await sesion('superadmin'); await ir(o, '/'); ok((await fijadas(o))[0] === 'Links de pago', 'no sale en otro ordenador'); await o.context().close();
});
await ronda(3, 'Varias: lo último arriba, y quitar', async (ok) => {
  await bloques(d); await flechas(d); const con = await lado(d).locator('button[aria-label^="Fijar «"]').evaluateAll((l) => l.map((x) => x.getAttribute('aria-label').match(/«(.+)»/)[1])); const dos = con.filter((x) => /Facturación|Impagos|Comisiones/.test(x)).slice(0, 2); for (const x of dos) await fijar(d, x);
  let f = await fijadas(d); ok(f[0]?.startsWith(dos[dos.length - 1].slice(0, 7)) && f.length === dos.length + 1, 'orden: ' + f.join(',')); await d.evaluate(() => document.querySelector('[data-testid=menu-fijado]').scrollIntoView()); await foto(d, '3-fijado-direccion');
  const g = guardado(d); await lado(d).getByTestId('menu-fijado').locator('button').first().click({ force: true }); await g; await d.waitForTimeout(700); f = await fijadas(d); ok(f.length === dos.length, 'no se quitó');
});
await ronda(4, 'Lo fijado abre su pantalla y se marca', async (ok) => { await lado(d).getByTestId('menu-fijado').getByRole('link', { name: 'Links de pago' }).click(); await d.waitForTimeout(1200); ok(d.url().endsWith('/links-pago'), 'no abre'); ok(await lado(d).getByTestId('menu-fijado').locator('a[aria-current=page]').count() === 1, 'no se marca'); await foto(d, '4-links'); });
const g = await sesion('gestor');
await ronda(5, 'Gestora', async (ok) => { await ir(g, '/'); await foto(g, '5a-gestora'); const l = await enlaces(g); ok(l.some((x) => x.n === 'Links de pago'), 'sin Links de pago'); await fijar(g, 'Links de pago'); await foto(g, '5b-gestora-fijado'); await bloques(g); await flechas(g); arbol.gestor = await enlaces(g); await foto(g, '5c-gestora-todo'); });
const r = await sesion('tutor_redactor');
await ronda(6, 'Tutor redactor: todo a la vista de serie y ningún apartado sin acceso', async (ok) => {
  await ir(r, '/'); await foto(r, '6a-redactor'); const l = await enlaces(r); arbol.tutor_redactor = l; for (const q of ['tareas', 'consultas', 'mis-cursos/campus', 'mi-factura', 'moodle/subir']) ok(l.some((x) => x.h.includes(q)), `falta ${q}`); ok(await lado(r).locator('button[aria-label^="Pantallas de"][aria-expanded=false]').count() === 0, 'hay entradas recogidas');
  ok(l.some((x) => x.n === 'Mi factura'), 'no dice Mi factura');
  for (const x of l) { const ruta = x.h.replace(BASE, '') || '/'; await ir(r, ruta); const t = await r.evaluate(() => (document.querySelector('main') || document.body).innerText); ok(!/no tienes (acceso|permiso)|página no encontrada|algo ha fallado/i.test(t) && t.trim().length > 15, `${x.n} (${ruta}) no se abre`); await foto(r, `6-red-${ruta.replace(/\W+/g, '-')}`); }
  ok(!r.err.length, r.err.join(' / '));
});
await ronda(7, 'Modo oscuro', async (ok) => { const o = await sesion('gestor', { tema: 'dark' }); await ir(o, '/'); ok((await fijadas(o)).includes('Links de pago'), 'sin lo fijado'); await flechas(o); await foto(o, '7-oscuro'); await o.context().close(); });
await ronda(8, 'Menú plegado a iconos', async (ok) => { await d.keyboard.press('Control+b'); await d.waitForTimeout(500); ok(await lado(d).getByTestId('menu-fijado').locator('a').count() >= 1, 'sin lo fijado'); ok(await lado(d).locator('button[aria-label^="Pantallas de"]').count() === 0, 'salen flechas'); await foto(d, '8-plegado'); await d.keyboard.press('Control+b'); });
await ronda(9, 'Móvil: lo fijado, lo primero de «Más»', async (ok) => { const m = await sesion('gestor', { w: 390, h: 844 }); await ir(m, '/'); await m.getByRole('button', { name: /^Más/ }).last().click(); await m.waitForTimeout(700); ok(await m.getByTestId('menu-fijado').locator('visible=true').getByText('Links de pago').count() > 0, 'no sale en el Más'); ok(await cabe(m) <= 1, 'se sale'); await foto(m, '9-movil'); await m.context().close(); });
await ronda(10, 'Si no se puede guardar, avisa y vuelve atrás; y con el teclado', async (ok) => {
  await g.route(/\/users\/\d+\/views/, (x) => x.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false,"error":"x"}' })); const antes = await fijadas(g); await g.getByTestId('menu-fijado').locator('button').first().click({ force: true }); await g.waitForTimeout(1500); ok((await fijadas(g)).join() === antes.join(), 'no volvió atrás'); ok(await g.getByText('No se pudo guardar').count() > 0, 'no avisa');
  const f = lado(g).locator('button[aria-label^="Fijar «"]').first(); await f.focus(); await g.keyboard.press('Shift+Tab'); await g.keyboard.press('Tab'); await g.waitForTimeout(300); ok(await f.evaluate((x) => getComputedStyle(x).opacity) === '1', 'la chincheta no se ve con el teclado');
});
// Una captura de cada pantalla de dirección, para la presentación.
await d.setViewportSize({ width: 1280, height: 800 }); for (const x of arbol.superadmin || []) { const ruta = x.h.replace(BASE, '') || '/'; await ir(d, ruta).catch(() => {}); await foto(d, `p-${ruta.replace(/\W+/g, '-')}`).catch(() => {}); }
fs.writeFileSync(`${OUT}/arbol.json`, JSON.stringify(arbol, null, 1)); await b.close(); console.log(malas ? `FALLOS ${malas}` : 'LAS DIEZ, LIMPIAS'); process.exit(malas ? 1 : 0);
