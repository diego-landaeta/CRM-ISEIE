import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

/**
 * «Asignar pendientes» y la baja de una gestora: solo los prospectos ABIERTOS
 * (14/12/2026), contra la base.
 *
 * El 17/11, en Psiko, el botón repartió 537 fichas sin gestora a partes iguales
 * entre tres gestoras: 519 «no interesado» y 18 ventas cerradas, varias de ellas
 * compras de la web que se habían apuntado «sin gestora» a propósito. Una venta
 * sin vendedora se atribuye a la responsable del prospecto: a cada gestora le
 * salieron 6 ventas que no había hecho. Y al desactivar a una gestora pasaba lo
 * mismo con las suyas: se le quitaban TODAS y el reparto se las daba a otra.
 *
 *   npx vitest run tests/asignarPendientesSoloAbiertos.test.js
 */

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
vi.mock('../src/shared/services/brevo.service.js', () => ({
  sendEmail: vi.fn(async () => ({ sent: true })),
  sendWelcomeUserEmail: vi.fn(async () => ({ sent: true })),
  sendCorreoCambiadoEmail: vi.fn(async () => ({ sent: true })),
}));

const { default: pool } = await import('../src/shared/config/db.js');
const leadModel = await import('../src/modules/leads/lead.model.js');
const userService = await import('../src/modules/users/user.service.js');

const MARCA = `PEND_${Date.now().toString(36)}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
let proyecto; let G1; let G2; let G3;
const L = {};

const gestora = (n) => one(
  `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
  [`${MARCA} ${n}`, `${n.toLowerCase()}.${MARCA.toLowerCase()}@example.com`]);
const ficha = async (nombre, status, responsable = null) => (await one(
  `INSERT INTO leads (nombre, email, project_id, status, responsable_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
  [`${MARCA} ${nombre}`, `${nombre.toLowerCase()}.${MARCA.toLowerCase()}@example.com`, proyecto.id, status, responsable])).id;
const responsableDe = async (id) => (await one('SELECT responsable_id FROM leads WHERE id = $1', [id])).responsable_id;

beforeAll(async () => {
  proyecto = await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [MARCA, MARCA.toLowerCase(), MARCA]);
  G1 = await gestora('Uno'); G2 = await gestora('Dos'); G3 = await gestora('Tres');
  for (const g of [G1, G2]) {
    await q(`INSERT INTO user_projects (user_id, project_id, orden_cola) VALUES ($1, $2, 1)`, [g.id, proyecto.id]);
  }
  L.abierta1 = await ficha('Abierta1', 'por_contactar');
  L.abierta2 = await ficha('Abierta2', 'contactado');
  L.venta = await ficha('VentaWeb', 'convertido');
  L.descartada = await ficha('Descartada', 'no_interesado');
});

afterAll(async () => {
  const quita = (sql, p) => q(sql, p).catch(() => {});
  await quita('DELETE FROM lead_interactions WHERE lead_id IN (SELECT id FROM leads WHERE project_id = $1)', [proyecto?.id]);
  await quita('DELETE FROM leads WHERE project_id = $1', [proyecto?.id]);
  await quita('DELETE FROM project_queue_state WHERE project_id = $1', [proyecto?.id]);
  await quita('DELETE FROM user_projects WHERE project_id = $1', [proyecto?.id]);
  await quita('DELETE FROM user_refresh_tokens WHERE user_id = ANY($1::int[])', [[G1?.id, G2?.id, G3?.id]]);
  await quita('DELETE FROM users WHERE id = ANY($1::int[])', [[G1?.id, G2?.id, G3?.id]]);
  await quita('DELETE FROM projects WHERE id = $1', [proyecto?.id]);
  await pool.end();
});

describe('Asignar pendientes: solo lo que sigue abierto', () => {
  it('reparte las dos abiertas y deja sin gestora la venta y la descartada', async () => {
    const r = await leadModel.reassignPendingRoundRobin(proyecto.id);
    expect(r.reassigned).toBe(2);
    const a1 = await responsableDe(L.abierta1); const a2 = await responsableDe(L.abierta2);
    expect([a1, a2].sort()).toEqual([G1.id, G2.id].sort());
    expect(await responsableDe(L.venta)).toBeNull();
    expect(await responsableDe(L.descartada)).toBeNull();
  });

  it('pulsarlo otra vez no hace nada: no queda nada abierto sin gestora', async () => {
    const r = await leadModel.reassignPendingRoundRobin(proyecto.id);
    expect(r.reassigned).toBe(0);
    expect(await responsableDe(L.venta)).toBeNull();
  });
});

describe('Desactivar a una gestora: sus ventas siguen siendo suyas', () => {
  it('sus abiertos pasan a las demás; su venta y su descartado se quedan con ella', async () => {
    await q(`INSERT INTO user_projects (user_id, project_id, orden_cola) VALUES ($1, $2, 1)`, [G3.id, proyecto.id]);
    const abierto = await ficha('DeTresAbierto', 'por_contactar', G3.id);
    const venta = await ficha('DeTresVenta', 'convertido', G3.id);
    const descartado = await ficha('DeTresDescartado', 'no_interesado', G3.id);

    const r = await userService.deactivate(G3.id);
    expect(r.leads_huerfanizados).toBe(1);
    expect([G1.id, G2.id]).toContain(await responsableDe(abierto));
    expect(await responsableDe(venta)).toBe(G3.id);
    expect(await responsableDe(descartado)).toBe(G3.id);
    // Y la venta web sin gestora de antes, tampoco la toca nadie.
    expect(await responsableDe(L.venta)).toBeNull();
  });
});
