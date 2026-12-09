import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { query } from '../src/shared/config/db.js';
import * as model from '../src/modules/stripe-payments/disputas.model.js';

/**
 * CRM#1437 / ISEIE#1026 contra la base de verdad (migración 373): las consultas nuevas del
 * modelo de disputas. Crea su campus, sus personas y su disputa y lo borra al
 * terminar; los correos de dirección se dejan como estaban.
 *
 *   npx vitest run tests/disputasGestion1437Sql.test.js
 */

const uno = async (sql, p) => (await query(sql, p)).rows[0];
const marca = `t1437-${Date.now()}`;
let pid; let otro; let admin; let gestora; let ajenaAdmin; let disputa; let antes;

beforeAll(async () => {
  pid = (await uno(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`Campus ${marca}`, marca, `${marca}-k`])).id;
  otro = (await uno(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`Otro ${marca}`, `${marca}-o`, `${marca}-ko`])).id;
  const persona = async (nombre, role) => (await uno(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id`,
    [nombre, `${nombre.toLowerCase().replace(/\s/g, '.')}.${marca}@prueba.test`, role])).id;
  admin = await persona('Admin Inventada', 'admin');
  gestora = await persona('Gestora Inventada', 'gestor');
  ajenaAdmin = await persona('Admin De Otro', 'admin');
  for (const [u, p] of [[admin, pid], [gestora, pid], [ajenaAdmin, otro]]) {
    await query('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [u, p]);
  }
  disputa = await model.upsertDisputa({
    project_id: pid, dispute_id: `dp_${marca}`, charge_id: null, payment_intent_id: null, amount: 50, currency: 'EUR',
    reason: 'fraudulent', status: 'needs_response', evidence_due_by: Math.floor(Date.now() / 1000) + 2 * 86400,
    has_evidence: false, customer_email: null, customer_name: 'Alumna Inventada', livemode: false,
    stripe_created_at: Math.floor(Date.UTC(2026, 10, 20, 12) / 1000), origen: 'sondeo',
  });
  antes = await model.ajustes();
});

afterAll(async () => {
  await query('DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [[pid, otro]]);
  await query('DELETE FROM stripe_disputes WHERE project_id = ANY($1::int[])', [[pid, otro]]);
  await query('DELETE FROM user_projects WHERE project_id = ANY($1::int[])', [[pid, otro]]);
  await query('DELETE FROM users WHERE email LIKE $1', [`%${marca}%`]);
  // El campus NO se borra, se apaga: otras pruebas toman «el primer campus activo» en
  // paralelo (ttclid1246) y borrárselo a media prueba les rompe el alta (FK de project_id).
  await query('UPDATE projects SET active = false WHERE id = ANY($1::int[])', [[pid, otro]]);
  if (antes?.updated_at) await query('UPDATE disputas_ajustes SET correos = $1 WHERE id = 1', [antes.correos]);
  else await query('DELETE FROM disputas_ajustes WHERE id = 1');
});

describe('modelo de disputas (CRM#1437)', () => {
  it('candidatos: los admins del campus (y super admin y soporte), nunca gestoras ni admins de otro', async () => {
    const ids = (await model.candidatos(pid)).map((u) => u.id);
    expect(ids).toContain(admin);
    expect(ids).not.toContain(gestora);
    expect(ids).not.toContain(ajenaAdmin);
  });

  it('responsable, respondida, notas e historial, y lo que lee la lista', async () => {
    await model.ponerResponsable(disputa.id, admin);
    await model.anotar(disputa.id, admin, 'responsable', 'Admin Inventada');
    await model.ponerRespondida(disputa.id, admin, true);
    await model.anotar(disputa.id, admin, 'respondida');
    await model.anotar(disputa.id, admin, 'nota', 'Pedida la prueba de entrega');

    const h = await model.historial(disputa.id);
    expect(h.map((e) => e.tipo)).toEqual(['nota', 'respondida', 'responsable']);
    expect(h[0]).toMatchObject({ quien: 'Admin Inventada', texto: 'Pedida la prueba de entrega' });

    const [f] = await model.listar({ projectIds: [pid], estado: 'abiertas' });
    expect(f).toMatchObject({ responsable: 'Admin Inventada', respondida_por: 'Admin Inventada', notas: 1 });
    expect(f.respondida_at).toBeTruthy();

    // Marcada como respondida: no pide el segundo aviso aunque venza en 2 días.
    expect((await model.porRecordar(3)).map((d) => d.id)).not.toContain(disputa.id);
    await model.ponerRespondida(disputa.id, admin, false);
    expect((await model.porRecordar(3)).map((d) => d.id)).toContain(disputa.id);
    const [g] = await model.listar({ projectIds: [pid], estado: 'abiertas' });
    expect(g.respondida_at).toBeNull();
    expect(g.respondida_por).toBeNull();
  });

  it('las fechas de entrada, día de Madrid y las dos incluidas', async () => {
    const con = async (desde, hasta) => (await model.listar({ projectIds: [pid], estado: 'todas', desde, hasta })).length;
    expect(await con('2026-11-20', '2026-11-20')).toBe(1);
    expect(await con('2026-11-21', null)).toBe(0);
    expect(await con(null, '2026-11-19')).toBe(0);
  });

  it('el tercer aviso se reserva una sola vez', async () => {
    expect(await model.reservarAviso(disputa.id, 'resuelta_avisada_at')).toBe(true);
    expect(await model.reservarAviso(disputa.id, 'resuelta_avisada_at')).toBe(false);
  });

  it('los correos de dirección: una sola fila, con quien la cambió', async () => {
    const a = await model.guardarAjustes(['direccion@prueba.test'], admin);
    expect(a).toMatchObject({ correos: ['direccion@prueba.test'], cambiado_por: 'Admin Inventada' });
    await model.guardarAjustes([], admin);
    expect((await model.ajustes()).correos).toEqual([]);
  });

  it('el estado de las cuentas incluye las desconectadas, con su empresa', async () => {
    await query(`INSERT INTO project_integrations (project_id, provider, active, config_public) VALUES ($1, 'stripe', false, '{}'::jsonb)`, [pid]);
    const r = await model.estadoDelSondeo([pid, otro]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ project_id: pid, conectada: false, disputes_synced_at: null });
    expect(r[0]).toHaveProperty('empresa');
  });
});
