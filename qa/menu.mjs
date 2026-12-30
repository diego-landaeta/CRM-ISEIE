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

// Fotos para la presentación: Links de pago con datos inventados y el menú de cada perfil con algo fijado.
const L = (id, lead_nombre, product_nombre, importe, estado, quien, o = {}) => ({ id, project_id: 1, project_nombre: 'Campus de ejemplo', lead_id: id, lead_nombre, conversion_id: id, venta_producto_nombre: product_nombre, product_id: 5, product_nombre, created_by: 2, creado_por_nombre: quien, precio_catalogo: String(importe), importe: String(importe), descuento_pct: '0', moneda: 'EUR', modalidad: 'unico', estado, url: 'https://ejemplo.test/' + id, caduca_el: '2027-01-08T10:00:00Z', pagado_el: estado === 'pagado' ? '2026-12-29T10:00:00Z' : null, anulado_por_nombre: null, anulado_el: null, motivo_anulacion: null, created_at: '2026-12-28T10:00:00Z', ...o });
const LISTA = [L(1, 'Lucía Torres Gil', 'Máster en Psicología Clínica', 1800, 'abierto', 'Laura Méndez', { modalidad: 'cuotas', num_cuotas: 10, importe_cuota: '180.00' }), L(2, 'Raúl Medina Paz', 'Curso de Atención Temprana', 320, 'creado', 'Laura Méndez'), L(3, 'Elena Vázquez Mora', 'Experto en Terapia Familiar', 640, 'pagado', 'Clara Montes'), L(4, 'Sergio Molina Cano', 'Curso de Psicología Infantil', 290, 'pagado', 'Laura Méndez')];
const F = (nombre, creados, abiertos, pagados, cobrado) => ({ nombre, creados, abiertos, pagados, pct_abiertos: Math.round(abiertos / creados * 100), pct_pagados: Math.round(pagados / creados * 100), cobrado, cuotas_cobradas: pagados, cuotas_fallidas: 0, cuotas_pendientes: 3 });
const EMB = { desde: '2026-12-01', hasta: '2026-12-31', total: F('Total', 20, 16, 12, 6840), por_gestora: [{ ...F('Laura Méndez', 12, 10, 8, 4520), user_id: 2 }, { ...F('Clara Montes', 8, 6, 4, 2320), user_id: 3 }], por_campus: [{ ...F('Campus de ejemplo', 20, 16, 12, 6840), project_id: 1 }] };
const pon = (rt, data, mas = {}) => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data, ...mas }) });
for (const [rol, tema] of [['superadmin', 'light'], ['gestor', 'light'], ['gestor', 'dark']]) {
  const p = await sesion(rol, { tema });
  await p.route((u) => /\/api\/links-pago(\/|$)/.test(u.pathname), (rt) => { const r = new URL(rt.request().url()).pathname.replace(/^.*\/api\/links-pago/, ''); if (r === '') return pon(rt, LISTA, { pagination: { total: 4, page: 1, limit: 25, totalPages: 1 } }); if (r === '/embudo') return pon(rt, EMB); if (r === '/conectar-stripe') return pon(rt, null); return pon(rt, []); });
  await ir(p, '/links-pago'); if (!(await fijadas(p)).includes('Links de pago')) await fijar(p, 'Links de pago'); await p.mouse.move(900, 780); await p.waitForTimeout(400); await foto(p, `links-${rol}-${tema}`); console.log(rol, tema, (await fijadas(p)).join(','), p.err.join('/'));
  if (tema === 'light') { await ir(p, '/'); await flechas(p); await p.mouse.move(900, 780); await p.evaluate(() => document.querySelector('[data-testid=menu-fijado]').scrollIntoView()); await foto(p, `menu-${rol}`); }
}
const t = await sesion('tutor_redactor'); await ir(t, '/tareas'); await fijar(t, 'Mi campus').catch(() => {}); await t.mouse.move(900, 780); await t.waitForTimeout(300); await foto(t, 'menu-tutor_redactor'); for (const r of ['mis-cursos/campus', 'consultas', 'moodle/subir', 'mi-factura']) { await ir(t, '/' + r); await foto(t, 'red-' + r.replace(/\W/g, '-')); }
await b.close(); console.log('FOTOS HECHAS');
