import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * Las reglas de comisión sin producto («todas las ventas de la gestora») salen
 * en la lista de reglas.
 *
 * `listRules` unía las reglas con sus productos con un JOIN normal: la regla
 * sin producto no casaba con ninguno y se quedaba fuera. Esas reglas sí
 * generan comisiones, pero no salían en el diálogo de reglas, así que no se
 * podían ver, cambiar ni borrar desde la pantalla.
 *
 *   npx vitest run tests/reglasComisionSinProducto.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { listRules } = await import('../src/modules/commissions/commission.model.js');

const MARCA = `RCS${Date.now().toString(36)}`;
const one = async (sql, p) => (await pool.query(sql, p)).rows[0];
const ids = {};

beforeAll(async () => {
  ids.issuer = (await one('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${MARCA} empresa`, `B${Date.now().toString().slice(-8)}`])).id;
  ids.campus = (await one('INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-campus`, `${MARCA}-k`, ids.issuer])).id;
  ids.gestora = (await one(`INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'gestor', true) RETURNING id`,
    [`${MARCA} Gestora`, `${MARCA.toLowerCase()}@gestora.test`])).id;
  ids.producto = (await one('INSERT INTO products (project_id, nombre, precio) VALUES ($1, $2, 100) RETURNING id', [ids.campus, `${MARCA} Máster`])).id;
  ids.general = (await one(`INSERT INTO commission_rules (project_id, user_id, product_id, pct, active, base_calc) VALUES ($1, $2, NULL, 10, true, 'cobrado') RETURNING id`, [ids.campus, ids.gestora])).id;
  ids.delProducto = (await one(`INSERT INTO commission_rules (project_id, user_id, product_id, pct, active, base_calc) VALUES ($1, $2, $3, 15, true, 'cobrado') RETURNING id`, [ids.campus, ids.gestora, ids.producto])).id;
});

afterAll(async () => {
  await pool.query('DELETE FROM commission_rules WHERE project_id = $1', [ids.campus]);
  await pool.query('DELETE FROM products WHERE project_id = $1', [ids.campus]);
  await pool.query('DELETE FROM users WHERE id = $1', [ids.gestora]);
  await pool.query('DELETE FROM projects WHERE id = $1', [ids.campus]);
  await pool.query('DELETE FROM invoice_issuers WHERE id = $1', [ids.issuer]);
  await pool.end();
});

describe('Reglas de comisión · lista', () => {
  it('salen la regla general (sin producto) y la de un producto', async () => {
    const reglas = await listRules({ projectId: ids.campus });
    expect(reglas.map((r) => r.id).sort()).toEqual([ids.general, ids.delProducto].sort());
    const general = reglas.find((r) => r.id === ids.general);
    expect(general.product_id).toBeNull();
    expect(general.product_nombre).toBeNull();
    expect(general.user_nombre).toBe(`${MARCA} Gestora`);
    expect(reglas.find((r) => r.id === ids.delProducto).product_nombre).toBe(`${MARCA} Máster`);
  });

  // QA de la #1412, ronda 2: la general salía DEBAJO de sus excepciones por curso (los
  // nulos van al final al ordenar). Primero la regla, luego lo que la cambia.
  it('la regla general de una gestora va antes que sus reglas por producto', async () => {
    const reglas = await listRules({ projectId: ids.campus });
    expect(reglas.map((r) => r.id)).toEqual([ids.general, ids.delProducto]);
  });
});
