import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';

/**
 * #1329 · Borrado de las capturas de meses pagados, contra la base de verdad y
 * con R2 simulado. Sin base levantada se salta.
 */
const r2 = vi.hoisted(() => ({ borradas: [], falla: null }));
vi.mock('../src/shared/services/r2.service.js', () => ({
  uploadToR2: async () => {},
  getFromR2: async () => null,
  deleteFromR2: async (k) => {
    if (r2.falla === k) throw new Error('sin R2');
    r2.borradas.push(k);
  },
}));

const { query } = await import('../src/shared/config/db.js');
const hayBase = await query('SELECT 1 FROM horas_borrados LIMIT 1').then(() => true, () => false);
const { ensayo, borrarPagadas } = await import('../src/modules/horas/horas.borrado.js');

const marca = `b1329${Date.now().toString(36)}`;
const HOY = new Date('2026-06-20T10:00:00Z');
let n = 0;
const hex = () => (Date.now().toString(16) + (n += 1).toString(16).padStart(6, '0')).padStart(32, '0').slice(-32);

describe.skipIf(!hayBase)('#1329 · borrar capturas de meses pagados', () => {
  const usuarios = [];
  const fichas = [];
  let empresas;

  /** Una persona con sus capturas y, si se pide, su ficha de colaborador en `en` empresas. */
  async function persona({ en = 1, momentos = ['2026-05-10T09:00:00Z'], dias = null } = {}) {
    const i = usuarios.length + 1;
    const { rows: [u] } = await query(
      "INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'colaborador') RETURNING id",
      [`${marca}-${i}`, `${marca}-${i}@example.test`],
    );
    usuarios.push(u.id);
    let ficha = null;
    if (en) {
      ({ rows: [{ id: ficha }] } = await query(
        'INSERT INTO colaboradores (nombre, email, user_id) VALUES ($1, $2, $3) RETURNING id',
        [`${marca}-${i}`, `${marca}-${i}@example.test`, u.id],
      ));
      fichas.push(ficha);
      for (const e of empresas.slice(0, en)) {
        await query("INSERT INTO colaborador_empresas (colaborador_id, issuer_id, created_at) VALUES ($1, $2, '2026-01-01')", [ficha, e]);
      }
    }
    if (dias !== null) await query('INSERT INTO horas_ajustes (user_id, dias_tras_pago) VALUES ($1, $2)', [u.id, dias]);
    const claves = [];
    for (const momento of momentos) {
      const tramo = hex();
      await query(
        "INSERT INTO horas_tramos (id, user_id, inicio, fin, abierto) VALUES ($1, $2, $3, $3::timestamptz + INTERVAL '1 minute', false)",
        [tramo, u.id, momento],
      );
      const id = hex();
      claves.push(`prueba/${id}.webp`);
      await query(
        'INSERT INTO horas_capturas (id, tramo_id, user_id, momento, segundos, actividad, r2_key, bytes) VALUES ($1, $2, $3, $4, 60, 80, $5, 10)',
        [id, tramo, u.id, momento, claves.at(-1)],
      );
    }
    const factura = (empresa, { pagada = null, anulada = false, sin = false, mes = '2026-05-01' } = {}) => query(
      `INSERT INTO facturas_colaborador (colaborador_id, issuer_id, periodo, subida_at, validada_at, pagada_at, anulada_at, sin_factura_at)
       VALUES ($1, $2, $3, NOW(), NOW(), $4, $5, $6)`,
      [ficha, empresas[empresa], mes, pagada, anulada ? new Date() : null, sin ? new Date() : null],
    );
    return { id: u.id, claves, factura };
  }

  const borraria = async (p, hoy = HOY) => (await ensayo(hoy)).meses.filter((m) => m.user_id === p.id).reduce((s, m) => s + m.capturas, 0);

  async function limpiar() {
    await query('DELETE FROM facturas_colaborador WHERE colaborador_id = ANY($1::int[])', [fichas]);
    await query('DELETE FROM colaboradores WHERE id = ANY($1::int[])', [fichas]);
    await query('DELETE FROM horas_tramos WHERE user_id = ANY($1::int[])', [usuarios]);
    await query('DELETE FROM users WHERE id = ANY($1::int[])', [usuarios]);
  }

  beforeAll(async () => {
    empresas = [];
    for (const i of [1, 2]) {
      const { rows: [e] } = await query('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${marca} E${i}`, `${marca}-${i}`]);
      empresas.push(e.id);
    }
  });
  beforeEach(async () => {
    await limpiar();
    r2.borradas.length = 0;
    r2.falla = null;
    vi.stubEnv('HORAS_ACTIVO', '1');
    vi.stubEnv('HORAS_BORRADO_ACTIVO', '1');
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await limpiar();
    await query('DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [empresas]);
  });

  it('pagado hace 10 días justos se borra; con 9, todavía no', async () => {
    const p = await persona();
    await p.factura(0, { pagada: '2026-06-10' });
    expect(await borraria(p, new Date('2026-06-19T10:00:00Z'))).toBe(0);
    expect(await borraria(p)).toBe(1);
  });

  it('el plazo es el de los ajustes', async () => {
    const p = await persona({ dias: 30 });
    await p.factura(0, { pagada: '2026-06-01' });
    expect(await borraria(p)).toBe(0);
    expect(await borraria(p, new Date('2026-07-01T10:00:00Z'))).toBe(1);
  });

  it('sin ficha, sin factura, sin pagar o con la factura anulada no se borra nunca', async () => {
    const sinFicha = await persona({ en: 0 });
    const sinFactura = await persona();
    const sinPagar = await persona();
    await sinPagar.factura(0);
    const anulada = await persona();
    await anulada.factura(0, { pagada: '2026-06-01', anulada: true });
    const soloNoCobra = await persona();
    await soloNoCobra.factura(0, { sin: true });
    for (const p of [sinFicha, sinFactura, sinPagar, anulada, soloNoCobra]) {
      expect(await borraria(p, new Date('2027-06-20T10:00:00Z'))).toBe(0);
    }
  });

  it('parado para una persona no se borra lo suyo; al quitarlo, vuelve a su plazo', async () => {
    const p = await persona({ dias: 10 });
    await p.factura(0, { pagada: '2026-06-01' });
    await query('UPDATE horas_ajustes SET conservar = true WHERE user_id = $1', [p.id]);
    expect(await borraria(p, new Date('2027-06-20T10:00:00Z'))).toBe(0);
    await query('UPDATE horas_ajustes SET conservar = false WHERE user_id = $1', [p.id]);
    expect(await borraria(p)).toBe(1);
  });

  it('pago deshecho: deja de ser elegible', async () => {
    const p = await persona();
    await p.factura(0, { pagada: '2026-06-01' });
    expect(await borraria(p)).toBe(1);
    await query('UPDATE facturas_colaborador SET pagada_at = NULL WHERE colaborador_id = ANY($1::int[])', [fichas]);
    expect(await borraria(p)).toBe(0);
  });

  it('con dos empresas hacen falta las dos; «no facturo a esta» cuenta como resuelta', async () => {
    const p = await persona({ en: 2 });
    await p.factura(0, { pagada: '2026-06-01' });
    expect(await borraria(p)).toBe(0);
    await p.factura(1);
    expect(await borraria(p)).toBe(0);
    await query('UPDATE facturas_colaborador SET sin_factura_at = NOW() WHERE issuer_id = $1 AND colaborador_id = ANY($2::int[])', [empresas[1], fichas]);
    expect(await borraria(p)).toBe(1);
  });

  it('el mes es el de Madrid y el mes en curso no se toca', async () => {
    // 31/05 a las 23:30 UTC ya es 1 de junio en Madrid.
    const p = await persona({ momentos: ['2026-05-31T21:00:00Z', '2026-05-31T23:30:00Z'] });
    await p.factura(0, { pagada: '2026-06-01' });
    await p.factura(0, { pagada: '2026-06-02', mes: '2026-06-01' });
    expect(await borraria(p)).toBe(1);
  });

  it('el ensayo no borra; con el interruptor apagado tampoco', async () => {
    const p = await persona();
    await p.factura(0, { pagada: '2026-06-01' });
    await ensayo(HOY);
    vi.stubEnv('HORAS_BORRADO_ACTIVO', '');
    expect(await borrarPagadas({ ahora: HOY })).toEqual({ borradas: 0, fallidas: 0 });
    vi.stubEnv('HORAS_BORRADO_ACTIVO', '1');
    vi.stubEnv('HORAS_ACTIVO', '');
    expect(await borrarPagadas({ ahora: HOY })).toEqual({ borradas: 0, fallidas: 0 });
    expect(r2.borradas).toEqual([]);
  });

  it('borra por lotes, deja registro, conserva horas y actividad, y reintenta lo que falló', async () => {
    const p = await persona({ momentos: [1, 2, 3, 4, 5].map((d) => `2026-05-0${d}T09:00:00Z`) });
    await p.factura(0, { pagada: '2026-06-01' });
    const { rows: [{ ultimo }] } = await query('SELECT COALESCE(MAX(id), 0) AS ultimo FROM horas_borrados');
    r2.falla = p.claves[1];
    expect(await borrarPagadas({ ahora: HOY, lote: 2 })).toEqual({ borradas: 4, fallidas: 1 });
    expect(r2.borradas).toHaveLength(4);
    const { rows: registro } = await query('SELECT borradas, fallidas FROM horas_borrados WHERE id > $1 ORDER BY id', [ultimo]);
    expect([registro.reduce((s, r) => s + r.borradas, 0), registro.reduce((s, r) => s + r.fallidas, 0)]).toEqual([4, 1]);
    const { rows: [quedan] } = await query(
      `SELECT COUNT(*)::int AS capturas, SUM(actividad)::int AS actividad,
              COUNT(*) FILTER (WHERE imagen_borrada_at IS NULL)::int AS con_imagen,
              (SELECT COUNT(*)::int FROM horas_tramos WHERE user_id = $1) AS tramos
         FROM horas_capturas WHERE user_id = $1`, [p.id],
    );
    expect(quedan).toEqual({ capturas: 5, actividad: 400, con_imagen: 1, tramos: 5 });
    r2.falla = null;
    expect(await borrarPagadas({ ahora: HOY, lote: 2 })).toEqual({ borradas: 1, fallidas: 0 });
  });
});
