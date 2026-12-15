import {
  describe, it, expect, beforeAll, afterAll, beforeEach, vi,
} from 'vitest';
import { isIP } from 'node:net';

/**
 * CRM-ISEIE#879 · un buzón que deja de leerse (contraseña cambiada o servidor caído), contra la base
 * de verdad y con un servidor IMAP de mentira (no se toca ningún buzón real).
 *
 * Lo que pide la issue y se fija aquí:
 *   · un fallo no avisa; el segundo seguido sí, UNA vez, a quien gestiona los buzones de ese
 *     campus (`correos.buzones`), y no se repite mientras siga fallando;
 *   · dos fallos en el mismo minuto (el cron y «Traer del buzón» a la vez) cuentan como uno;
 *   · la espera de la lectura programada crece (1 h, 2 h, hasta 4 h); a mano, no se espera;
 *   · al volver a leerse, el aviso se retira solo y el estado se limpia;
 *   · tras retirarse, no sale otro del mismo buzón en 24 h;
 *   · contraseña cambiada y servidor caído, cada uno con su texto y qué hacer.
 *
 * Lo que pasa por la API (la pantalla de Buzones con el estado, la programada que se salta el
 * buzón en espera, cambiar la contraseña, «Probar» y quitar) está en buzonesCorreo701, que es
 * donde los buzones están activos (ver `leer`).
 *
 *   npx vitest run tests/buzonSinLeer879.test.js
 */

const MARCA = `BL${Date.now().toString(36)}`;
const dom = `${MARCA.toLowerCase()}.test`;
const CLAVE = `Clave-${MARCA}-secreta`;

/** Lo que hace el servidor de mentira: 'ok', 'clave' (rechaza la contraseña) o 'caido'. */
const servidor = { estado: 'ok', conexiones: 0 };

class ImapFlowFalso {
  constructor(opciones) { this.op = opciones; }
  on() { return this; }
  async connect() {
    servidor.conexiones += 1;
    if (servidor.estado === 'clave') {
      const e = new Error('Command failed'); e.authenticationFailed = true; throw e;
    }
    if (servidor.estado === 'caido') {
      throw Object.assign(new Error('connect ETIMEDOUT 203.0.113.10:993'), { code: 'ETIMEDOUT' });
    }
  }
  async mailboxOpen() { return { exists: 0 }; }
  async search() { return []; }
  async* fetch() { /* nada */ }
  async logout() {}
}
vi.mock('imapflow', () => ({ ImapFlow: ImapFlowFalso }));

const { default: pool } = await import('../src/shared/config/db.js');
const { leerUnBuzon, cifrarConexion, descifrarConexion } = await import('../src/shared/services/correo-entrante.service.js');
const { resolutor } = await import('../src/shared/services/correo-destino.js');
const { list } = await import('../src/modules/notifications/notifications.service.js');
const {
  TIPO, esperaTrasFallos, enlaceDelBuzon, explicar, enEspera,
} = await import('../src/modules/correos/buzones.lectura.js');

// DNS de mentira: sin red en las pruebas (203.0.113.0/24 es de documentación).
resolutor.lookup = async (host) => (isIP(host)
  ? [{ address: host, family: isIP(host) }]
  : [{ address: '203.0.113.10', family: 4 }]);

const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = (sql, p) => q(sql, p).then((r) => r[0]);
const ids = { users: [], projects: [], buzones: [] };

let MIO; let AJENO;
let SUPER; let ADMIN; let ADMIN_AJENO; let GESTORA;
let B_CLAVE; let B_CAIDO; let B_TODOS;

const T0 = new Date();
const min = (m) => new Date(T0.getTime() + m * 60000);

async function persona(n, role, campus = []) {
  const u = await one(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
    [`${MARCA} ${n}`, `${n.toLowerCase()}@${dom}`, role]);
  ids.users.push(u.id);
  for (const c of campus) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, c]);
  return u;
}

