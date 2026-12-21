import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import pool from '../src/shared/config/db.js';

/**
 * Asignar una cuenta descubierta del portfolio de Meta exige ver el CRM entero
 * (review de la PR #850, #198): antes, un admin con el permiso dado a mano podía
 * colar su propio campus en la query y uno ajeno en el body (deSusCampus miraba
 * query O body; el servicio solo usaba el body). Ahora la ruta usa soloVeTodoElCrm:
 * ni con el permiso entra si no es superadmin o soporte.
 *
 *   cd backend && npx vitest run tests/metaPortfolioAsignar.test.js
 */
const request = supertest(app);
const MARCA = `MPASG_${Date.now().toString(36)}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
const U = {};
const T = {};
const P = {};
const ids = { projects: [] };
let portfolioId, discoveredId, portfolioRotoId, discoveredRotoId;

async function persona(clave, role, { campus = [], permiso = false } = {}) {
  const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, email`,
    [`${MARCA} ${clave}`, `${clave.toLowerCase()}_${MARCA.toLowerCase()}@test.local`, role]);
  for (const c of campus) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, P[c]]);
  if (permiso) await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, 'meta_ads', 'conectar_portfolio', true)`, [u.id]);
  U[clave] = u;
  T[clave] = jwt.sign({ userId: u.id, email: u.email, role, roles_extra: [], customRoleId: null }, process.env.JWT_SECRET, { expiresIn: '1h' });
}
const como = (c) => ({ Authorization: `Bearer ${T[c]}` });

beforeAll(async () => {
  for (const c of ['A', 'D']) {
    const p = await one('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
      [`${MARCA} ${c}`, `${MARCA.toLowerCase()}-${c.toLowerCase()}`, `${MARCA}-${c}`]);
    ids.projects.push(p.id);
    P[c] = p.id;
  }
  // Admin de A, con el permiso dado a mano (lo que molinangel señaló que no basta).
  await persona('adminA', 'admin', { campus: ['A'], permiso: true });
  // Colaborador cualquiera, sin el permiso.
  await persona('sinPermiso', 'colaborador', {});
  // Superadmin: el único que llega hasta el servicio (Diego, 16/12 → 18/12).
  await persona('superadmin', 'superadmin', {});

  const portfolio = await one(
    `INSERT INTO meta_business_portfolios (business_id, nombre, access_token_enc)
     VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA}-biz`, MARCA, 'x:y:z']
  );
  portfolioId = portfolio.id;
  const descubierta = await one(
    `INSERT INTO meta_portfolio_discovered_accounts (portfolio_id, ad_account_id, nombre, estado)
     VALUES ($1, $2, $3, 'nueva') RETURNING id`,
    [portfolioId, `act_${MARCA}`, MARCA]
  );
  discoveredId = descubierta.id;

  const portfolioRoto = await one(
    `INSERT INTO meta_business_portfolios (business_id, nombre, access_token_enc)
     VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA}-biz-roto`, `${MARCA} Roto`, 'no-es-un-token-cifrado-valido']
  );
  portfolioRotoId = portfolioRoto.id;
  const descubiertaRota = await one(
    `INSERT INTO meta_portfolio_discovered_accounts (portfolio_id, ad_account_id, nombre, estado)
     VALUES ($1, $2, $3, 'nueva') RETURNING id`,
    [portfolioRotoId, `act_${MARCA}_roto`, `${MARCA} Token Roto`]
  );
  discoveredRotoId = descubiertaRota.id;
});

afterAll(async () => {
  const us = Object.values(U).map((u) => u.id);
  await q('DELETE FROM meta_portfolio_discovered_accounts WHERE portfolio_id = $1', [portfolioId]);
  await q('DELETE FROM meta_business_portfolios WHERE id = $1', [portfolioId]);
  await q('DELETE FROM meta_portfolio_discovered_accounts WHERE portfolio_id = $1', [portfolioRotoId]);
  await q('DELETE FROM meta_business_portfolios WHERE id = $1', [portfolioRotoId]);
  await q('DELETE FROM user_permission_overrides WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [us]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await pool.end();
}, 60000);

describe('Asignar una cuenta del portfolio de Meta', () => {
  it('admin con el permiso dado a mano: 403 aunque pida su propio campus', async () => {
    const r = await request.post(`/api/meta-ads/portfolios/discovered/${discoveredId}/assign`)
      .set(como('adminA')).send({ project_id: P.A });
    expect(r.status, JSON.stringify(r.body)).toBe(403);
  });

  it('el bypass original: campus propio en la query, uno ajeno en el body: 403', async () => {
    const r = await request.post(`/api/meta-ads/portfolios/discovered/${discoveredId}/assign?projectId=${P.A}`)
      .set(como('adminA')).send({ project_id: P.D });
    expect(r.status, JSON.stringify(r.body)).toBe(403);
  });

  it('sin el permiso, 403 de entrada', async () => {
    const r = await request.post(`/api/meta-ads/portfolios/discovered/${discoveredId}/assign`)
      .set(como('sinPermiso')).send({ project_id: P.A });
    expect(r.status).toBe(403);
  });

  it('si el token del portfolio no se puede descifrar, da un error claro, no un 500 crudo (Diego, 16/12)', async () => {
    const r = await request.post(`/api/meta-ads/portfolios/discovered/${discoveredRotoId}/assign`)
      .set(como('superadmin')).send({ project_id: P.A });
    expect(r.status, JSON.stringify(r.body)).toBe(400);
    expect(r.body.code).toBe('PORTFOLIO_TOKEN_INVALIDO');
  });
});

