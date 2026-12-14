import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'node:crypto';

/**
 * Subir una factura de número para abrir huecos, contra la base (Diego, 14/12/2026):
 * «deja que puedan subirla… a un número más alto para meter allí, sí, mientras
 * cumplan las fechas y numeración».
 *
 * La última de la serie se pasa unos números más arriba y en los huecos se meten
 * las que faltaban, cada una con una fecha que quepa entre la anterior y la
 * siguiente. Lo que no cumpla, no se guarda:
 *   - un salto de más de HUECO_MAXIMO (error de tecleo);
 *   - una fecha que no quepa en su sitio de la serie, ni al rellenar el hueco ni
 *     al subir una factura vieja por encima de otras más nuevas.
 *
 *   npx vitest run tests/facturaSubirDeNumero.test.js
 */

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const { default: pool } = await import('../src/shared/config/db.js');
const inv = await import('../src/modules/invoices/invoices.model.js');

const MARCA = `HUECOS_${Date.now().toString(36)}`;
const SERIE = `H${crypto.randomBytes(3).toString('hex').toUpperCase()}`.slice(0, 7);
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
let emisor; let proyecto; let ANO; const D = {};

// Cada una con su importe: la misma cifra y el mismo NIF a pocos días es una
// «posible duplicada» (CRM#819) y no se emite.
let importe = 10;
const factura = (fecha, extra = {}) => { importe += 1; return inv.create({
  projectId: proyecto.id,
  clienteNombre: `${MARCA} Cliente ${crypto.randomBytes(2).toString('hex')}`,
  clienteNif: 'B12345674', clienteDireccion: 'Calle 2', clienteCiudad: 'Madrid', clienteCp: '28002', clientePais: 'España',
  items: [{ descripcion: 'Curso', cantidad: 1, precio_unitario: importe }],
  baseImponible: importe, ivaPct: 0, ivaImporte: 0, total: importe,
  metodoPago: 'transferencia', fechaEmision: fecha,
  ...extra,
}, null); };
// En ISEIE la factura nueva coge siempre el número siguiente (no se elige al
// crearla): un hueco se rellena creándola con la fecha de la última y
// pasándole después el número y la fecha que le tocan, en un solo guardado.
const enHueco = async (numero, fecha) => {
  const f = await factura(D.d1);
  return inv.updateBorrador(f.id, { numero, fechaEmision: fecha }, { soloBorrador: false });
};
const numeroDe = async (id) => Number((await one('SELECT numero FROM invoices WHERE id = $1', [id])).numero);
const contador = async () => Number((await one(
  'SELECT MAX(ultimo_numero) AS n FROM invoice_sequences WHERE ano = $1 AND serie = $2', [ANO, SERIE])).n);

let f1; let f2; let f3;

beforeAll(async () => {
  const r = await one(`SELECT EXTRACT(YEAR FROM CURRENT_DATE)::int AS ano,
    (CURRENT_DATE - 6)::text AS d6, (CURRENT_DATE - 5)::text AS d5, (CURRENT_DATE - 4)::text AS d4,
    (CURRENT_DATE - 3)::text AS d3, (CURRENT_DATE - 2)::text AS d2, (CURRENT_DATE - 1)::text AS d1`);
  ANO = r.ano; Object.assign(D, r);
  emisor = await one(
    `INSERT INTO invoice_issuers (razon_social, nif, direccion, ciudad, cp, serie, activo)
     VALUES ($1, 'B12345674', 'Calle 1', 'Madrid', '28001', $2, true) RETURNING id`,
    [`${MARCA} S.L.`, SERIE]);
  proyecto = await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [MARCA, MARCA.toLowerCase(), MARCA, emisor.id]);
  f1 = await factura(D.d6);
  f2 = await factura(D.d5);
  f3 = await factura(D.d1);
});

afterAll(async () => {
  const quita = (sql, p) => q(sql, p).catch(() => {});
  await quita('DELETE FROM invoices WHERE project_id = $1', [proyecto?.id]);
  await quita('DELETE FROM invoice_sequences WHERE serie = $1', [SERIE]);
  await quita('DELETE FROM projects WHERE id = $1', [proyecto?.id]);
  await quita('DELETE FROM invoice_issuers WHERE id = $1', [emisor?.id]);
  await pool.end();
});

describe('Subir una factura de número para meter las que faltan', () => {
  it('la serie empieza 1, 2, 3', async () => {
    expect([await numeroDe(f1.id), await numeroDe(f2.id), await numeroDe(f3.id)]).toEqual([1, 2, 3]);
  });

  it('la última sube de la 3 a la 6: quedan libres la 3, la 4 y la 5, y el contador va a la 6', async () => {
    await inv.updateBorrador(f3.id, { numero: 6 }, { soloBorrador: false });
    expect(await numeroDe(f3.id)).toBe(6);
    expect(await contador()).toBe(6);
  });

  it('en el hueco cabe una con fecha entre la anterior y la siguiente', async () => {
    const h = await enHueco(3, D.d4);
    expect(await numeroDe(h.id)).toBe(3);
    expect(await contador()).toBe(6);
  });

  it('en el hueco NO cabe una con fecha anterior a la de la factura de antes', async () => {
    await expect(enHueco(4, D.d4)).resolves.toBeTruthy(); // el mismo día que la 3: vale
    // La 5 del día -5 iría detrás de la 4, que es del día -4: no.
    await expect(enHueco(5, D.d5)).rejects.toMatchObject({ code: 'FECHA_FUERA_DE_ORDEN' });
  });

  it('subir una factura vieja por encima de otras más nuevas, no: la fecha no cumple', async () => {
    // La 1 es del día -6; en la 8 iría detrás de la 6, que es del día -1.
    await expect(inv.updateBorrador(f1.id, { numero: 8 }, { soloBorrador: false }))
      .rejects.toMatchObject({ code: 'FECHA_FUERA_DE_ORDEN' });
    expect(await numeroDe(f1.id)).toBe(1);
  });

  it('subirla con una fecha que sí cumple, en el mismo guardado, vale', async () => {
    await inv.updateBorrador(f1.id, { numero: 8, fechaEmision: D.d1 }, { soloBorrador: false });
    expect(await numeroDe(f1.id)).toBe(8);
  });

  it('un salto de más de HUECO_MAXIMO sigue siendo un error de tecleo', async () => {
    await expect(inv.updateBorrador(f3.id, { numero: 9 + inv.HUECO_MAXIMO + 1 }, { soloBorrador: false }))
      .rejects.toMatchObject({ code: 'NUMERO_SALTA' });
    expect(await numeroDe(f3.id)).toBe(6);
  });

  it('corregir otro dato sin tocar número ni fecha no mira el orden', async () => {
    await expect(inv.updateBorrador(f2.id, { clienteCiudad: 'Sevilla' }, { soloBorrador: false })).resolves.toBeTruthy();
  });
});
