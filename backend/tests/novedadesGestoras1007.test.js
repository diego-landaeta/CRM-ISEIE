import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';

/**
 * CRM-ISEIE#1007 (gemela de CRM#1400) · Novedades: enviar el resumen de una
 * versión a las gestoras desde la pantalla (delegada por Diego el 04/12).
 *
 * El 04/12 el correo «Lo nuevo del CRM esta semana» a las gestoras se mandó
 * con un guión en el servidor. Esto lo hace desde el CRM, sin entrar por
 * SSH: lista de gestoras y líderes activas, se puede excluir a quien no
 * toque, el correo sale con la plantilla común y la marca de CADA persona
 * (no la única del CRM que usa el envío al equipo), y no se repite a nadie
 * aunque se mande otra vez con otra selección (clave por persona y versión).
 *
 * `NODE_ENV=production` para que el freno de correos (que fuera de
 * producción bloquea todo sin lista blanca) no tape la prueba; `fetch` va
 * simulado para no llamar a Brevo de verdad. Lo demás —la base, el freno, el
 * registro de correos— es el de siempre: solo se evita la llamada HTTP.
 *
 *   DATABASE_URL=... npx vitest run tests/novedadesGestoras1007.test.js
 */

process.env.NODE_ENV = 'production';
process.env.BREVO_API_KEY = 'clave-de-pruebas-falsa';

const peticiones = [];
beforeEach(() => {
  peticiones.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (_url, o) => {
    peticiones.push(JSON.parse(o.body));
    return { ok: true, status: 201, json: async () => ({ messageId: `m-${peticiones.length}` }), text: async () => '' };
  }));
});

const { default: pool } = await import('../src/shared/config/db.js');
const service = await import('../src/modules/novedades/novedades.service.js');
const { ACTUAL } = await import('../src/modules/novedades/versiones.js');

const VERSION = ACTUAL.version;
const MARCA = `C1007${Date.now().toString(36)}`;
const marca = MARCA.toLowerCase();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [] };

async function persona(nombre, email, role, active = true) {
  const u = await one(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, $4) RETURNING id`,
    [nombre, email, role, active]);
  ids.users.push(u.id);
  return u.id;
}
async function campus(nombre, slug) {
  const p = await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id`,
    [nombre, slug, `${MARCA}-k-${slug}`]);
  ids.projects.push(p.id);
  return p.id;
}
const enCampus = (userId, projectId) => q(
  `INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)`, [userId, projectId]);

let ana; let bea; let carla; let diana; let campusA; let campusB;

beforeAll(async () => {
  campusA = await campus(`${MARCA} Campus A`, `${marca}-a`);
  campusB = await campus(`${MARCA} Campus B`, `${marca}-b`);

  // Ana: gestora activa, su único campus es A.
  ana = await persona(`${MARCA} Ana`, `ana@${marca}.test`, 'gestor');
  await enCampus(ana, campusA);
  // Bea: líder de equipo activa, su único campus es B (marca distinta de la de Ana).
  bea = await persona(`${MARCA} Bea`, `bea@${marca}.test`, 'lider_equipo');
  await enCampus(bea, campusB);
  // Carla: admin activa (no es gestora ni líder: no debe salir en la lista).
  carla = await persona(`${MARCA} Carla`, `carla@${marca}.test`, 'admin');
  await enCampus(carla, campusA);
  // Diana: gestora pero INACTIVA (no debe salir en la lista).
  diana = await persona(`${MARCA} Diana`, `diana@${marca}.test`, 'gestor', false);
  await enCampus(diana, campusA);
}, 60000);

afterAll(async () => {
  await q(`DELETE FROM email_envios WHERE clave LIKE $1`, [`novedades:gestoras:%:%`]).catch(() => {});
  await q(`DELETE FROM novedades_envios WHERE alcance = 'gestoras' AND enviado_por = ANY($1::int[])`, [ids.users]).catch(() => {});
  await q(`DELETE FROM user_projects WHERE user_id = ANY($1::int[])`, [ids.users]).catch(() => {});
  await q(`DELETE FROM users WHERE id = ANY($1::int[])`, [ids.users]).catch(() => {});
  await q(`DELETE FROM projects WHERE id = ANY($1::int[])`, [ids.projects]).catch(() => {});
  await pool.end();
}, 60000);

