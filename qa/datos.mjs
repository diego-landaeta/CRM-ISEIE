// Datos inventados para las rondas. Solo la base desechable de la CI (o la local de pruebas).
import { createRequire } from 'node:module'; import fs from 'node:fs';
if (!/@127\.0\.0\.1:(15432|15499)\//.test(process.env.DATABASE_URL || '')) throw new Error('Solo contra la base de pruebas');
const req = createRequire(process.cwd() + '/package.json'); let bcrypt; try { bcrypt = req('bcrypt'); } catch { bcrypt = req('bcryptjs'); }
const { query, default: pool } = await import(process.cwd() + '/src/shared/config/db.js'); const { encrypt } = await import(process.cwd() + '/src/shared/utils/crypto.js');
const uno = async (s, v) => (await query(s, v)).rows[0]; const E360 = process.argv[2] === '360';
const hash = await bcrypt.hash(process.env.QA_PASS, 10); const cif = (t) => { const e = encrypt(t); return [e.encrypted, e.iv, e.authTag]; };
await query('UPDATE projects SET active = false');
const pid = (await uno("INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ('Campus Ejemplo', 'campus-ejemplo', 'inventada', true) RETURNING id")).id;
const soc = (await uno("INSERT INTO invoice_issuers (razon_social, nif) VALUES ('Sociedad de Ejemplo SL', 'B00000000') RETURNING id")).id; await query('UPDATE projects SET sociedad_emisora_id = $1 WHERE id = $2', [soc, pid]);
const U = {}; for (const [rol, nombre] of [['superadmin', 'Dirección Ejemplo'], ['admin', 'Administración Ejemplo'], ['gestor', 'Gestora Ejemplo'], ['tutor', 'Tutora Ejemplo'], ['colaborador', 'Colaborador Ejemplo'], ['soporte', 'Soporte Ejemplo']]) {
  U[rol] = (await uno('INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1,$2,$3,$4,true) RETURNING id', [nombre, `qa-${rol}@ejemplo.test`, hash, rol])).id;
  await query('INSERT INTO user_projects (user_id, project_id) VALUES ($1,$2)', [U[rol], pid]); }
const prod = (await uno("INSERT INTO products (project_id, nombre, active) VALUES ($1, 'Curso de ejemplo de Fonética', true) RETURNING id", [pid])).id;
const lead = async (nombre, email) => (await uno("INSERT INTO leads (project_id, nombre, email, telefono, responsable_id) VALUES ($1,$2,$3,'+34600000001',$4) RETURNING id", [pid, nombre, email, U.gestor])).id;
const venta = async (l, dias, imp, pag = imp) => (await uno('INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado, fecha_conversion, vendedora_id) VALUES ($1,$2,$3,$4,$5,$6,CURRENT_DATE - $7::int,$8) RETURNING id', [l, pid, 'Curso de ejemplo de Fonética', prod, imp, pag, dias, U.gestor])).id;
const ids = { pid, uno: await lead('Alumna Ejemplo Uno', 'alumna.uno@ejemplo.test'), dos: await lead('Alumno Ejemplo Dos', 'alumno.dos@ejemplo.test'), sin: await lead('Alumna Sin Cuenta', 'sin.cuenta@ejemplo.test') };
ids.v1 = await venta(ids.uno, 2, 300); ids.v2 = await venta(ids.dos, 1, 450); ids.v3 = await venta(ids.sin, 3, 200, 50); ids.v4 = await venta(ids.sin, 20, 90);
ids.U = U; ids.ultimo = ids.sin;
ids.plantilla = (await uno("INSERT INTO email_templates (project_id, name, subject, body_html) VALUES ($1, 'Bienvenida de ejemplo', 'Hola {{lead.nombre}}: tu información', '<p>Hola {{lead.nombre}}:</p><p>Gracias por escribir a <strong>{{project.nombre}}</strong>. Una persona del equipo te llamará hoy.</p>') RETURNING id", [pid])).id;
ids.conLink = (await uno("INSERT INTO email_templates (project_id, name, subject, body_html) VALUES ($1, 'Con enlace de pago', 'Tu matrícula', 'Paga aquí: {{link_pago}}') RETURNING id", [pid])).id;
for (const [k, n] of [['web', 'Formulario de la web de ejemplo'], ['web2', 'Formulario de becas de ejemplo']]) ids[k] = (await uno("INSERT INTO form_templates (project_id, embed_id, nombre, kind) VALUES ($1, $2, $3, 'webhook') RETURNING id", [pid, `ejemplo-${k}`, n])).id;
await query("UPDATE leads SET created_at = NOW() - INTERVAL '20 days' WHERE project_id = $1", [pid]);
const [ev, iv, tag] = cif('inventado'); await query("INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public) VALUES ($1,'moodle',true,$2,$3,$4,$5)", [pid, ev, iv, tag, JSON.stringify({ url: 'https://campus.ejemplo.test' })]);
const [a, b, c] = cif('inventado'); await query("INSERT INTO meta_ad_accounts (project_id, ad_account_id, access_token_enc, ad_account_nombre, currency, last_synced_at, last_sync_status, backfill_done) VALUES ($1,'act_900000001',$2,'Cuenta de ejemplo','EUR',NOW(),'ok',true)", [pid, `${b}:${c}:${a}`]);
const NOM = ['Captación de ejemplo', 'Interacción de ejemplo', 'Campaña archivada de ejemplo'];
for (const [i, st] of ['ACTIVE', 'PAUSED', 'ARCHIVED'].entries()) { const id = `12000000000000${i + 1}`;
  await query("INSERT INTO meta_campaigns (campaign_id, project_id, ad_account_id, nombre, objective, status, effective_status, daily_budget, total_spend, total_impressions, total_clicks, total_leads) VALUES ($1,$2,'act_900000001',$3,'OUTCOME_LEADS',$4,$4,10,100,9000,300,12)", [id, pid, NOM[i], st]);
  for (let d = 1; d <= 10; d++) await query('INSERT INTO meta_campaigns_daily (campaign_id, project_id, date, spend, impressions, reach, clicks, leads) VALUES ($1,$2,CURRENT_DATE - $3::int,10,900,800,30,1)', [id, pid, d]); }
if (E360) { const { upsert } = await import(process.cwd() + '/src/modules/credentials/credentials.model.js');
  await upsert({ project_id: pid, service: 'google_ads', value: JSON.stringify({ refresh_token: 'inventado', customer_id: '900-000-0002' }), userId: U.superadmin, entorno: 'produccion' });
  await upsert({ project_id: null, service: 'google_ads_app', value: JSON.stringify({ client_id: 'inventado', client_secret: 'inventado', developer_token: 'inventado' }), userId: U.superadmin, entorno: 'produccion' });
  await query("INSERT INTO google_ads_cuentas (project_id, customer_id, nombre, moneda, last_synced_at, last_status, backfill_done) VALUES ($1,'9000000002','Cuenta de ejemplo','EUR',NOW(),'ok',true)", [pid]);
  for (const [i, st] of ['ENABLED', 'PAUSED'].entries()) { const id = `2100000000${i + 1}`; await query("INSERT INTO google_ads_campanas (campaign_id, customer_id, project_id, nombre, estado, tipo, presupuesto_diario) VALUES ($1,'9000000002',$2,$3,$4,'SEARCH',10)", [id, pid, `Búsqueda de ejemplo ${i + 1}`, st]);
    for (let d = 1; d <= 10; d++) await query("INSERT INTO google_ads_diario (nivel, elemento_id, fecha, campaign_id, customer_id, project_id, nombre, coste, impresiones, clics) VALUES ('campana',$1,CURRENT_DATE - $2::int,$1,'9000000002',$3,$4,8,500,20)", [id, d, pid, `Búsqueda de ejemplo ${i + 1}`]); } }
fs.writeFileSync(process.env.IDS || '/tmp/ids.json', JSON.stringify(ids)); console.log('datos', JSON.stringify(ids)); await pool?.end?.(); process.exit(0);