/** Un buzón INACTIVO (ver `leer`). */
async function buzon(nombre, local, projectId) {
  const direccion = `${local}@${dom}`;
  const c = cifrarConexion({ host: 'imap.hostinger.com', puerto: 993, usuario: direccion, clave: CLAVE });
  const b = await one(
    `INSERT INTO correo_buzones (nombre, direccion, project_id, cifrado, iv, auth_tag, activo)
     VALUES ($1, $2, $3, $4, $5, $6, false) RETURNING id`, [nombre, direccion, projectId, c.cifrado, c.iv, c.auth_tag]);
  ids.buzones.push(b.id);
  return b.id;
}

const avisosDe = (buzonId) => q(
  `SELECT id, title, message, link_path, target_user_ids, read_by_user_ids, metadata, created_at
     FROM admin_notifications WHERE type = $1 AND metadata->>'buzon_id' = $2 ORDER BY id`, [TIPO, String(buzonId)]);
const abiertos = async (buzonId) => (await avisosDe(buzonId)).filter((a) => !a.metadata?.resuelta_at);
const estadoDe = (buzonId) => one(
  `SELECT ultimo_resultado, ultimo_error, ultima_lectura_ok_at, falla_desde, fallos_seguidos,
          tipo_fallo, proximo_intento_at FROM correo_buzones WHERE id = $1`, [buzonId]);

/**
 * Una lectura de ese buzón a esa hora, como la de «Traer del buzón».
 *
 * Los buzones de aquí se guardan INACTIVOS y se leen uno a uno con `leerUnBuzon`: las pruebas
 * corren en paralelo contra la misma base, y buzonesCorreo701 lee TODOS los activos con su propio
 * IMAP de mentira; si los de aquí estuvieran activos, se los leería y contaría fallos (y al revés,
 * un buzón activo de aquí le cambiaría lo que espera encontrar).
 */
async function leer(buzonId, ahora) {
  const f = await one(
    `SELECT id, nombre, direccion, project_id, cifrado, iv, auth_tag, proximo_intento_at
       FROM correo_buzones WHERE id = $1`, [buzonId]);
  return leerUnBuzon({ ...f, ...descifrarConexion(f) }, { ahora });
}

beforeAll(async () => {
  const proy = async (c) => {
    const p = await one(
      'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
      [`${MARCA} ${c}`, `${MARCA.toLowerCase()}-${c}`, `${MARCA}-key-${c}`]);
    ids.projects.push(p.id);
    return p.id;
  };
  MIO = await proy('mio');
  AJENO = await proy('ajeno');
  SUPER = await persona('Super', 'superadmin');
  ADMIN = await persona('Admin', 'admin', [MIO]);
  ADMIN_AJENO = await persona('AdminAjeno', 'admin', [AJENO]);
  GESTORA = await persona('Gestora', 'gestor', [MIO]);
  B_CLAVE = await buzon('Facturación', 'facturacion', MIO);
  B_CAIDO = await buzon('Soporte', 'soporte', MIO);
  B_TODOS = await buzon('General', 'general', null);
}, 60000);

beforeEach(() => { servidor.conexiones = 0; });

