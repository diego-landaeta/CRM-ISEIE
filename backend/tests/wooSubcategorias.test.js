import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * WooCommerce · la limpieza del final de cada importación no borra una
 * subcategoría en uso.
 *
 * `pruneEmptyCategories` borra las categorías sin productos (de cualquier
 * origen: WooCommerce, menú o a mano). Solo miraba `products.categoria_id`:
 * una subcategoría que los productos llevan como `subcategoria_id` contaba
 * como vacía, se borraba, y la clave ajena (ON DELETE SET NULL) les quitaba la
 * subcategoría. Pasaba en cada importación, también con las subcategorías
 * elegidas a mano en el formulario del producto.
 *
 *   npx vitest run tests/wooSubcategorias.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { pruneEmptyCategories } = await import('../src/modules/woocommerce/wc.controller.js');

const MARCA = `SUB${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
let ISSUER; let CAMPUS;
const cat = async (nombre, parent = null) => (await one(
  'INSERT INTO product_categories (project_id, parent_id, nombre, source) VALUES ($1, $2, $3, $4) RETURNING id',
  [CAMPUS, parent, `${MARCA} ${nombre}`, 'manual'])).id;
const producto = async (nombre, categoria, subcategoria, active = true) => (await one(
  'INSERT INTO products (project_id, nombre, precio, categoria_id, subcategoria_id, active) VALUES ($1, $2, 100, $3, $4, $5) RETURNING id',
  [CAMPUS, `${MARCA} ${nombre}`, categoria, subcategoria, active])).id;
const existe = async (id) => Boolean(await one('SELECT 1 AS si FROM product_categories WHERE id = $1', [id]));

let PSICO; let INFANTIL; let VACIA; let SOLO_INACTIVO; let MASTER;
beforeAll(async () => {
  ISSUER = (await one('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${MARCA} empresa`, `B${Date.now().toString().slice(-8)}`])).id;
  CAMPUS = (await one('INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-campus`, `${MARCA}-k`, ISSUER])).id;
  PSICO = await cat('Psicología');
  INFANTIL = await cat('Psicología infantil', PSICO);
  VACIA = await cat('Sin nada');
  SOLO_INACTIVO = await cat('Solo un inactivo');
  MASTER = await producto('Máster en Terapia Infantil', PSICO, INFANTIL);
  await producto('Curso dado de baja', null, SOLO_INACTIVO, false);
  await pruneEmptyCategories(CAMPUS);
});

afterAll(async () => {
  await q('DELETE FROM products WHERE project_id = $1', [CAMPUS]);
  await q('DELETE FROM product_categories WHERE project_id = $1', [CAMPUS]);
  await q('DELETE FROM projects WHERE id = $1', [CAMPUS]);
  await q('DELETE FROM invoice_issuers WHERE id = $1', [ISSUER]);
  await pool.end();
});

describe('WooCommerce · limpieza de categorías vacías', () => {
  it('una subcategoría que lleva un producto activo no se borra, y el producto la conserva', async () => {
    expect(await existe(INFANTIL)).toBe(true);
    expect(await one('SELECT categoria_id, subcategoria_id FROM products WHERE id = $1', [MASTER]))
      .toEqual({ categoria_id: PSICO, subcategoria_id: INFANTIL });
  });

  it('lo vacío se sigue borrando: sin productos, o solo con productos inactivos', async () => {
    expect(await existe(VACIA)).toBe(false);
    expect(await existe(SOLO_INACTIVO)).toBe(false);
    expect(await existe(PSICO)).toBe(true);
  });
});
