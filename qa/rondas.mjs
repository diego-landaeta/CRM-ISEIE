// Corta la red en cada pantalla: tiene que salir el aviso y «Reintentar» tiene que recuperarla. NUEVO :5173 = con el arreglo; HOY :5174 = lo que hay en pruebas.
import fs from 'node:fs'; import { createRequire } from 'node:module';
const { chromium } = createRequire(process.cwd() + '/package.json')('@playwright/test');
const [CRM, , OUT] = process.argv.slice(2); const E = CRM === '360'; const BASE = E ? '/crm' : ''; fs.mkdirSync(OUT, { recursive: true });
const R = (E ? [['superadmin', '/prospectos/cola'], ['superadmin', '/prospectos/seguimiento'], ['superadmin', '/whatsapp'], ['superadmin', '/whatsapp/plantillas'], ['superadmin', '/captacion/whatsapp'], ['superadmin', '/captacion'], ['superadmin', '/conexion/asignacion-leads'], ['superadmin', '/finanzas/nominas'], ['superadmin', '/productos/arbol'], ['superadmin', '/clientes/matriculas/certificaciones?vista=consultas'], ['superadmin', '/clientes/matriculas'], ['superadmin', '/finanzas/facturas/plantillas'], ['tutor', '/mis-cursos/campus?vista=cursos']]
  : [['superadmin', '/leads/cola'], ['superadmin', '/leads/seguimiento'], ['superadmin', '/whatsapp'], ['superadmin', '/whatsapp/plantillas'], ['superadmin', '/captacion/whatsapp'], ['superadmin', '/forms'], ['superadmin', '/conexion/asignacion-leads'], ['superadmin', '/payroll'], ['superadmin', '/products/tree'], ['superadmin', '/matriculas/certificaciones?vista=consultas'], ['superadmin', '/matriculas'], ['superadmin', '/accounting/facturas/plantillas'], ['superadmin', '/accounting/facturas/configuracion'], ['superadmin', '/accounting/pagos-stripe'], ['superadmin', '/woocommerce'], ['tutor', '/mis-cursos/campus?vista=cursos']]);
const b = await chromium.launch(); const slug = (r) => r.replace(/\W+/g, '-').replace(/^-/, ''); let mal = 0;
const AVISO = /No se han podido leer/;
async function sesion(org, rol, w) {
  const ctx = await b.newContext({ viewport: { width: w, height: w < 500 ? 844 : 900 }, locale: 'es-ES' }); let r;
  for (let i = 0; i < 4; i++) { r = await ctx.request.post(`${org}${BASE}/api/auth/login`, { data: { email: `qa-${rol}@ejemplo.test`, password: process.env.QA_PASS } }); if (r.ok()) break; await new Promise((z) => setTimeout(z, 1500)); }
  if (!r.ok()) throw new Error(`no entra ${rol}: ${r.status()}`);
  const s = { ctx, org, corta: false, err: [] }; s.p = await ctx.newPage(); s.p.setDefaultTimeout(6000); s.p.on('pageerror', (e) => s.err.push(e.message.slice(0, 120)));
  await ctx.route((u) => u.pathname.includes('/api/') && !/\/auth\/|\/projects|permis|preferenc|\/view/.test(u.pathname), (rt) => (s.corta && rt.request().method() === 'GET' ? rt.abort() : rt.continue())); return s;
}
const quieto = async (p) => { await p.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(700); };
const S = {}; for (const rol of ['superadmin', 'tutor']) S[rol] = { pc: await sesion('http://localhost:5173', rol, 1440), movil: await sesion('http://localhost:5173', rol, 390), hoy: await sesion('http://localhost:5174', rol, 1440) };
for (const [rol, ruta] of R) for (const k of ['pc', 'movil', 'hoy']) {
  const s = S[rol][k]; s.err.length = 0; s.corta = true; let n = -1, tras = -1, sobra = 0;
  try {
    await s.p.goto(s.org + BASE + ruta, { waitUntil: 'domcontentloaded', timeout: 25000 }); await quieto(s.p);
    n = await s.p.getByText(AVISO).count(); if (k !== 'hoy' && await s.p.getByText(/Failed to fetch|Load failed|NetworkError/).count()) s.err.push('sale un aviso en inglés'); await s.p.screenshot({ path: `${OUT}/${slug(ruta)}-${k}.png` }); sobra = await s.p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (k !== 'hoy') { const err = s.err.length; s.corta = false; const bt = s.p.getByRole('button', { name: 'Reintentar' }).locator('visible=true'); if (await bt.count()) { for (let i = 0; i < 4 && await bt.count(); i++) { await bt.first().click(); await quieto(s.p); } } else await s.p.waitForTimeout(9000); await quieto(s.p); tras = await s.p.getByText(AVISO).count(); const ok = n > 0 && tras === 0 && !err && sobra <= 1; if (!ok) mal++; if (k === 'pc') await s.p.screenshot({ path: `${OUT}/${slug(ruta)}-recuperada.png` }); console.log(`${ok ? 'BIEN' : 'MAL '} ${k} ${ruta} aviso=${n} tras=${tras} sobra=${sobra} errores=${s.err.join(' | ')} en=${new URL(s.p.url()).pathname}`); }
    else console.log(`hoy  ${ruta} aviso=${n} errores=${s.err.length}`);
  } catch (e) { mal++; console.log(`MAL  ${k} ${ruta} ${e.message.split('\n')[0].slice(0, 140)}`); }
}
console.log(`FIN mal=${mal}`); await b.close();
