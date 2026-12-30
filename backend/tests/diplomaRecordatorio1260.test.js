import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

/**
 * CRM-ISEIE#878 (gemela de CRM#1260) · Recordatorios al alumno que no contesta la
 * confirmación de datos del diploma.
 *
 *   día 3 sin respuesta → un recordatorio, con el mismo enlace, y uno solo
 *   aunque la vuelta pase dos veces (o dos a la vez); el día antes de caducar →
 *   otro; si contestó, venció o se apagó el interruptor → nada; el correo
 *   apagado → simulado pero anotado; «Reenviar» → los recordatorios vuelven a
 *   empezar; queda anotado y se ve en Pendientes y en la ficha; al vencer, la
 *   campana dice cuántos recordatorios salieron.
 *
 * Con base real (la de db-preparar). Lo de fuera, simulado: Certifex, Brevo y
 * las notificaciones.
 */

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const estado = { candidatos: [] };
vi.mock('../src/modules/certifex/certifex.cliente.js', () => ({
  certifex: vi.fn(async (metodo, ruta) => {
    if (ruta === '/yo') return { centros: estado.candidatos.map((c) => c.centro) };
    return {};
  }),
  recorrer: vi.fn(async (ruta, params, { filtro }) => ({ filas: estado.candidatos.filter(filtro), truncado: false })),
  TAM_CERTIFEX: 200,
}));

const correos = [];
vi.mock('../src/shared/services/brevo.service.js', () => ({
  sendEmail: vi.fn(async (c) => { correos.push(c); return { sent: true }; }),
}));
const avisos = [];
vi.mock('../src/modules/notifications/notifications.service.js', () => ({
  notifyUsers: vi.fn(async (n) => { avisos.push(n); }),
  notifyAdmins: vi.fn(async () => {}),
}));

const { default: pool } = await import('../src/shared/config/db.js');
const svc = await import('../src/modules/diploma-confirmacion/diploma-confirmacion.service.js');
const { urlDeLaPagina } = await import('../src/modules/diploma-confirmacion/diploma-confirmacion.emails.js');
const { conConfirmacion } = await import('../src/modules/diploma-confirmacion/diploma-confirmacion.puerta.js');
const { deLaFicha } = await import('../src/modules/diploma-confirmacion/diploma-confirmacion.model.js');

const MARCA = `R1${Date.now().toString(36).slice(-6).toUpperCase()}`;
const BASE = 12_600_000_000 + (Date.now() % 1_000_000) * 100;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const SUPER = { userId: 1, email: 'admin.prueba@crm.test', role: 'superadmin', roles_extra: [] };
let proyecto;
let n = 0;

function alumno() {
  n += 1;
  const c = {
    matriculaId: BASE + n, centro: MARCA,
    titular: { nombre: 'Ana Pérez López', email: `alumno.${BASE + n}@example.com`, dni: '12345678Z' },
    solicitud: { nombre: 'Ana Pérez López', en: new Date().toISOString() },
    curso: { ref: 1, nombre: 'Curso de prueba 1260' }, nexpediente: null,
  };
  estado.candidatos.push(c);
  return c;
}

const tokenDe = (enlace) => /confirmar-diploma\/([A-Za-z0-9_.-]+)/.exec(enlace)?.[1];
const filaDe = (id) => q('SELECT * FROM diploma_confirmaciones WHERE matricula_id = $1 AND estado <> \'anulado\'', [id]).then((r) => r[0]);
const correosA = (c) => correos.filter((m) => m.to?.[0]?.email === c.titular.email);

/** Pedida (con el correo simulado, para tener el enlace) y devuelve el token. */
async function pedida(c) {
  const [r] = await svc.pedir(SUPER, [c.matriculaId]);
  expect(r.ok, r.error).toBe(true);
  return tokenDe(r.enlace);
}

/** Mueve el reloj de la confirmación: «pedida hace `dias` días» (plazo de 7). */
const aDia = (c, dias) => q(
  `UPDATE diploma_confirmaciones
      SET caduca_at = NOW() + make_interval(days => 7) - make_interval(days => $2) - INTERVAL '1 minute',
          created_at = NOW() - make_interval(days => $2)
    WHERE matricula_id = $1`, [c.matriculaId, dias]);

// Quien recibe la campana de administración del campus: uno propio, para no depender
// de que la base traiga un superadmin (la de ISEIE no lo trae; como en la prueba de #768).
let adminDelCampus;

