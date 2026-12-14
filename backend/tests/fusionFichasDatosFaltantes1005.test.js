import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * CRM-ISEIE#1005 · Fusionar fichas: la que se queda recoge el correo, el
 * teléfono y el nombre que le falten.
 *
 * Hasta ahora mergeLeads nunca tocaba los campos propios de la ficha que
 * queda (nombre/email/telefono): si le faltaba alguno, se perdía al mandar
 * la otra ficha a la papelera. El email ya tenía un mecanismo aparte
 * (CRM#1438, lead_pagadores) para cuando ambas fichas tenían un email
 * DISTINTO, pero no para cuando a la que se queda le faltaba directamente.
 *
 *   DATABASE_URL=... npx vitest run tests/fusionFichasDatosFaltantes1005.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const leadModel = await import('../src/modules/leads/lead.model.js');

const MARCA = `C1005${Date.now().toString(36)}`;
const marca = MARCA.toLowerCase();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [], leads: [] };
let MIO; let ADMIN;

async function ficha({ nombre = '', email = null, telefono = null }) {
  const l = await one(
    `INSERT INTO leads (project_id, nombre, email, telefono, status) VALUES ($1, $2, $3, $4, 'nuevo') RETURNING id`,
    [MIO, nombre, email, telefono]
  );
  ids.leads.push(l.id);
  return l.id;
}
const leer = (id) => one('SELECT nombre, email, telefono, deleted_at FROM leads WHERE id = $1', [id]);
const notas = (id) => q(`SELECT nota FROM lead_interactions WHERE lead_id = $1 AND tipo = 'nota' ORDER BY id`, [id]);
const pagadores = (id) => q('SELECT email, nota FROM lead_pagadores WHERE lead_id = $1', [id]);

beforeAll(async () => {
  MIO = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, `${marca}-campus`, `${MARCA}-k`])).id;
  ids.projects.push(MIO);
  ADMIN = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id`,
    [`${MARCA} admin`, `admin@${marca}.test`]);
  ids.users.push(ADMIN.id);
}, 60000);

afterAll(async () => {
  const fichas = 'SELECT id FROM leads WHERE project_id = ANY($1::int[])';
  for (const sql of [
    `DELETE FROM lead_pagadores WHERE lead_id IN (${fichas})`,
    `DELETE FROM lead_audit_log WHERE lead_id IN (${fichas})`,
    `DELETE FROM lead_interactions WHERE lead_id IN (${fichas})`,
    `DELETE FROM lead_status_history WHERE lead_id IN (${fichas})`,
    'DELETE FROM leads WHERE project_id = ANY($1::int[])',
  ]) {
    try { await q(sql, [ids.projects]); } catch { /* sigue limpiando */ }
  }
  try { await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]); } catch { /* */ }
  try { await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]); } catch { /* */ }
  await pool.end();
}, 60000);

describe('#1005 · A la que se queda le falta un dato: lo toma de la que se cierra', () => {
  it('nombre, email y telefono vacíos en la ganadora se rellenan con los de la perdedora', async () => {
    const queda = await ficha({ nombre: '', email: null, telefono: null });
    const sale = await ficha({ nombre: 'Victoriano Pérez', email: `victoriano@${marca}.test`, telefono: '600111222' });

    await leadModel.mergeLeads({ winnerId: queda, loserIds: [sale], comment: 'prueba #1005 relleno', userId: ADMIN.id });

    const ganadora = await leer(queda);
    expect(ganadora.nombre).toBe('Victoriano Pérez');
    expect(ganadora.email).toBe(`victoriano@${marca}.test`);
    expect(ganadora.telefono).toBe('600111222');
    expect((await leer(sale)).deleted_at).not.toBeNull();
  });

  it('si la ganadora ya tiene los tres datos, no los pisa con los de la perdedora', async () => {
    const queda = await ficha({ nombre: 'Rosa Gómez', email: `rosa@${marca}.test`, telefono: '600999888' });
    const sale = await ficha({ nombre: 'Rosa G.', email: `rosa.otra@${marca}.test`, telefono: '600777666' });

    await leadModel.mergeLeads({ winnerId: queda, loserIds: [sale], comment: 'prueba #1005 no pisar', userId: ADMIN.id });

    const ganadora = await leer(queda);
    expect(ganadora.nombre).toBe('Rosa Gómez');
    expect(ganadora.telefono).toBe('600999888');
  });
});

describe('#1005 · Ambas fichas tienen un dato distinto: no se pisa nada', () => {
  it('teléfonos distintos en las dos: el de la ganadora se queda, el de la perdedora queda en una nota visible', async () => {
    const queda = await ficha({ nombre: 'Marco Ruiz', telefono: '600111222' });
    const sale = await ficha({ nombre: 'Marco R.', telefono: '600333444' });

    await leadModel.mergeLeads({ winnerId: queda, loserIds: [sale], comment: 'prueba #1005 telefono distinto', userId: ADMIN.id });

    expect((await leer(queda)).telefono).toBe('600111222');
    const lista = await notas(queda);
    expect(lista.some((n) => n.nota.includes('Teléfono alternativo') && n.nota.includes('600333444'))).toBe(true);
  });

  it('emails distintos en las dos: sigue cayendo en lead_pagadores (CRM#1438), sin tocar el email de la ganadora', async () => {
    const queda = await ficha({ nombre: 'Elsa Ponce', email: `elsa@${marca}.test` });
    const sale = await ficha({ nombre: 'Elsa P.', email: `elsa.otra@${marca}.test` });

    await leadModel.mergeLeads({ winnerId: queda, loserIds: [sale], comment: 'prueba #1005 email distinto', userId: ADMIN.id });

    expect((await leer(queda)).email).toBe(`elsa@${marca}.test`);
    const otrosPagadores = await pagadores(queda);
    expect(otrosPagadores.map((p) => p.email)).toContain(`elsa.otra@${marca}.test`);
  });

  it('con varias perdedoras seguidas, la primera rellena el dato y la segunda ya no lo pisa', async () => {
    const queda = await ficha({ nombre: 'Tino Salas', telefono: null });
    const uno = await ficha({ nombre: 'Tino S.', telefono: '600555444' });
    const dos = await ficha({ nombre: 'T. Salas', telefono: '600222333' });

    await leadModel.mergeLeads({ winnerId: queda, loserIds: [uno, dos], comment: 'prueba #1005 varias perdedoras', userId: ADMIN.id });

    expect((await leer(queda)).telefono).toBe('600555444');
    const lista = await notas(queda);
    expect(lista.some((n) => n.nota.includes('600222333'))).toBe(true);
  });
});