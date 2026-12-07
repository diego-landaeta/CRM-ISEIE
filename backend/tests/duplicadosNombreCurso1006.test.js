import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * CRM-ISEIE#1006 — Duplicados: avisar de fichas del mismo campus con el
 * mismo nombre y el mismo curso el mismo día.
 *
 * El 02/12 entraron en ICTESS dos fichas de la misma persona por el mismo
 * curso con una hora de diferencia ("Irene Oubiña", con correo, e "Irene",
 * sin correo y con otro móvil) y nadie lo vio: la detección de siempre solo
 * mira correo/teléfono/whatsapp. Esto prueba la regla nueva, que se suma al
 * mismo Union-Find de `listDuplicateGroups` sin tocar la de siempre.
 *
 *   npx vitest run tests/duplicadosNombreCurso1006.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const leadService = await import('../src/modules/leads/lead.service.js');

const MARCA = `DNC${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { projects: [], products: [], leads: [] };

let PROYECTO_A; let PROYECTO_B; let PRODUCTO_A; let PRODUCTO_B;
const BASE = new Date('2026-12-01T10:00:00Z');
const horas = (h) => new Date(BASE.getTime() + h * 3600 * 1000).toISOString();

async function proyecto(n) {
  const [p] = await q(
    `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} ${n}`, `${MARCA.toLowerCase()}-${n}`, `${MARCA}-key-${n}`]
  );
  ids.projects.push(p.id);
  return p.id;
}
async function producto(projectId, n) {
  const [p] = await q(
    `INSERT INTO products (project_id, nombre, precio, active) VALUES ($1, $2, 300, TRUE) RETURNING id`,
    [projectId, `${MARCA} ${n}`]
  );
  ids.products.push(p.id);
  return p.id;
}
async function lead({ projectId, nombre, productoId, horaFecha, email = null }) {
  const correo = email || `${MARCA.toLowerCase()}.${ids.leads.length}@lead.test`;
  const [l] = await q(
    `INSERT INTO leads (project_id, nombre, email, producto_interes_id, fecha_solicitud)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [projectId, nombre, correo, productoId, horas(horaFecha)]
  );
  ids.leads.push(l.id);
  return l.id;
}

let L1; let L2; let L3; let L4; let L5;
let CADENA_A; let CADENA_B; let CADENA_C;

beforeAll(async () => {
  PROYECTO_A = await proyecto('a');
  PROYECTO_B = await proyecto('b');
  PRODUCTO_A = await producto(PROYECTO_A, 'curso-a');
  PRODUCTO_B = await producto(PROYECTO_A, 'curso-b');

  // Caso 1: mismo campus, mismo nombre de pila (tilde/mayúscula distinta),
  // mismo producto, 2h de diferencia → deben agruparse.
  L1 = await lead({ projectId: PROYECTO_A, nombre: 'José Uno', productoId: PRODUCTO_A, horaFecha: 0 });
  L2 = await lead({ projectId: PROYECTO_A, nombre: 'jose Dos', productoId: PRODUCTO_A, horaFecha: 2 });

  // Caso 2: mismo nombre y producto, pero a más de 48h de L1 Y de L2 → NO se agrupan.
  L3 = await lead({ projectId: PROYECTO_A, nombre: 'José Tres', productoId: PRODUCTO_A, horaFecha: 51 });

  // Caso 3: mismo nombre y dentro de 48h, pero producto distinto → NO se agrupan.
  L4 = await lead({ projectId: PROYECTO_A, nombre: 'José Cuatro', productoId: PRODUCTO_B, horaFecha: 1 });

  // Caso 4: mismo nombre, mismo producto (reutilizando el id de PRODUCTO_A) y
  // dentro de 48h, pero de OTRO campus → NO se agrupan (el join exige mismo
  // project_id, aunque el id de producto coincida).
  L5 = await lead({ projectId: PROYECTO_B, nombre: 'José Cinco', productoId: PRODUCTO_A, horaFecha: 1 });

  // Caso 5 (encadenado): A comparte correo con B, y A comparte nombre+producto
  // +48h con C — B y C no comparten nada entre sí. Las tres deben caer en un
  // solo grupo, con motivos 'correo' y 'nombre_curso'.
  const correoCompartido = `${MARCA.toLowerCase()}.compartido@lead.test`;
  CADENA_A = await lead({ projectId: PROYECTO_A, nombre: 'Carla Enlace', productoId: PRODUCTO_B, horaFecha: 10, email: correoCompartido });
  CADENA_B = await lead({ projectId: PROYECTO_A, nombre: 'Carla Otra Persona', productoId: PRODUCTO_A, horaFecha: 99, email: correoCompartido });
  CADENA_C = await lead({ projectId: PROYECTO_A, nombre: 'Carla Tercera', productoId: PRODUCTO_B, horaFecha: 11 });
}, 60000);

afterAll(async () => {
  await q(`DELETE FROM leads WHERE id = ANY($1::int[])`, [ids.leads]);
  await q(`DELETE FROM products WHERE id = ANY($1::int[])`, [ids.products]);
  await q(`DELETE FROM projects WHERE id = ANY($1::int[])`, [ids.projects]);
  await pool.end();
}, 60000);

function grupoDe(groups, id) {
  return groups.find((g) => g.leads.some((l) => l.id === id));
}

describe('CRM-ISEIE#1006 — mismo nombre de pila + mismo producto + menos de 48h', () => {
  it('agrupa dos fichas con nombre de pila distinto en tilde/mayúscula, mismo producto, 2h de diferencia', async () => {
    const { groups } = await leadService.listDuplicateGroups({ projectId: PROYECTO_A });
    const g = grupoDe(groups, L1);
    expect(g).toBeTruthy();
    expect(g.leads.map((l) => l.id).sort()).toEqual([L1, L2].sort());
    expect(g.motivos).toContain('nombre_curso');
  });

  it('NO agrupa si la diferencia es de más de 48h', async () => {
    const { groups } = await leadService.listDuplicateGroups({ projectId: PROYECTO_A });
    const g = grupoDe(groups, L3);
    expect(g).toBeFalsy();
  });

  it('NO agrupa si el producto de interés es distinto', async () => {
    const { groups } = await leadService.listDuplicateGroups({ projectId: PROYECTO_A });
    const g = grupoDe(groups, L4);
    expect(g).toBeFalsy();
  });

  it('NO agrupa fichas de otro campus, aunque coincida el id de producto', async () => {
    const { groups } = await leadService.listDuplicateGroups({ projectId: PROYECTO_B });
    const g = grupoDe(groups, L5);
    expect(g).toBeFalsy();
  });

  it('encadena un grupo por correo con otro por nombre+producto+48h en un solo grupo', async () => {
    const { groups } = await leadService.listDuplicateGroups({ projectId: PROYECTO_A });
    const g = grupoDe(groups, CADENA_A);
    expect(g).toBeTruthy();
    expect(g.leads.map((l) => l.id).sort()).toEqual([CADENA_A, CADENA_B, CADENA_C].sort());
    expect(g.motivos).toContain('correo');
    expect(g.motivos).toContain('nombre_curso');
  });
});
