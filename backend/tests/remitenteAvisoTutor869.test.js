import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * #869 · «Avisar al tutor»: el buzón y el nombre del remitente, desde la pantalla.
 *
 * Hasta hoy salían de AVISO_TUTOR_FROM / AVISO_TUTOR_FROM_NAME del `.env` o, si
 * no, del correo de la empresa. Ahora cada empresa los pone en Comisiones de
 * tutores › «Remitente del aviso»:
 *   · verlo, con `tutores.gestionar`; cambiarlo y «Probar», con `tutores.ajustes`;
 *   · solo las empresas de sus campus (super admin, todas); la ajena, 404;
 *   · el correo, validado; los dos vacíos lo devuelven a lo de antes;
 *   · cada cambio, en el Registro;
 *   · «Probar» manda una prueba a quien pulsa y dice en castellano si Brevo no
 *     tiene verificado el remitente.
 *
 * Contra la base LOCAL (tests/setup.js), con la migración 402. `sendEmail`,
 * doblado: no sale nada.
 *
 *   npx vitest run tests/remitenteAvisoTutor869.test.js
 */

const h = vi.hoisted(() => ({ enviado: { sent: true, messageId: '<p@brevo>', via: 'brevo' } }));
const sendEmail = vi.fn(async () => h.enviado);
vi.mock('../src/shared/services/brevo.service.js', async () => {
  const real = await vi.importActual('../src/shared/services/brevo.service.js');
  return { ...real, sendEmail: (...a) => sendEmail(...a) };
});

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: modulo } = await import('../src/modules/tutores/index.js');
const { POR_CLAVE } = await import('../src/modules/permissions/catalogo.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `RA${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [], issuers: [] };
let EMPRESA_A; let EMPRESA_B; let CAMPUS_A;
let SUPER; let ADMIN_A; let ADMIN_SIN_AJUSTES; let GESTORA;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const listar = (u) => request.get('/api/tutores/ajustes/remitentes').set(como(u));
const poner = (issuer, body, u) => request.put(`/api/tutores/ajustes/remitentes/${issuer}`).set(como(u)).send(body);
const probar = (issuer, body, u) => request.post(`/api/tutores/ajustes/remitentes/${issuer}/probar`).set(como(u)).send(body);
const deLaEmpresa = (body, id) => body.data.find((e) => e.id === id);

beforeAll(async () => {
  const empresa = async (n, email) => {
    const e = await one('INSERT INTO invoice_issuers (razon_social, nif, email) VALUES ($1, $2, $3) RETURNING id',
      [`${MARCA} ${n} SL`, `B${n}${Date.now().toString().slice(-7)}`, email]);
    ids.issuers.push(e.id);
    return e.id;
  };
  const campus = async (n, issuer) => {
    const p = await one('INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [`${MARCA} ${n}`, `${MARCA.toLowerCase()}-${n}`, `${MARCA}-k-${n}`, issuer]);
    ids.projects.push(p.id);
    return p.id;
  };
  const persona = async (n, role, campusDe = []) => {
    const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role, email`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role]);
    ids.users.push(u.id);
    for (const c of campusDe) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, c]);
    return u;
  };
  EMPRESA_A = await empresa('a', 'admin@empresa-a.test');
  EMPRESA_B = await empresa('b', null);
  CAMPUS_A = await campus('a', EMPRESA_A);
  await campus('b', EMPRESA_B);
  SUPER = await persona('super', 'superadmin');
  ADMIN_A = await persona('admina', 'admin', [CAMPUS_A]);
  // Admin de la misma empresa, pero sin «Ajustes de comisiones»: lo ve y no lo toca.
  ADMIN_SIN_AJUSTES = await persona('sinajustes', 'admin', [CAMPUS_A]);
  await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, 'tutores', 'ajustes', false)`,
    [ADMIN_SIN_AJUSTES.id]);
  GESTORA = await persona('gestora', 'gestor', [CAMPUS_A]);
}, 60000);

beforeEach(async () => {
  vi.unstubAllEnvs();
  sendEmail.mockClear();
  h.enviado = { sent: true, messageId: '<p@brevo>', via: 'brevo' };
  await q('DELETE FROM aviso_tutor_remitentes WHERE issuer_id = ANY($1::int[])', [ids.issuers]);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await q('DELETE FROM aviso_tutor_remitentes WHERE issuer_id = ANY($1::int[])', [ids.issuers]);
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM user_permission_overrides WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [ids.issuers]);
});

describe('#869 · el permiso, del catálogo', () => {
  it('«Ajustes de comisiones» dice que también es el remitente del aviso', () => {
    expect(POR_CLAVE['tutores.ajustes'].descripcion)
      .toMatch(/Avisar al tutor/);
  });

  it('una gestora sin «Gestionar colaboraciones» no lo ve: 403', async () => {
    expect((await listar(GESTORA)).status).toBe(403);
  });

  it('un admin sin `tutores.ajustes` lo ve pero no lo cambia ni lo prueba: 403', async () => {
    expect((await listar(ADMIN_SIN_AJUSTES)).status).toBe(200);
    expect((await poner(EMPRESA_A, { email: 'facturas@empresa-a.test' }, ADMIN_SIN_AJUSTES)).status).toBe(403);
    expect((await probar(EMPRESA_A, {}, ADMIN_SIN_AJUSTES)).status).toBe(403);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('#869 · solo las empresas de sus campus', () => {
  it('el admin de A ve A y no B; el super admin, las dos', async () => {
    const suyo = await listar(ADMIN_A);
    expect(suyo.status).toBe(200);
    expect(deLaEmpresa(suyo.body, EMPRESA_A)).toBeTruthy();
    expect(deLaEmpresa(suyo.body, EMPRESA_B)).toBeUndefined();
    const todo = await listar(SUPER);
    expect(deLaEmpresa(todo.body, EMPRESA_A)).toBeTruthy();
    expect(deLaEmpresa(todo.body, EMPRESA_B)).toBeTruthy();
  });

  it('la de otra empresa, 404 al cambiarla o probarla (como si no existiera)', async () => {
    expect((await poner(EMPRESA_B, { email: 'x@empresa-b.test' }, ADMIN_A)).status).toBe(404);
    expect((await probar(EMPRESA_B, {}, ADMIN_A)).status).toBe(404);
    expect(await q('SELECT 1 FROM aviso_tutor_remitentes WHERE issuer_id = $1', [EMPRESA_B])).toHaveLength(0);
  });
});

describe('#869 · de dónde sale: pantalla, .env o la empresa', () => {
  it('sin nada en la pantalla ni en el .env: el correo de la empresa y «<marca> · Facturación»', async () => {
    vi.stubEnv('AVISO_TUTOR_FROM', '');
    vi.stubEnv('AVISO_TUTOR_FROM_NAME', '');
    const e = deLaEmpresa((await listar(ADMIN_A)).body, EMPRESA_A);
    expect(e.en_pantalla).toBeNull();
    expect(e.sale_de).toMatchObject({ email: 'admin@empresa-a.test', origen_email: 'empresa', origen_nombre: 'marca' });
    expect(e.sale_de.nombre).toMatch(/· Facturación$/);
  });

  it('con el .env y nada en la pantalla: el del servidor (respaldo)', async () => {
    vi.stubEnv('AVISO_TUTOR_FROM', 'facturas@servidor.test');
    vi.stubEnv('AVISO_TUTOR_FROM_NAME', 'Facturación del servidor');
    const e = deLaEmpresa((await listar(ADMIN_A)).body, EMPRESA_A);
    expect(e.sale_de).toMatchObject({
      email: 'facturas@servidor.test', origen_email: 'servidor',
      nombre: 'Facturación del servidor', origen_nombre: 'servidor',
    });
  });

  it('lo de la pantalla manda sobre el .env, sin reiniciar', async () => {
    vi.stubEnv('AVISO_TUTOR_FROM', 'facturas@servidor.test');
    vi.stubEnv('AVISO_TUTOR_FROM_NAME', 'Facturación del servidor');
    const r = await poner(EMPRESA_A, { email: '  Facturas@Empresa-A.test ', nombre: 'Empresa A · Facturas' }, ADMIN_A);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({
      id: EMPRESA_A,
      en_pantalla: { email: 'facturas@empresa-a.test', nombre: 'Empresa A · Facturas' },
      sale_de: { email: 'facturas@empresa-a.test', origen_email: 'pantalla', nombre: 'Empresa A · Facturas', origen_nombre: 'pantalla' },
    });
    expect(r.body.data.cambiado_por).toBe(`${MARCA} admina`);
    expect(r.body.data.cambiado_at).toBeTruthy();
  });

  it('solo el nombre en la pantalla: el buzón sigue saliendo de lo de antes', async () => {
    vi.stubEnv('AVISO_TUTOR_FROM', '');
    const r = await poner(EMPRESA_A, { email: '', nombre: 'Solo el nombre' }, ADMIN_A);
    expect(r.status).toBe(200);
    expect(r.body.data.sale_de).toMatchObject({ email: 'admin@empresa-a.test', origen_email: 'empresa', nombre: 'Solo el nombre', origen_nombre: 'pantalla' });
  });

  it('los dos vacíos lo quitan de la pantalla: vuelve a lo de antes', async () => {
    vi.stubEnv('AVISO_TUTOR_FROM', '');
    await poner(EMPRESA_A, { email: 'facturas@empresa-a.test' }, ADMIN_A);
    const r = await poner(EMPRESA_A, { email: '', nombre: '  ' }, ADMIN_A);
    expect(r.status).toBe(200);
    expect(r.body.data.en_pantalla).toBeNull();
    expect(r.body.data.sale_de.origen_email).toBe('empresa');
    expect(await q('SELECT 1 FROM aviso_tutor_remitentes WHERE issuer_id = $1', [EMPRESA_A])).toHaveLength(0);
  });
});

describe('#869 · validado', () => {
  it('un buzón que no es un correo: 400 en castellano y no se guarda', async () => {
    const r = await poner(EMPRESA_A, { email: 'facturas-empresa-a' }, ADMIN_A);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('Ese buzón no es un correo válido');
    expect(await q('SELECT 1 FROM aviso_tutor_remitentes WHERE issuer_id = $1', [EMPRESA_A])).toHaveLength(0);
  });

  it('un nombre con saltos de línea o < >: 400 (rompería la cabecera «De:»)', async () => {
    for (const nombre of ['Uno\nDos', 'Facturas <x@y.z>']) {
      const r = await poner(EMPRESA_A, { nombre }, ADMIN_A);
      expect(r.status, nombre).toBe(400);
    }
  });
});

describe('#869 · el Registro', () => {
  it('cada cambio queda con quién, antes y después; guardar lo mismo no anota nada', async () => {
    await q("DELETE FROM user_activity_log WHERE user_id = $1 AND action = 'tutores.remitente_aviso'", [ADMIN_A.id]);
    await poner(EMPRESA_A, { email: 'facturas@empresa-a.test', nombre: 'A' }, ADMIN_A);
    await poner(EMPRESA_A, { email: 'facturas@empresa-a.test', nombre: 'A' }, ADMIN_A);
    const filas = await q(
      "SELECT details FROM user_activity_log WHERE user_id = $1 AND action = 'tutores.remitente_aviso' ORDER BY id", [ADMIN_A.id]);
    expect(filas).toHaveLength(1);
    const d = typeof filas[0].details === 'string' ? JSON.parse(filas[0].details) : filas[0].details;
    expect(d).toEqual({
      empresa: EMPRESA_A,
      antes: { email: null, nombre: null },
      despues: { email: 'facturas@empresa-a.test', nombre: 'A' },
    });
  });
});

describe('#869 · «Probar»', () => {
  it('manda la prueba a quien pulsa, desde el buzón y con el nombre del formulario (sin guardarlos)', async () => {
    const r = await probar(EMPRESA_A, { email: 'nuevo@empresa-a.test', nombre: 'Probando' }, ADMIN_A);
    expect(r.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const enviado = sendEmail.mock.calls[0][0];
    expect(enviado.to.email).toBe(ADMIN_A.email);
    expect(enviado).toMatchObject({ fromEmail: 'nuevo@empresa-a.test', replyTo: 'nuevo@empresa-a.test', fromName: 'Probando' });
    expect(r.body.data).toMatchObject({ enviado: true, verificado: true, desde: 'nuevo@empresa-a.test' });
    expect(r.body.data.mensaje).toContain(ADMIN_A.email);
    // No se guarda nada por probar.
    expect(await q('SELECT 1 FROM aviso_tutor_remitentes WHERE issuer_id = $1', [EMPRESA_A])).toHaveLength(0);
  });

  it('sin nada en el formulario, prueba lo que saldría hoy', async () => {
    vi.stubEnv('AVISO_TUTOR_FROM', '');
    await poner(EMPRESA_A, { email: 'facturas@empresa-a.test', nombre: 'Guardado' }, ADMIN_A);
    await probar(EMPRESA_A, {}, ADMIN_A);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ fromEmail: 'facturas@empresa-a.test', fromName: 'Guardado' });
  });

  it('si Brevo no acepta el remitente (salió por la cuenta del CRM), lo dice en castellano', async () => {
    h.enviado = { sent: true, messageId: '<p@brevo>', via: 'brevo', primerFallo: 'HTTP_400' };
    const r = await probar(EMPRESA_A, { email: 'sinverificar@empresa-a.test' }, ADMIN_A);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ enviado: true, verificado: false });
    expect(r.body.data.mensaje).toMatch(/Brevo no ha aceptado sinverificar@empresa-a\.test como remitente/);
    expect(r.body.data.mensaje).toMatch(/no está verificado en Brevo/);
  });

  it('si no sale (freno de pruebas), dice por qué', async () => {
    h.enviado = { sent: false, reason: 'FRENO_DE_PRUEBAS' };
    const r = await probar(EMPRESA_A, {}, ADMIN_A);
    expect(r.body.data).toMatchObject({ enviado: false });
    expect(r.body.data.mensaje).toMatch(/lista blanca/);
  });

  it('un buzón no válido en el formulario: 400 y no se manda nada', async () => {
    const r = await probar(EMPRESA_A, { email: 'no-es-un-correo' }, ADMIN_A);
    expect(r.status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
