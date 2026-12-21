import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pool from '../src/shared/config/db.js';
import { syncPortfolio } from '../src/modules/meta-ads/meta-portfolio.service.js';

/**
 * Un portfolio con el token roto (no descifra) no debe quedarse en 'in_progress'
 * para siempre: el scheduler lo reintentaría cada 3h sin que nadie vea el error
 * (review de la PR #850). unpackToken ahora va DENTRO del try de syncPortfolio.
 *
 *   cd backend && npx vitest run tests/metaPortfolioSyncTokenRoto.test.js
 */
const MARCA = `MPTR_${Date.now().toString(36)}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
let portfolioId;

beforeAll(async () => {
  const p = await one(
    `INSERT INTO meta_business_portfolios (business_id, nombre, access_token_enc)
     VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA}-biz`, MARCA, 'esto-no-tiene-el-formato-iv-tag-cifrado']
  );
  portfolioId = p.id;
});

afterAll(async () => {
  await q('DELETE FROM meta_portfolio_discovered_accounts WHERE portfolio_id = $1', [portfolioId]);
  await q('DELETE FROM meta_business_portfolios WHERE id = $1', [portfolioId]);
  await pool.end();
}, 60000);

describe('Portfolio de Meta con token roto', () => {
  it('syncPortfolio rechaza en vez de colgarse', async () => {
    await expect(syncPortfolio(portfolioId)).rejects.toThrow('Token corrupto');
  });

  it('queda en error, no en in_progress para siempre', async () => {
    const fila = await one('SELECT last_sync_status, last_sync_error FROM meta_business_portfolios WHERE id = $1', [portfolioId]);
    expect(fila.last_sync_status).toBe('error');
    expect(fila.last_sync_error).toMatch(/Token corrupto/);
  });
});