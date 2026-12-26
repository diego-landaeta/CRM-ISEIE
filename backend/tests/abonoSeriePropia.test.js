import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pool from '../src/shared/config/db.js';
import { createRectificativa, nextNumero } from '../src/modules/invoices/invoices.model.js';

/**
 * El abono va en su propia numeración, nunca en la de las facturas.
 *
 * ICTESS, 14/12/2026: el abono de la proforma 2026/0110 salió «R-2026/0148» en
 * la serie de las facturas («ICTESS»). Se comió el 148 y las facturas saltaron
 * del 147 al 149. La causa: el abono «continúa la serie del último abono del
 * año», y el último era uno de octubre guardado en la serie de las facturas
 * (2026/0090). En CEDIA, en cambio, los abonos van en «RCEDIA».
 *
 * Con base (la de `db:preparar`). ANTES del arreglo, la primera prueba falla:
 * el abono sale en la serie de las facturas y con el número siguiente a ellas.
 */

const MARCA = `AB_${Date.now().toString(36)}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const ANO = Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Madrid', year: 'numeric' }).format(new Date()));
// La numeración es única por serie y año en toda la base: series propias de esta vuelta.
const S = `T${Date.now().toString(36).slice(-5).toUpperCase()}`;
let campus;
let usuario;

async function factura({ serie = S, numero, tipo = 'normal', total = 100, codigo = `${ANO}/${String(numero).padStart(4, '0')}` }) {
  const [f] = await q(
    `INSERT INTO invoices (project_id, serie, ano, numero, codigo, fecha_emision, cliente_nombre, cliente_nif,
                           cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, total, estado, tipo)
     VALUES ($1, $2, $3, $4, $5, CURRENT_DATE, $6, '—', 'Calle 1', 'Madrid', '28001', 'España',
             '[{"concepto":"Curso","cantidad":1,"precio_unitario":100}]'::jsonb, $7, $7, 'emitida', $8)
     RETURNING id, serie, numero, codigo`,
    [campus.id, serie, ANO, numero, codigo, `${MARCA} alumno`, total, tipo]);
  return f;
}

async function siguienteDe(serie) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const n = await nextNumero(client, campus.id, null, ANO, serie);
    await client.query('ROLLBACK');
    return n;
  } finally { client.release(); }
}

beforeAll(async () => {
  [campus] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [MARCA, MARCA.toLowerCase(), MARCA]);
  // Quién lo emite da igual aquí; en la base de la CI puede no haber ningún superadmin.
  [usuario = { id: null }] = await q("SELECT id FROM users WHERE role = 'superadmin' ORDER BY id LIMIT 1");
});

afterAll(async () => {
  if (campus) {
    await q('DELETE FROM invoices WHERE project_id = $1', [campus.id]);
    await q('DELETE FROM invoice_sequences WHERE project_id = $1', [campus.id]).catch(() => {});
    await q('DELETE FROM projects WHERE id = $1', [campus.id]);
  }
  await pool.end();
});

describe('el abono, en su propia numeración', () => {
  it('un abono viejo guardado en la serie de las facturas no arrastra al siguiente (caso ICTESS)', async () => {
    await factura({ numero: 89 });
    // El de octubre: un abono con la serie y el número de las facturas.
    await factura({ numero: 90, tipo: 'rectificativa', total: -2200 });
    const proforma = await factura({ numero: 110, tipo: 'proforma', total: 387 });
    await factura({ numero: 147 });

    const abono = await createRectificativa(proforma.id, { motivo: 'No paga', userId: usuario.id });

    expect(abono.serie).toBe(`R${S}`);
    expect(abono.numero).toBe(1);
    expect(abono.codigo).toBe(`R-${ANO}/0001`);
    // Y las facturas siguen donde estaban: la siguiente es la 148, sin hueco.
    expect(await siguienteDe(S)).toBe(148);
  });

  it('el siguiente abono sigue en la serie de abonos: el 2', async () => {
    const otra = await factura({ numero: 148 });
    const abono = await createRectificativa(otra.id, { motivo: 'Devolución', userId: usuario.id });
    expect(abono.serie).toBe(`R${S}`);
    expect(abono.numero).toBe(2);
    expect(abono.codigo).toBe(`R-${ANO}/0002`);
    expect(await siguienteDe(S)).toBe(149);
  });
});

describe('lo que ya funcionaba no cambia', () => {
  it('si la empresa ya tiene una serie de abonos propia (como la «R» de ISEIE), se continúa', async () => {
    const S2 = `${S}B`;
    const RS2 = `X${S}`; // una serie de abonos con otro nombre, que no usa ninguna factura
    await factura({ serie: RS2, numero: 6, tipo: 'rectificativa', total: -50, codigo: `${ANO}/R-6` });
    const f = await factura({ serie: S2, numero: 1 });
    const abono = await createRectificativa(f.id, { motivo: 'Anulación', userId: usuario.id });
    // Ojo: el abono más reciente del campus es el de la serie de abonos de la
    // primera prueba (R…, número 2) o este (6): gana el de número mayor, que es
    // una serie de abonos de verdad, nunca la de las facturas.
    expect(abono.serie).not.toBe(S2);
    expect(abono.serie).not.toBe(S);
    expect(abono.serie).toBe(RS2);
    expect(abono.codigo).toBe(`${ANO}/R-7`);
  });
});
