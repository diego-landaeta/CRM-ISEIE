import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pool from '../src/shared/config/db.js';
import { findUserByEmail } from '../src/modules/leads/lead.model.js';

/**
 * Make asigna por correo. Si a una gestora se le cambia en el CRM y en Make
 * sigue el viejo, el prospecto se iba a otra sin avisar (30/12/2026). Ahora se
 * la reconoce por el cambio que quedó en el Registro. Con base real.
 */
const MARCA = `ant${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const correo = (n) => `${n}@${MARCA}.test`;
const ids = [];

const persona = async (nombre, email) => {
  const [u] = await q(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`, [`${MARCA} ${nombre}`, email]);
  ids.push(u.id);
  return u.id;
};
const cambio = (id, de, a) => q(
  `INSERT INTO user_activity_log (user_id, action, details) VALUES ($1, 'usuario.cambiar_correo', $2)`,
  [id, JSON.stringify({ usuario_id: id, nombre: 'x', de, a })]);

let gestora;
beforeAll(async () => {
  gestora = await persona('Gestora', correo('nuevo'));
  await cambio(gestora, correo('viejo'), correo('nuevo'));
});
afterAll(async () => {
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids]);
});

describe('la gestora se reconoce también por su correo anterior', () => {
  it('con el nuevo y con el viejo, sin distinguir mayúsculas', async () => {
    expect((await findUserByEmail(correo('nuevo'))).id).toBe(gestora);
    expect((await findUserByEmail(correo('VIEJO'))).id).toBe(gestora);
  });

  it('un correo que nunca fue de nadie sigue sin encontrarse', async () => {
    expect(await findUserByEmail(correo('nadie'))).toBeNull();
  });

  it('si el correo viejo lo tiene hoy otra persona, es de esa persona', async () => {
    await cambio(gestora, correo('heredado'), correo('nuevo'));
    const otra = await persona('Otra', correo('heredado'));
    expect((await findUserByEmail(correo('heredado'))).id).toBe(otra);
    // Aunque esa otra ya no trabaje aquí: no se le da a la de antes.
    await q('UPDATE users SET ya_no_trabaja_aqui = true WHERE id = $1', [otra]);
    expect(await findUserByEmail(correo('heredado'))).toBeNull();
  });

  it('si lo tuvieron dos, vale el cambio más reciente', async () => {
    const segunda = await persona('Segunda', correo('segunda'));
    await cambio(gestora, correo('compartido'), correo('nuevo'));
    await cambio(segunda, correo('compartido'), correo('segunda'));
    expect((await findUserByEmail(correo('compartido'))).id).toBe(segunda);
  });

  it('quien está de baja o desactivada no recibe por su correo viejo', async () => {
    const baja = await persona('Baja', correo('baja'));
    await cambio(baja, correo('bajavieja'), correo('baja'));
    await q('UPDATE users SET ya_no_trabaja_aqui = true WHERE id = $1', [baja]);
    expect(await findUserByEmail(correo('bajavieja'))).toBeNull();
    await q('UPDATE users SET ya_no_trabaja_aqui = false, active = false WHERE id = $1', [baja]);
    expect(await findUserByEmail(correo('bajavieja'))).toBeNull();
  });
});
