// Moodle, Meta y Google SIMULADOS (node --import). Nada sale de la máquina: lo que no sea local ni esté aquí, se corta y se apunta.
import http from 'node:http'; import crypto from 'node:crypto'; import { Readable } from 'node:stream'; import { createRequire } from 'node:module'; import { isMainThread } from 'node:worker_threads';
const real = globalThis.fetch;
const S = { caso: '', llamadas: [], fuera: [], correos: [], envios: [], meta: {}, google: {}, alumnos: {}, eventos: [] };
const limpio = () => { Object.assign(S, { caso: '', llamadas: [], fuera: [], eventos: [], correos: [], envios: [],
  meta: { 120000000000001: 'ACTIVE', 120000000000002: 'PAUSED', 120000000000003: 'ARCHIVED' }, google: { 21000000001: 'ENABLED', 21000000002: 'PAUSED' },
  alumnos: { 'alumna.uno@ejemplo.test': { id: 501, s: 0, m: '' }, 'alumno.dos@ejemplo.test': { id: 502, s: 0, m: '' } } }); };
limpio();
const J = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const corta = () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'SIMULADO' } }); };
const moodle = (p) => {
  const f = p.get('wsfunction'); S.llamadas.push(`moodle ${f}${p.get('suspender') !== null ? ':' + p.get('suspender') : ''}`);
  const u = Object.values(S.alumnos).find((x) => x.id === Number(p.get('userid')));
  if (S.caso === 'caido') return corta();
  if (S.caso === 'sin_plugin' && /^local_crm_(suspender|motivo)/.test(f)) return J({ exception: 'x', errorcode: 'accessexception', message: 'Access control exception' });
  if (f === 'core_user_get_users_by_field') { const v = p.get('values[0]'); const e = Object.entries(S.alumnos).find(([k, x]) => (p.get('field') === 'id' ? x.id === Number(v) : k === v)); return J(e ? [{ id: e[1].id, fullname: 'Persona Ejemplo', email: e[0], suspended: !!e[1].s, lastaccess: Math.floor(Date.now() / 1000) - 86400 * 3 }] : []); }
  if (f === 'core_enrol_get_users_courses') return J([{ id: 71, fullname: 'Curso de ejemplo de Fonética', progress: 45, enablecompletion: true, completed: false, lastaccess: Math.floor(Date.now() / 1000) - 86400 * 3 }]);
  if (f === 'gradereport_user_get_grade_items') return J({ usergrades: [] });
  if (f === 'core_webservice_get_site_info') return J({ sitename: 'Campus de ejemplo', release: '4.5', functions: [] });
  if (f === 'local_crm_motivo_suspension') { u.m = p.get('motivo'); return J({ estado: 'guardado' }); }
  if (f === 'local_crm_suspender') {
    if (p.get('suspender') === '1') { if (S.caso === 'admin') return J({ estado: 'es_admin', motivo: '' }); if (u.s) return J({ estado: 'ya_suspendida', motivo: u.m }); u.s = 1; u.m = p.get('motivo'); return J({ estado: 'suspendida', motivo: u.m }); }
    if (!u.s) return J({ estado: 'no_estaba_suspendida', motivo: '' }); if (u.m !== 'impago') return J({ estado: 'motivo_distinto', motivo: u.m }); u.s = 0; u.m = ''; return J({ estado: 'reactivada', motivo: '' });
  }
  return J({ exception: 'x', errorcode: 'invalidrecord', message: 'function not found' });
};
const meta = (u, m, cuerpo) => {
  const id = u.pathname.split('/')[2]; S.llamadas.push(`meta ${m} ${u.pathname.replace(/^\/v[\d.]+/, '')}`);
  if (S.caso === 'caido') return corta();
  if (/\/events$/.test(u.pathname)) { if (S.caso === 'rechaza') return J({ error: { code: 100, message: 'Invalid parameter', error_user_msg: 'El píxel no admite este evento (ejemplo)' } }, 400); S.eventos.push({ prueba: !!cuerpo.test_event_code, e: cuerpo.data[0] }); return J({ events_received: 1 }); }
  if (!(id in S.meta)) return J({ data: [] });
  if (S.caso === 'token') return J({ error: { code: 190, message: 'expired' } }, 400);
  if (m === 'POST') { if (S.caso === 'permiso') return J({ error: { code: 200, message: 'Requires ads_management' } }, 403); if (S.caso !== 'no_cambia') S.meta[id] = cuerpo.status; return J({ success: true }); }
  return J({ id, status: S.meta[id], account_id: '900000001' });
};
const google = (u, m, cuerpo) => {
  S.llamadas.push(`google ${m} ${u.hostname === 'oauth2.googleapis.com' ? 'token' : u.pathname.split(':')[1]}`);
  if (S.caso === 'caido') return corta();
  if (u.hostname === 'oauth2.googleapis.com') return J({ access_token: 'inventado', expires_in: 3600 });
  if (/mutate$/.test(u.pathname)) { if (S.caso === 'permiso') return J({ error: { status: 'PERMISSION_DENIED', message: 'x', details: [{ errors: [{ errorCode: { authorizationError: 'USER_PERMISSION_DENIED' }, message: 'x' }] }] } }, 403); const o = cuerpo.operations[0].update; if (S.caso !== 'no_cambia') S.google[o.resourceName.split('/').pop()] = o.status; return J({ results: [{}] }); }
  const id = String(cuerpo.query || '').match(/campaign\.id = (\d+)/)?.[1]; return J({ results: S.google[id] ? [{ campaign: { id, status: S.google[id] } }] : [] });
};
// El almacén de archivos, en memoria.
const R2 = new Map(); const req = createRequire(process.cwd() + '/package.json');
try { req('@aws-sdk/client-s3').S3Client.prototype.send = async (c) => { const { Key, Body } = c.input; S.llamadas.push(`r2 ${c.constructor.name}`); if (S.caso === 'r2') throw new Error('almacén caído (simulado)'); if (/^Put/.test(c.constructor.name)) { R2.set(Key, Buffer.from(Body)); return {}; } if (/^Delete/.test(c.constructor.name)) { R2.delete(Key); return {}; } if (!R2.has(Key)) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' }); const b = R2.get(Key); return { Body: Readable.from([b]), ContentType: 'image/webp', ContentLength: b.length }; }; } catch (e) { if (process.env.SIM_PORT) throw e; }
const brevo = (u, m, b) => { if (!/smtp\/email$/.test(u.pathname)) return J({}); const auto = (b.tags || []).includes('automatizacion'); const de = auto ? 'respuesta' : /avisos@/.test(JSON.stringify(b.to)) ? 'revision' : 'otro'; S.llamadas.push(`brevo ${de}`); if (de !== 'otro' && S.caso === 'brevo400') return J({ code: 'invalid_parameter', message: 'email is not valid' }, 400); if (de !== 'otro' && S.caso === 'brevo401') return J({ message: 'Key not found' }, 401); if (de !== 'otro' && S.caso === 'brevo500') return J({ message: 'x' }, 500); S.correos.push({ de, para: b.to.map((x) => x.email).join(','), asunto: b.subject, html: b.htmlContent }); return J({ messageId: `<simulado-${S.correos.length}>` }, 201); };
// La web con el complemento: comprueba la firma y contesta con huellas, como el PHP de ejemplo.
const web = (o, t) => { S.llamadas.push('web cruce'); const h = new Headers(o.headers); const hm = (x) => crypto.createHmac('sha256', S.clave || 'x'.repeat(64)).update(x).digest('hex'); if (S.caso === 'caido') return corta(); if (S.caso === 'web404') return J({}, 404); if (S.caso === 'web503') return J({}, 503);
  if (h.get('x-crm-firma') !== hm(`peticion.${h.get('x-crm-fecha')}.${h.get('x-crm-nonce')}.${t}`)) return J({}, 401); if (S.caso === 'rara') return new Response('<html>hola</html>', { status: 200 }); const huellas = S.envios.map((c) => hm(`correo.${c.toLowerCase()}`)).sort(); const r = { version: 1, recuento: huellas.length, sin_correo: 0, huellas }; return J({ ...r, firma: S.caso === 'malfirma' ? 'a'.repeat(64) : hm(`respuesta.${h.get('x-crm-nonce')}.${r.recuento}.0.${huellas.join(',')}`) }); };
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url || url.href); if (/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) return real(url, o);
  const t = typeof o.body === 'string' ? o.body : String(o.body || ''); const m = o.method || 'GET'; const j = () => { try { return JSON.parse(t); } catch { return {}; } };
  if (S.caso === 'lento') await new Promise((r) => setTimeout(r, 1500));
  if (u.hostname === 'campus.ejemplo.test') return moodle(new URLSearchParams(t));
  if (u.hostname === 'graph.facebook.com') return meta(u, m, j());
  if (/^(googleads|oauth2)\.googleapis\.com$/.test(u.hostname)) return google(u, m, j());
  if (u.hostname === 'api.brevo.com') return brevo(u, m, j());
  if (u.hostname === 'web.ejemplo.test') return web(o, t);
  S.fuera.push(u.hostname); return corta();
};
if (isMainThread && process.env.SIM_PORT) http.createServer((q, r) => { let t = ''; q.on('data', (x) => { t += x; }); q.on('end', async () => {
  try { const b = t ? JSON.parse(t) : {}; let out = null;
    if (q.url === '/limpia') limpio(); else if (q.url === '/pon') Object.assign(S, b);
    else if (q.url === '/sql') { const { query } = await import(process.cwd() + '/src/shared/config/db.js'); out = (await query(b.sql, b.v)).rows; }
    else if (q.url === '/modulos') { const { refrescarModulos } = await import(process.cwd() + '/src/shared/config/modulosPantalla.js'); out = await refrescarModulos(); }
    else if (q.url === '/pasada') { const { pasadaDelDia } = await import(process.cwd() + '/src/modules/revision-formularios/revision-formularios.service.js'); out = await pasadaDelDia(new Date(Date.now() + (b.dias || 0) * 86400000)); }
    else if (q.url === '/reintentos') { const { procesarPendientes } = await import(process.cwd() + '/src/modules/automatizaciones/automatizaciones.service.js'); out = await procesarPendientes(); }
    r.end(JSON.stringify({ S, out })); } catch (e) { r.statusCode = 500; r.end(JSON.stringify({ error: e.message })); } }); }).listen(Number(process.env.SIM_PORT), '127.0.0.1');