beforeAll(async () => {
  [proyecto] = await q(
    'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id, nombre',
    [MARCA, MARCA.toLowerCase(), MARCA]);
  [adminDelCampus] = await q(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id`,
    [`${MARCA} admin`, `admin.${MARCA.toLowerCase()}@test.local`]);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [adminDelCampus.id, proyecto.id]);
});

beforeEach(() => {
  correos.length = 0;
  avisos.length = 0;
  process.env.DIPLOMA_CONFIRMACION_ACTIVA = '1';
  process.env.DIPLOMA_CONFIRMACION_CENTROS = MARCA;
  delete process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO;
  delete process.env.DIPLOMA_CONFIRMACION_DIAS;
});

afterAll(async () => {
  delete process.env.DIPLOMA_CONFIRMACION_ACTIVA;
  delete process.env.DIPLOMA_CONFIRMACION_CENTROS;
  delete process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO;
  await q('DELETE FROM diploma_confirmaciones WHERE centro = $1 OR matricula_id >= $2', [MARCA, BASE]);
  if (adminDelCampus) {
    await q('DELETE FROM user_projects WHERE user_id = $1', [adminDelCampus.id]);
    await q('DELETE FROM users WHERE id = $1', [adminDelCampus.id]);
  }
  if (proyecto) await q('DELETE FROM projects WHERE id = $1', [proyecto.id]);
  await pool.end();
});

describe('#878 · el recordatorio de los 3 días', () => {
  it('recién pedida, nada; a los 3 días, uno con el mismo enlace, y uno solo aunque la vuelta pase dos veces', async () => {
    const c = alumno();
    const token = await pedida(c);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';

    await svc.recordar();
    expect(correosA(c)).toHaveLength(0);

    await aDia(c, 3);
    await svc.recordar();
    await svc.recordar();
    const mios = correosA(c);
    expect(mios).toHaveLength(1);
    // El mismo enlace del primer correo, con la marca de su campus y por su cuenta de Brevo.
    expect(mios[0].htmlContent).toContain(urlDeLaPagina(token));
    expect(mios[0].projectId).toBe(proyecto.id);
    expect(mios[0].subject).toMatch(/recordatorio/i);
    expect(mios[0].htmlContent).toContain(proyecto.nombre);

    const f = await filaDe(c.matriculaId);
    expect(f.recordatorio_1_at).not.toBeNull();
    expect(f.recordatorio_2_at).toBeNull();
    expect(f.recordatorio_error).toBeNull();
    // El enlace sigue valiendo: el recordatorio no lo cambia.
    await expect(svc.verFormulario(token)).resolves.toMatchObject({ curso: 'Curso de prueba 1260' });
  });

  it('dos vueltas A LA VEZ: sale uno solo', async () => {
    const c = alumno();
    await pedida(c);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 3);
    await Promise.all([svc.recordar(), svc.recordar(), svc.recordar()]);
    expect(correosA(c)).toHaveLength(1);
  });

  it('la vuelta del vigilante (la del cron) también los manda', async () => {
    const c = alumno();
    await pedida(c);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 3);
    const r = await svc.vuelta();
    expect(r.recordatorios).toBeGreaterThanOrEqual(1);
    expect(correosA(c)).toHaveLength(1);
  });
});

describe('#878 · el del día antes de caducar', () => {
  it('a los 6 días sale el segundo, y uno solo', async () => {
    const c = alumno();
    const token = await pedida(c);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 3);
    await svc.recordar();
    await aDia(c, 6);
    await svc.recordar();
    await svc.recordar();
    const mios = correosA(c);
    expect(mios).toHaveLength(2);
    expect(mios[1].htmlContent).toContain(urlDeLaPagina(token));
    expect(mios[1].subject).toMatch(/último día|vence/i);
    const f = await filaDe(c.matriculaId);
    expect(f.recordatorio_1_at).not.toBeNull();
    expect(f.recordatorio_2_at).not.toBeNull();
  });

  it('si la vuelta no pasó a los 3 días y ya es el día antes, sale solo el segundo (no dos seguidos)', async () => {
    const c = alumno();
    await pedida(c);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 6);
    await svc.recordar();
    await svc.recordar();
    const mios = correosA(c);
    expect(mios).toHaveLength(1);
    expect(mios[0].subject).toMatch(/último día|vence/i);
    expect((await filaDe(c.matriculaId)).recordatorio_1_at).toBeNull();
  });
});

describe('#878 · cuándo NO sale', () => {
  it('si ya contestó, ninguno', async () => {
    const c = alumno();
    const token = await pedida(c);
    await svc.responder(token, { accion: 'confirmar' });
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 3);
    await svc.recordar();
    await aDia(c, 6);
    await svc.recordar();
    expect(correosA(c)).toHaveLength(0);
    // Al contestar, la semilla del enlace se borra con él.
    expect((await filaDe(c.matriculaId)).token_semilla).toBeNull();
  });

  it('si ya caducó, ninguno', async () => {
    const c = alumno();
    await pedida(c);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 8);
    await svc.recordar();
    expect(correosA(c)).toHaveLength(0);
  });

  it('con el interruptor apagado (en todo o en su campus), ninguno', async () => {
    const c = alumno();
    await pedida(c);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 3);
    process.env.DIPLOMA_CONFIRMACION_CENTROS = 'OTROCAMPUS';
    await svc.recordar();
    process.env.DIPLOMA_CONFIRMACION_ACTIVA = '0';
    await svc.recordar();
    expect(correosA(c)).toHaveLength(0);
    expect((await filaDe(c.matriculaId)).recordatorio_1_at).toBeNull();
  });

  it('una confirmación de antes de esto (sin semilla del enlace) no recibe recordatorio', async () => {
    const c = alumno();
    await pedida(c);
    await q('UPDATE diploma_confirmaciones SET token_semilla = NULL WHERE matricula_id = $1', [c.matriculaId]);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 3);
    await svc.recordar();
    expect(correosA(c)).toHaveLength(0);
  });
});

describe('#878 · el correo apagado y el reenvío', () => {
  it('con el correo apagado (pruebas) no sale nada, pero queda anotado y no se repite', async () => {
    const c = alumno();
    await pedida(c);
    await aDia(c, 3);
    await svc.recordar();
    await svc.recordar();
    expect(correos).toHaveLength(0);
    const f = await filaDe(c.matriculaId);
    expect(f.recordatorio_1_at).not.toBeNull();
  });

  it('«Reenviar» da enlace nuevo y los recordatorios vuelven a empezar, con el enlace nuevo', async () => {
    const c = alumno();
    await pedida(c);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 3);
    await svc.recordar();
    expect(correosA(c)).toHaveLength(1);
    delete process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO;
    const r = await svc.reenviar(SUPER, c.matriculaId);
    const nuevo = tokenDe(r.enlace);
    expect((await filaDe(c.matriculaId)).recordatorio_1_at).toBeNull();
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 3);
    await svc.recordar();
    const mios = correosA(c);
    expect(mios).toHaveLength(2);
    expect(mios[1].htmlContent).toContain(urlDeLaPagina(nuevo));
  });

  it('si Brevo no lo manda, queda el motivo y no se reintenta cada media hora', async () => {
    const { sendEmail } = await import('../src/shared/services/brevo.service.js');
    sendEmail.mockImplementationOnce(async () => ({ sent: false, reason: 'BLOQUEADO_POR_FRENO' }));
    const c = alumno();
    await pedida(c);
    process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO = '1';
    await aDia(c, 3);
    await svc.recordar();
    await svc.recordar();
    const f = await filaDe(c.matriculaId);
    expect(f.recordatorio_1_at).not.toBeNull();
    expect(f.recordatorio_error).toBe('BLOQUEADO_POR_FRENO');
    expect(sendEmail.mock.calls.filter(([m]) => m.to?.[0]?.email === c.titular.email)).toHaveLength(1);
  });
});

describe('#878 · se ve en Pendientes y en la ficha, y no se filtra la semilla', () => {
  it('Pendientes trae cuándo salió cada recordatorio', async () => {
    const c = alumno();
    await pedida(c);
    await aDia(c, 3);
    await svc.recordar();
    const filas = [{ matriculaId: c.matriculaId }];
    await conConfirmacion(filas);
    expect(filas[0].confirmacion.recordatorioEn).not.toBeNull();
    expect(filas[0].confirmacion.ultimoRecordatorioEn).toBeNull();
    expect(filas[0].confirmacion).not.toHaveProperty('token_semilla');
  });

  it('la ficha trae los dos recordatorios', async () => {
    const c = alumno();
    const [{ id: leadId }] = await q('INSERT INTO leads (project_id, nombre, email) VALUES ($1, $2, $3) RETURNING id',
      [proyecto.id, 'Alumno 878', c.titular.email]);
    await pedida(c);
    await aDia(c, 3);
    await svc.recordar();
    const [f] = await deLaFicha(leadId);
    expect(f.recordatorio_1_at).not.toBeNull();
    expect(f).toHaveProperty('recordatorio_2_at', null);
    expect(f).not.toHaveProperty('token_semilla');
    await q('DELETE FROM diploma_confirmaciones WHERE lead_id = $1', [leadId]);
    await q('DELETE FROM leads WHERE id = $1', [leadId]);
  });

  it('«estados» (el panel) no devuelve la semilla del enlace', async () => {
    const c = alumno();
    await pedida(c);
    const [e] = await svc.estados(SUPER, [c.matriculaId]);
    expect(e).toBeTruthy();
    expect(e).not.toHaveProperty('token_semilla');
    expect(e).not.toHaveProperty('token_hash');
  });
});

describe('#878 · al caducar sin respuesta', () => {
  it('la campana a administración dice cuántos recordatorios se le mandaron', async () => {
    const c = alumno();
    await pedida(c);
    await aDia(c, 3);
    await svc.recordar();
    await aDia(c, 6);
    await svc.recordar();
    await q('UPDATE diploma_confirmaciones SET caduca_at = NOW() - INTERVAL \'1 minute\' WHERE matricula_id = $1', [c.matriculaId]);
    await svc.vuelta();
    const aviso = avisos.find((a) => a.metadata?.matriculaId === c.matriculaId);
    expect(aviso?.targetUserIds).toContain(adminDelCampus.id);
    expect(aviso?.title).toMatch(/7 días/);
    expect(aviso?.message).toMatch(/2 recordatorios/);
  });
});