describe('candidatasGestoras: quién puede recibirlo', () => {
  it('solo gestoras y líderes activas, sin admin ni inactivas', async () => {
    const lista = await service.candidatasGestoras(VERSION);
    const emails = lista.map((p) => p.email);
    expect(emails).toContain(`ana@${marca}.test`);
    expect(emails).toContain(`bea@${marca}.test`);
    expect(emails).not.toContain(`carla@${marca}.test`);
    expect(emails).not.toContain(`diana@${marca}.test`);
    expect(lista.every((p) => p.yaEnviado === false)).toBe(true);
  });
});

describe('enviarGestoras: a quién se le manda, con la marca de cada una', () => {
  it('manda a las elegidas, cada una con la marca de SU campus', async () => {
    const r = await service.enviarGestoras(VERSION, { userId: carla, ids: [ana, bea] });
    expect(r.personas).toBe(2);
    expect(r.correos).toBe(2);
    expect(r.fallos).toEqual([]);

    expect(peticiones.length).toBe(2);
    const nombres = peticiones.map((p) => p.sender.name);
    expect(nombres).toContain(`${MARCA} Campus A`);
    expect(nombres).toContain(`${MARCA} Campus B`);
    // Cada una ve el logo/nombre de SU campus, no el de la otra.
    const deAna = peticiones.find((p) => p.to[0].email === `ana@${marca}.test`);
    const deBea = peticiones.find((p) => p.to[0].email === `bea@${marca}.test`);
    expect(deAna.htmlContent).toContain(`${MARCA} Campus A`);
    expect(deAna.htmlContent).not.toContain(`${MARCA} Campus B`);
    expect(deBea.htmlContent).toContain(`${MARCA} Campus B`);
    expect(deBea.htmlContent).not.toContain(`${MARCA} Campus A`);
  });

  it('queda en novedades_envios quién lo mandó y a cuántas', async () => {
    const { rows } = await pool.query(
      `SELECT * FROM novedades_envios WHERE version = $1 AND alcance = 'gestoras' AND enviado_por = $2 ORDER BY id DESC LIMIT 1`,
      [VERSION, carla]);
    expect(rows[0].personas).toBe(2);
    expect(rows[0].correos).toBe(2);
  });

  it('no se repite: una segunda vez con las mismas no manda nada', async () => {
    const lista = await service.candidatasGestoras(VERSION);
    expect(lista.find((p) => p.id === ana).yaEnviado).toBe(true);
    expect(lista.find((p) => p.id === bea).yaEnviado).toBe(true);

    await expect(service.enviarGestoras(VERSION, { userId: carla, ids: [ana, bea] }))
      .rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(peticiones.length).toBe(0);
  });

  it('con una nueva (Diana, ahora activa) y una ya enviada (Ana): solo manda a la nueva', async () => {
    await pool.query(`UPDATE users SET active = true WHERE id = $1`, [diana]);
    const r = await service.enviarGestoras(VERSION, { userId: carla, ids: [ana, diana] });
    expect(r.personas).toBe(1);
    expect(r.correos).toBe(1);
    expect(peticiones.length).toBe(1);
    expect(peticiones[0].to[0].email).toBe(`diana@${marca}.test`);
  });

  it('a quien no es gestora ni líder (Carla) no se le manda nada', async () => {
    await expect(service.enviarGestoras(VERSION, { userId: carla, ids: [carla] }))
      .rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(peticiones.length).toBe(0);
  });
});

describe('previsualizarGestoras: una vista por marca', () => {
  it('dos elegidas de campus distintos dan dos vistas, cada una con su nombre', async () => {
    const vistas = await service.previsualizarGestoras(VERSION, [ana, bea]);
    expect(vistas.length).toBe(2);
    const nombres = vistas.map((v) => v.nombre).sort();
    expect(nombres).toEqual([`${MARCA} Campus A`, `${MARCA} Campus B`].sort());
    for (const v of vistas) expect(v.personas).toBe(1);
  });

  it('una sola elegida da una sola vista', async () => {
    const vistas = await service.previsualizarGestoras(VERSION, [ana]);
    expect(vistas.length).toBe(1);
    expect(vistas[0].nombre).toBe(`${MARCA} Campus A`);
  });

  it('sin nadie elegido, se queja en vez de mandar una vista vacía', async () => {
    await expect(service.previsualizarGestoras(VERSION, [])).rejects.toMatchObject({ statusCode: 400 });
  });
});