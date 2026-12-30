// Datos inventados para las rondas: usuarios de cada rol y tres filas en cada tabla vacía. Solo base desechable de la CI.
import { createRequire } from 'node:module'; import fs from 'node:fs';
const req = createRequire(process.cwd() + '/package.json'); const pg = req('pg'); let bcrypt; try { bcrypt = req('bcrypt'); } catch { bcrypt = req('bcryptjs'); }
if (!/@127\.0\.0\.1:15432\//.test(process.env.DATABASE_URL || '')) throw new Error('Solo contra la base de la CI');
const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); const q = async (s, v) => (await c.query(s, v)).rows;
const hash = await bcrypt.hash(process.env.QA_PASS, 10);
if (!(await q('SELECT 1 FROM projects LIMIT 1')).length) throw new Error('sin campus');
for (const [rol, nombre] of [['superadmin', 'Dirección Ejemplo'], ['admin', 'Administración Ejemplo'], ['gestor', 'Gestora Ejemplo'], ['tutor', 'Tutora Ejemplo'], ['colaborador', 'Colaborador Ejemplo'], ['tutor_redactor', 'Tutora Redactora Ejemplo']]) {
  const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1,$2,$3,$4,true) ON CONFLICT (email) DO UPDATE SET password_hash=$3 RETURNING id`, [nombre, `qa-${rol}@ejemplo.test`, hash, rol]);
  await q('INSERT INTO user_projects (user_id, project_id, orden_cola) SELECT $1, id, 50 + $1 FROM projects ON CONFLICT DO NOTHING', [u.id]);
}
const NO = /setting|config|bundle|permis|permiss|role|migracion|token|credential|credencial|integrat|flag|session|sesion|_log$|history|historial|queue|cola|novedad|user|lock|cache|backup|copia|estado_|_state|webhook|mcp|oauth|secret|clave/i;
const tablas = (await q(`SELECT table_name t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1`)).map((r) => r.t);
const cols = await q(`SELECT table_name t, column_name c, data_type d, udt_name u, is_nullable n, column_default def, is_generated g, is_identity i, character_maximum_length m FROM information_schema.columns WHERE table_schema='public' ORDER BY ordinal_position`);
const fks = await q(`SELECT cl.relname t, a.attname c, f.relname rt, fa.attname rc FROM pg_constraint k JOIN pg_class cl ON cl.oid=k.conrelid JOIN pg_class f ON f.oid=k.confrelid JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1] JOIN pg_attribute fa ON fa.attrelid=k.confrelid AND fa.attnum=k.confkey[1] WHERE k.contype='f' AND array_length(k.conkey,1)=1`);
const checks = await q(`SELECT cl.relname t, pg_get_constraintdef(k.oid) d FROM pg_constraint k JOIN pg_class cl ON cl.oid=k.conrelid WHERE k.contype='c'`);
const enums = {}; for (const e of await q('SELECT t.typname u, e.enumlabel l FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid ORDER BY e.enumsortorder')) (enums[e.u] ||= []).push(e.l);
const TEXTO = { nombre: 'Persona Ejemplo', titulo: 'Título de ejemplo', title: 'Título de ejemplo', concepto: 'Concepto de ejemplo', descripcion: 'Descripción inventada para la prueba', asunto: 'Asunto de ejemplo', moneda: 'EUR', currency: 'EUR', pais: 'ES', idioma: 'es' };
const deCheck = (t, col) => { for (const k of checks) if (k.t === t && new RegExp(`\\b${col}\\b`).test(k.d)) { const v = [...k.d.matchAll(/'([^']+)'::/g)].map((m) => m[1]); if (v.length) return v; } return null; };
let puestas = 0; const fallan = {}; const llenas = new Set();
for (let vuelta = 0; vuelta < 4; vuelta++) for (const t of tablas) {
  if (NO.test(t) || llenas.has(t)) continue; if ((await q(`SELECT 1 FROM "${t}" LIMIT 1`)).length) { llenas.add(t); continue; }
  for (let i = 1; i <= 3; i++) { const cs = [], vs = [], ps = []; let falta = false;
    for (const k of cols.filter((x) => x.t === t)) { if (k.g === 'ALWAYS' || k.i === 'YES' || /nextval|uuid/.test(k.def || '')) continue;
      const fk = fks.find((f) => f.t === t && f.c === k.c); let v;
      if (fk) { const r = await q(`SELECT "${fk.rc}" v FROM "${fk.rt}" ORDER BY 1 LIMIT 3`); if (!r.length || fk.rt === t) { if (k.n === 'NO' && !k.def) falta = true; continue; } v = r[(i - 1) % r.length].v; }
      else if (k.def && !/nombre|titulo/.test(k.c)) continue;
      else if (enums[k.u]) v = enums[k.u][(i - 1) % enums[k.u].length];
      else if (/int|numeric|double|real/.test(k.d)) v = /mes/.test(k.c) ? 12 : /anio|year|ano$/.test(k.c) ? 2026 : /_id$/.test(k.c) ? i : i * 10;
      else if (k.d === 'boolean') v = i === 1; else if (k.d === 'date') v = `2026-12-${10 + i}`; else if (/timestamp/.test(k.d)) { if (k.n === 'YES' && /borrad|delet|archiv|cancel|anul|revert|cerrad/.test(k.c)) continue; v = `2026-12-${10 + i}T10:00:00Z`; }
      else if (/^time/.test(k.d)) v = '10:00'; else if (/json/.test(k.d)) { if (k.n === 'YES') continue; v = '{}'; } else if (k.d === 'ARRAY') { if (k.n === 'YES') continue; v = []; } else if (k.d === 'uuid') v = crypto.randomUUID(); else if (k.d === 'bytea') { if (k.n === 'YES') continue; v = Buffer.from('x'); } else if (k.d === 'inet') v = '127.0.0.1';
      else { const o = deCheck(t, k.c); v = o ? o[(i - 1) % o.length] : /mail/.test(k.c) ? `persona${i}@ejemplo.test` : /url|link/.test(k.c) ? `https://ejemplo.test/${i}` : /telef|phone|movil/.test(k.c) ? `+3460000000${i}` : TEXTO[k.c] ? (k.c.length > 4 && !/moneda|currency|idioma/.test(k.c) ? `${TEXTO[k.c]} ${i}` : TEXTO[k.c]) : `ejemplo-${i}`; if (k.m) v = String(v).slice(0, k.m); }
      cs.push(`"${k.c}"`); vs.push(v); ps.push('$' + vs.length); }
    if (falta) { fallan[t] = 'depende de una tabla vacía'; continue; }
    const oblig = cs.map((x) => cols.find((k) => k.t === t && `"${k.c}"` === x).n === 'NO'); let ult; // si una condición no admite la fila entera, solo lo obligatorio
    for (const sel of [cs.map(() => true), oblig]) { const C2 = cs.filter((_, j) => sel[j]), V2 = vs.filter((_, j) => sel[j]);
      try { await c.query(C2.length ? `INSERT INTO "${t}" (${C2}) VALUES (${C2.map((_, j) => '$' + (j + 1))})` : `INSERT INTO "${t}" DEFAULT VALUES`, V2); puestas++; ult = null; break; } catch (e) { ult = e.message.slice(0, 90); } }
    if (ult) fallan[t] = ult; else delete fallan[t]; }
}
const id = {}; for (const [k, t] of Object.entries({ lead: 'leads', producto: 'products', cliente: 'clients', venta: 'conversions', consulta: 'consultas', formacion: 'formaciones', soporte: 'tickets', campus: 'projects', cambio: 'change_requests', make: 'make_webhooks', panel: 'external_panels' })) { try { id[k] = (await q(`SELECT min(id) v FROM "${t}"`))[0].v; } catch { id[k] = null; } }
id.cliente ??= (await q('SELECT min(lead_id) v FROM conversions'))[0].v; for (const t of Object.keys(fallan)) if ((await q(`SELECT 1 FROM "${t}" LIMIT 1`)).length) delete fallan[t];
fs.writeFileSync('/tmp/ids.json', JSON.stringify(id)); console.log(`filas inventadas: ${puestas}; ids ${JSON.stringify(id)}; tablas sin llenar ${Object.keys(fallan).length}`); for (const [t, e] of Object.entries(fallan)) console.log('  ', t, '·', e); await c.end();
