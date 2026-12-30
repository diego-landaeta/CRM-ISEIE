import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * #1329 · Lo que solo puede probarse con la base de verdad (migración 412): que
 * no quepan dos tramos solapados aunque lleguen a la vez, ni por fuera del
 * servicio, y que repetir un envío no duplique. Sin base levantada se salta.
 *
 *   npx vitest run tests/horasBase.test.js
 */

const { query } = await import('../src/shared/config/db.js');
const hayBase = await query('SELECT 1 FROM horas_tramos LIMIT 1').then(() => true, () => false);
const servicio = await import('../src/modules/horas/horas.service.js');

const marca = `h1329${Date.now().toString(36)}`;
const hex = (n) => (Date.now().toString(16) + n.toString(16)).padStart(32, '0').slice(-32);
const hace = (min) => new Date(Math.floor(Date.now() / 1000) * 1000 - min * 60000);

describe.skipIf(!hayBase)('#1329 · con la base', () => {
  let userId;
  let sesion;

  beforeAll(async () => {
    const { rows: [u] } = await query(
      "INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id",
      [marca, `${marca}@example.test`],
    );
    userId = u.id;
    sesion = { userId, equipoId: null, nombre: marca, role: 'gestor' };
    await servicio.aceptar(sesion, {});
  });

  afterAll(async () => {
    await query('DELETE FROM horas_tramos WHERE user_id = $1', [userId]);
    await query('DELETE FROM users WHERE id = $1', [userId]);
  });

  const tramo = (n, desde, hasta) => ({ id: hex(n), nota: '', inicio: hace(desde), fin: hace(hasta), abierto: false });

  it('dos envíos solapados a la vez: entra uno y el otro recibe 409', async () => {
    const r = await Promise.allSettled([
      servicio.guardarTramo(sesion, tramo(1, 60, 30)),
      servicio.guardarTramo(sesion, tramo(2, 50, 20)),
    ]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(r.find((x) => x.status === 'rejected').reason.statusCode).toBe(409);
  });

  it('el mismo envío dos veces a la vez no duplica', async () => {
    const t = tramo(3, 120, 100);
    await Promise.all([servicio.guardarTramo(sesion, t), servicio.guardarTramo(sesion, t)]);
    const { rows } = await query('SELECT id FROM horas_tramos WHERE id = $1', [t.id]);
    expect(rows).toHaveLength(1);
  });

  it('la base rechaza el solape aunque no pase por el servicio, y admite dos seguidos', async () => {
    const meter = (n, inicio, fin) => query(
      'INSERT INTO horas_tramos (id, user_id, inicio, fin) VALUES ($1, $2, $3, $4)', [hex(n), userId, inicio, fin],
    );
    const corte = hace(280);
    await meter(4, hace(300), corte);
    await meter(5, corte, hace(260));
    await expect(meter(6, hace(290), hace(270))).rejects.toMatchObject({ code: '23P01' });
  });
});