afterAll(async () => {
  const intenta = (sql, p) => q(sql, p).catch(() => {});
  await intenta(`DELETE FROM admin_notifications WHERE type = $1 AND (metadata->>'buzon_id')::int = ANY($2::int[])`, [TIPO, ids.buzones]);
  await intenta('DELETE FROM correo_buzones WHERE id = ANY($1::int[])', [ids.buzones]);
  await intenta('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await intenta('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await intenta('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await pool.end();
}, 60000);

describe('CRM-ISEIE#879 · la cuenta de la espera', () => {
  it('sin espera con un fallo; 1 h con dos, y se dobla hasta 4 h', () => {
    expect([0, 1].map(esperaTrasFallos)).toEqual([0, 0]);
    expect([2, 3, 4, 5, 50].map(esperaTrasFallos)).toEqual([60, 120, 240, 240, 240]);
  });
});

describe('CRM-ISEIE#879 · contraseña cambiada', () => {
  it('un fallo se apunta, pero NO avisa', async () => {
    servidor.estado = 'clave';
    const r = await leer(B_CLAVE, min(0));
    expect(r.motivo).toBe('ERROR');
    const e = await estadoDe(B_CLAVE);
    expect(e.fallos_seguidos).toBe(1);
    expect(e.tipo_fallo).toBe('clave');
    expect(e.ultimo_error).toBe('El usuario o la contraseña no son correctos.');
    expect(new Date(e.falla_desde).getTime()).toBe(min(0).getTime());
    expect(e.proximo_intento_at).toBeNull();
    expect(await avisosDe(B_CLAVE)).toHaveLength(0);
  });

  it('dos fallos en el mismo minuto cuentan como uno', async () => {
    await leer(B_CLAVE, new Date(min(0).getTime() + 20000));
    expect((await estadoDe(B_CLAVE)).fallos_seguidos).toBe(1);
    expect(await avisosDe(B_CLAVE)).toHaveLength(0);
  });

  it('al segundo fallo seguido avisa, UNA vez, a quien gestiona los buzones de ese campus', async () => {
    await leer(B_CLAVE, min(30));
    const avisos = await avisosDe(B_CLAVE);
    expect(avisos).toHaveLength(1);
    const [a] = avisos;
    // Super admin y el admin del campus; ni la gestora (sin `correos.buzones`) ni el admin de otro campus.
    expect(a.target_user_ids).toEqual(expect.arrayContaining([SUPER.id, ADMIN.id]));
    expect(a.target_user_ids).not.toContain(ADMIN_AJENO.id);
    expect(a.target_user_ids).not.toContain(GESTORA.id);
    // El buzón, el motivo y qué hacer; el enlace abre Correos › Buzones con ese buzón.
    expect(a.title).toBe('El buzón «Facturación» no se puede leer: la contraseña ya no vale');
    expect(a.message).toContain(`facturacion@${dom}`);
    expect(a.message).toContain('Sistema › Correos › Buzones');
    expect(a.message).toContain('contraseña nueva');
    expect(a.message).toContain('Probar conexión');
    expect(a.link_path).toBe(enlaceDelBuzon(B_CLAVE));
    expect(a.link_path).toBe(`/correos?buzones=${B_CLAVE}`);
    expect(a.metadata).toMatchObject({ buzon_id: B_CLAVE, campus_id: MIO, tipo_fallo: 'clave' });
    // La contraseña no sale.
    expect(JSON.stringify(a)).not.toContain(CLAVE);
  });

  it('lo ve en la campana quien debe, y no quien no', async () => {
    const delAdmin = await list({ userId: ADMIN.id, role: 'admin', limit: 200 });
    expect(delAdmin.some((n) => n.type === TIPO && n.metadata?.buzon_id === B_CLAVE)).toBe(true);
    const delAjeno = await list({ userId: ADMIN_AJENO.id, role: 'admin', limit: 200 });
    expect(delAjeno.some((n) => n.type === TIPO && n.metadata?.buzon_id === B_CLAVE)).toBe(false);
  });

  it('no se repite mientras siga fallando', async () => {
    await leer(B_CLAVE, min(60));
    await leer(B_CLAVE, min(120));
    expect(await avisosDe(B_CLAVE)).toHaveLength(1);
    expect((await estadoDe(B_CLAVE)).fallos_seguidos).toBe(4);
  });

  it('la espera de la lectura programada crece con los fallos (y a mano no se espera)', async () => {
    // Con 4 fallos, 4 h desde el último (min 120). Que la programada se lo salte se
    // prueba en buzonesCorreo701, donde los buzones están activos.
    const e = await estadoDe(B_CLAVE);
    expect(new Date(e.proximo_intento_at).getTime()).toBe(min(120 + 240).getTime());
    expect(enEspera(e, min(150))).toBe(true);
    expect(enEspera(e, min(361))).toBe(false);

    // A mano («Traer del buzón») sí se intenta.
    servidor.conexiones = 0;
    await leer(B_CLAVE, min(151));
    expect(servidor.conexiones).toBe(1);
    expect((await estadoDe(B_CLAVE)).fallos_seguidos).toBe(5);
  });

  it('al volver a leerse, el aviso se retira solo y el estado se limpia', async () => {
    servidor.estado = 'ok';
    const r = await leer(B_CLAVE, min(400));
    expect(r.motivo).toBeUndefined();
    const [a] = await avisosDe(B_CLAVE);
    expect(a.metadata.resuelta).toBe('lee_bien');
    expect(a.read_by_user_ids).toEqual(expect.arrayContaining(a.target_user_ids));
    const e = await estadoDe(B_CLAVE);
    expect(e).toMatchObject({ ultimo_resultado: 'ok', ultimo_error: null, fallos_seguidos: 0, tipo_fallo: null, falla_desde: null, proximo_intento_at: null });
    expect(new Date(e.ultima_lectura_ok_at).getTime()).toBe(min(400).getTime());
    const delAdmin = await list({ userId: ADMIN.id, role: 'admin', limit: 200 });
    expect(delAdmin.some((n) => n.type === TIPO && n.metadata?.buzon_id === B_CLAVE)).toBe(false);
  });

  it('si vuelve a fallar enseguida, no sale otro aviso en 24 h; pasadas, sí', async () => {
    servidor.estado = 'clave';
    await leer(B_CLAVE, min(430));
    await leer(B_CLAVE, min(460));
    expect(await avisosDe(B_CLAVE)).toHaveLength(1);

    // Pasan 25 h desde el aviso: el siguiente fallo vuelve a avisar.
    await q(`UPDATE admin_notifications SET created_at = created_at - interval '25 hours'
              WHERE type = $1 AND metadata->>'buzon_id' = $2`, [TIPO, String(B_CLAVE)]);
    await leer(B_CLAVE, min(490));
    expect(await avisosDe(B_CLAVE)).toHaveLength(2);
    expect(await abiertos(B_CLAVE)).toHaveLength(1);
    servidor.estado = 'ok';
    await leer(B_CLAVE, min(520));
    expect(await abiertos(B_CLAVE)).toHaveLength(0);
  });
});

describe('CRM-ISEIE#879 · servidor caído', () => {
  it('con su propio texto: no contesta, «Probar» y Hostinger', async () => {
    servidor.estado = 'caido';
    await leer(B_CAIDO, min(0));
    expect(await avisosDe(B_CAIDO)).toHaveLength(0);
    await leer(B_CAIDO, min(30));
    const [a] = await avisosDe(B_CAIDO);
    expect(a.title).toBe('El buzón «Soporte» no se puede leer: su servidor no contesta');
    expect(a.message).toContain('el servidor no contesta');
    expect(a.message).toContain('«Probar»');
    expect(a.message).toContain('Hostinger');
    expect(a.message).not.toContain('contraseña nueva');
    expect(a.metadata.tipo_fallo).toBe('conexion');
    expect((await estadoDe(B_CAIDO)).ultimo_error).toBe('El servidor no contesta.');
    servidor.estado = 'ok';
    await leer(B_CAIDO, min(60));
    expect(await abiertos(B_CAIDO)).toHaveLength(0);
  });

  it('un buzón de todos los campus avisa solo a quien ve el CRM entero', async () => {
    servidor.estado = 'caido';
    await leer(B_TODOS, min(0));
    await leer(B_TODOS, min(30));
    const [a] = await avisosDe(B_TODOS);
    expect(a.target_user_ids).toContain(SUPER.id);
    expect(a.target_user_ids).not.toContain(ADMIN.id);
    expect(a.metadata.campus_id).toBeNull();
  });
});

describe('CRM-ISEIE#879 · los textos', () => {
  it('cada motivo dice qué hacer, con la fecha de desde cuándo', () => {
    const desde = new Date('2026-12-03T09:30:00Z');
    const c = explicar({ nombre: 'F', direccion: 'f@x.com', tipo: 'clave', motivo: 'x', desde });
    // Solo el día: la hora, en la de quien mira, la da la pantalla.
    expect(c.message).toMatch(/^Desde el 3 de diciembre, el servidor/);
    const s = explicar({ nombre: 'S', direccion: 's@x.com', tipo: 'conexion', motivo: 'No se encuentra ese servidor.', desde });
    expect(s.message).toContain('(no se encuentra ese servidor)');
  });
});
