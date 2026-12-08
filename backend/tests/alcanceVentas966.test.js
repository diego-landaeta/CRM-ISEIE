import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#966 (gemela de CRM#1356) · Las rutas de una venta, con el alcance de quien pregunta.
 *
 * La sospecha (revisión de la #1350): `GET /conversions/:id`, `/installments`,
 * `/documento-al-cobrar`, `/documentos-cuotas`, `/reparto`, `/refunds`,
 * `/adicionales` y `/baja` solo pedían el permiso, y una gestora que conociera
 * el id leía la venta de otra. Esta prueba lo comprueba RUTA A RUTA, con una
 * venta de una gestora y otra gestora del MISMO campus (y con el mismo permiso):
 *
 *   · la de otra gestora: 404, como si no existiera (no se confirma que el id
 *     existe), y sin un dato de la venta en la respuesta;
 *   · la dueña: no es 404 (el «no» no viene de que le falte el permiso);
 *   · un id que no es un número: 400 (antes, en las dos rutas de la #1350, un 500).
 *
 *   npx vitest run tests/alcanceVentas966.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/conversions/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `ALC${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { users: [], projects: [], leads: [], conversions: [] };
let P; let DUENA; let OTRA; let VENTA;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

async function persona(n, role, campus = []) {
  const [u] = await q(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
    [`${MARCA} ${n}`, `${n.toLowerCase()}@${MARCA.toLowerCase()}.test`, role]);
  ids.users.push(u.id);
  for (const c of campus) await q(`INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)`, [u.id, c]);
  return u;
}

// Las rutas de lectura de la issue, con lo que les hace falta en la URL.
const RUTAS = (id) => [
  `/api/conversions/${id}`,
  `/api/conversions/${id}/installments`,
  `/api/conversions/${id}/documento-al-cobrar?importe=100`,
  `/api/conversions/${id}/documentos-cuotas`,
  `/api/conversions/${id}/reparto`,
  `/api/conversions/${id}/refunds`,
  `/api/conversions/${id}/adicionales`,
  `/api/conversions/${id}/baja`,
];

beforeAll(async () => {
  const [p] = await q(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} Campus`, MARCA.toLowerCase(), `${MARCA}-key`]);
  P = p.id; ids.projects.push(P);
  DUENA = await persona('DUENA', 'gestor', [P]);
  OTRA = await persona('OTRA', 'gestor', [P]);
  const [l] = await q(`INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, 'Alumna 1356', $2, $3) RETURNING id`,
    [P, `alumna@${MARCA.toLowerCase()}.test`, DUENA.id]);
  ids.leads.push(l.id);
  const [v] = await q(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, vendedora_id)
                       VALUES ($1, $2, 'Máster secreto 1356', 900, $3) RETURNING id`, [l.id, P, DUENA.id]);
  VENTA = v.id; ids.conversions.push(VENTA);
  await q(`INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento) VALUES ($1, 1, 900, '2026-12-01')`, [VENTA]);
}, 60000);

afterAll(async () => {
  await q(`DELETE FROM conversion_installments WHERE conversion_id = ANY($1)`, [ids.conversions]);
  await q(`DELETE FROM conversions WHERE id = ANY($1)`, [ids.conversions]);
  await q(`DELETE FROM leads WHERE id = ANY($1)`, [ids.leads]);
  await q(`DELETE FROM user_projects WHERE user_id = ANY($1)`, [ids.users]);
  await q(`DELETE FROM users WHERE id = ANY($1)`, [ids.users]);
  await q(`DELETE FROM projects WHERE id = ANY($1)`, [ids.projects]);
});

describe('la venta de otra gestora, ruta a ruta (#1356)', () => {
  for (const [i, ruta] of RUTAS(':venta').entries()) {
    it(`${ruta.replace(/\?.*/, '')}: otra gestora del campus recibe 404 y ningún dato; la dueña, no`, async () => {
      const url = RUTAS(VENTA)[i];
      const ajena = await request.get(url).set(como(OTRA));
      expect(ajena.status).toBe(404);
      expect(JSON.stringify(ajena.body)).not.toContain('Máster secreto 1356');
      const suya = await request.get(url).set(como(DUENA));
      expect(suya.status).not.toBe(404);
      expect(suya.status).toBeLessThan(500);
    });
  }

  it('la de otra gestora responde igual que una venta que no existe', async () => {
    const ajena = await request.get(`/api/conversions/${VENTA}`).set(como(OTRA));
    const inexistente = await request.get('/api/conversions/999999999').set(como(OTRA));
    expect(ajena.status).toBe(inexistente.status);
    expect(ajena.body).toEqual(inexistente.body);
  });

  it('un id que no es un número: 400, también en las dos rutas de la #1350', async () => {
    for (const ruta of ['/api/conversions/abc/documentos-cuotas', '/api/conversions/abc/documento-al-cobrar?importe=1', '/api/conversions/7.5']) {
      const r = await request.get(ruta).set(como(DUENA));
      expect(r.status, ruta).toBe(400);
    }
  });
});
