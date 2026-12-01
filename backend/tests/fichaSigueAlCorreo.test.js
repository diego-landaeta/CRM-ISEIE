import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pool from '../src/shared/config/db.js';
import { cambiarCorreo } from '../src/modules/users/user.service.js';

/**
 * La ficha de colaborador sigue al correo de acceso (30/11, Diego). Ángel José
 * (ISEIE) y Paola (360) cambiaron el correo con el que entran al CRM y el
 * enlace de «Tu factura de noviembre» se fue al viejo, que era el de su ficha.
 *
 *   · la ficha con el MISMO correo que el acceso viejo pasa al nuevo;
 *   · la que tenía OTRO a propósito (el de facturar) no se toca.
 *
 * Contra la base real.
 */

const MARCA = `FSC${Date.now().toString(36)}`;
const m = MARCA.toLowerCase();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], colaboradores: [] };
let ANA; let LUIS; let FICHA_ANA; let FICHA_LUIS;

beforeAll(async () => {
  const persona = async (n) => {
    const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
      [`${MARCA} ${n}`, `${n}@${m}.test`]);
    ids.users.push(u.id);
    return u.id;
  };
  const ficha = async (userId, email) => {
    const c = await one(`INSERT INTO colaboradores (nombre, email, user_id) VALUES ($1, $2, $3) RETURNING id`,
      [`${MARCA} ficha ${userId}`, email, userId]);
    ids.colaboradores.push(c.id);
    return c.id;
  };
  ANA = await persona('ana');
  LUIS = await persona('luis');
  FICHA_ANA = await ficha(ANA, `ANA@${m}.test`); // el mismo que el acceso (mayúsculas aparte)
  FICHA_LUIS = await ficha(LUIS, `facturas.luis@${m}.test`); // otro, a propósito
});

afterAll(async () => {
  await q('DELETE FROM colaboradores WHERE id = ANY($1::int[])', [ids.colaboradores]);
  await q('DELETE FROM cambios_de_correo WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM refresh_tokens WHERE user_id = ANY($1::int[])', [ids.users]).catch(() => {});
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await pool.end();
});

const correoDeLaFicha = async (id) => (await one('SELECT email FROM colaboradores WHERE id = $1', [id])).email;

describe('la ficha de colaborador sigue al correo de acceso', () => {
  it('si la ficha tenía el correo viejo, pasa al nuevo', async () => {
    await cambiarCorreo(ANA, `ana.nueva@${m}.test`);
    expect(await correoDeLaFicha(FICHA_ANA)).toBe(`ana.nueva@${m}.test`);
  });

  it('si la ficha tenía otro a propósito, no se toca', async () => {
    await cambiarCorreo(LUIS, `luis.nuevo@${m}.test`);
    expect(await correoDeLaFicha(FICHA_LUIS)).toBe(`facturas.luis@${m}.test`);
  });
});
