import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import { isIP } from 'node:net';

/**
 * Servidor de salida (SMTP) y copia en «Enviados», por buzón (CRM-ISEIE#1056,
 * gemela de CRM#1274).
 *
 * Antes solo había un buzón global de salida, leído del `.env`, y solo lo
 * usaba «avisar al tutor». Aquí cualquier buzón de los que ya conecta el
 * panel (CRM-ISEIE#701/CRM#1032) puede tener su propio servidor de salida,
 * configurado desde la pantalla, con el `.env` como respaldo si no lo tiene:
 *
 *   · la pantalla manda, el `.env` es el respaldo, y «Probar envío» dice por
 *     cuál de los dos salió («pantalla» / «servidor»);
 *   · sin ninguno de los dos, no se puede mandar por ese buzón: 400 SIN_SALIDA;
 *   · la contraseña de salida no está en claro en la base;
 *   · cambiar el servidor de salida sin escribir su contraseña: 400 (el mismo
 *     candado que ya tiene el de lectura, CRM#1058);
 *   · el servidor de salida pasa por el mismo filtro SSRF que el de lectura;
 *   · con «Guardar copia en Enviados» activado, la prueba también deja la
 *     copia por IMAP; desactivado, no toca el buzón para nada de eso.
 *
 * SMTP e IMAP son de mentira (no se manda ni se lee nada real).
 *
 *   npx vitest run tests/buzonesSalidaSmtp1056.test.js
 */

const MARCA = `SM${Date.now().toString(36)}`;
const dom = `${MARCA.toLowerCase()}.test`;
const CLAVE_BUENA = 'Clave-Lectura-1056';
const CLAVE_SMTP_BUENA = 'Clave-Salida-1056';
const CLAVE_ENV_BUENA = 'Clave-Env-1056';

// ── SMTP de mentira ──────────────────────────────────────────────────────
const SMTP_LLAMADAS = [];
vi.mock('nodemailer', () => ({
  default: {
    createTransport: (conexion) => ({
      sendMail: async (msg) => {
        SMTP_LLAMADAS.push({ conexion, msg });
        const claveBuena = [CLAVE_BUENA, CLAVE_SMTP_BUENA, CLAVE_ENV_BUENA].includes(conexion.auth.pass);
        if (!claveBuena) throw new Error('Invalid login: 535 Authentication failed');
        return { messageId: `<prueba-${SMTP_LLAMADAS.length}@${dom}>` };
      },
    }),
  },
}));

// ── IMAP de mentira (solo para «copia en Enviados»: list() + append()) ───
const IMAP_APPENDS = [];
const IMAP_OPCIONES = [];
class ImapFlowFalso {
  constructor(opciones) { this.op = opciones; IMAP_OPCIONES.push(opciones); }
  on() { return this; }
  async connect() {
    const { pass } = this.op.auth;
    if (pass !== CLAVE_BUENA) { const e = new Error('Command failed'); e.authenticationFailed = true; throw e; }
  }
  async list() { return [{ path: 'Sent', name: 'Sent', specialUse: '\\Sent' }]; }
  async append(path, mensaje, flags, fecha) {
    IMAP_APPENDS.push({ path, mensaje, flags, fecha, usuario: this.op.auth.user });
  }
  async logout() {}
}
vi.mock('imapflow', () => ({ ImapFlow: ImapFlowFalso }));

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: correos } = await import('../src/modules/correos/index.js');
const { resolutor } = await import('../src/shared/services/correo-destino.js');

// DNS de mentira: «interno.» resuelve a una IP privada, el resto a una pública.
const IP_PUBLICA = '203.0.113.56';
resolutor.lookup = async (host) => {
  if (isIP(host)) return [{ address: host, family: isIP(host) }];
  if (host.startsWith('interno.')) return [{ address: '10.0.0.9', family: 4 }];
  return [{ address: IP_PUBLICA, family: 4 }];
};

const app = express();
app.use(express.json());
app.use(correos.prefix, correos.router);
app.use(errorHandler);
const request = supertest(app);

const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = (sql, p) => q(sql, p).then((r) => r[0]);
const ids = { users: [], projects: [], buzones: [] };
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

let MIO; let SUPER; let GESTORA;

async function persona(n, role, campus = []) {
  const u = await one(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
    [`${MARCA} ${n}`, `${n.toLowerCase()}@${dom}`, role]);
  ids.users.push(u.id);
  for (const c of campus) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, c]);
  return u;
}

async function conectar(quien, cuerpo) {
  const r = await request.post('/api/correos/buzones').set(como(quien)).send(cuerpo);
  if (r.body?.data?.id) ids.buzones.push(r.body.data.id);
  return r;
}

const cambiar = (quien, id, cuerpo) => request.patch(`/api/correos/buzones/${id}`).set(como(quien)).send(cuerpo);
const probarEnvio = (quien, cuerpo, id) => request.post(id ? `/api/correos/buzones/${id}/probar-envio` : '/api/correos/buzones/probar-envio').set(como(quien)).send(cuerpo);

beforeAll(async () => {
  const p = await one(
    'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} mio`, `${MARCA.toLowerCase()}-mio`, `${MARCA}-key`]);
  ids.projects.push(p.id);
  MIO = p.id;
  SUPER = await persona('Super', 'superadmin');
  GESTORA = await persona('Gestora', 'gestor', [MIO]);
}, 60000);

afterEach(() => {
  vi.unstubAllEnvs();
  SMTP_LLAMADAS.length = 0;
  IMAP_APPENDS.length = 0;
  IMAP_OPCIONES.length = 0;
});

afterAll(async () => {
  const intenta = (sql, p) => q(sql, p).catch(() => {});
  await intenta('DELETE FROM correo_buzones WHERE id = ANY($1::int[]) OR direccion LIKE $2', [ids.buzones, `%@${dom}`]);
  await intenta('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await intenta('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await intenta('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await pool.end();
}, 60000);

describe('CRM-ISEIE#1056 · guardar el servidor de salida de un buzón', () => {
  it('se guarda cifrado, no en claro, y queda marcado para copia en Enviados', async () => {
    const r = await conectar(SUPER, {
      nombre: 'Facturación', direccion: `fact1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'smtp.hostinger.com', smtpPuerto: 465, smtpSeguridad: 'ssl',
      smtpClave: CLAVE_SMTP_BUENA, copiaEnEnviados: true,
    });
    expect(r.status).toBe(201);
    expect(r.body.data.copia_en_enviados).toBe(true);

    const fila = await one('SELECT * FROM correo_buzones WHERE id = $1', [r.body.data.id]);
    const texto = JSON.stringify(fila);
    expect(texto).not.toContain(CLAVE_SMTP_BUENA);
    expect(texto).not.toContain('hostinger');
    expect(fila.cifrado).toMatch(/^[0-9a-f]+$/);
  });

  it('cambiar el servidor de salida sin su contraseña nueva: 400 CLAVE_OBLIGATORIA', async () => {
    const creado = await conectar(SUPER, {
      nombre: 'x', direccion: `cambia1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'smtp.hostinger.com', smtpClave: CLAVE_SMTP_BUENA,
    });
    const r = await cambiar(SUPER, creado.body.data.id, { smtpHost: 'smtp.otroservidor.com' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('CLAVE_OBLIGATORIA');
  });

  it('un servidor de salida que resuelve a una IP interna no se guarda: 400 DESTINO_NO_PERMITIDO', async () => {
    const r = await conectar(SUPER, {
      nombre: 'x', direccion: `interno1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'interno.red-propia.test', smtpClave: CLAVE_SMTP_BUENA,
    });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('DESTINO_NO_PERMITIDO');
  });
});

describe('CRM-ISEIE#1056 · «Probar envío»', () => {
  // molinangel: «Probar envío» pasa por el mismo freno de pruebas que cualquier
  // otro correo (CRM#1274), así que hay que darle de alta el dominio de prueba.
  beforeEach(() => {
    vi.stubEnv('EMAIL_LISTA_BLANCA', `@${dom}`);
  });

  it('con servidor propio en la pantalla, manda por él (origen: pantalla)', async () => {
    const creado = await conectar(SUPER, {
      nombre: 'Propio', direccion: `propio1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'smtp.hostinger.com', smtpPuerto: 465, smtpClave: CLAVE_SMTP_BUENA,
    });
    const r = await probarEnvio(SUPER, {}, creado.body.data.id);
    expect(r.status).toBe(200);
    expect(r.body.data.ok).toBe(true);
    expect(r.body.data.origen).toBe('pantalla');
    expect(SMTP_LLAMADAS).toHaveLength(1);
    expect(SMTP_LLAMADAS[0].conexion.auth.pass).toBe(CLAVE_SMTP_BUENA);
  });

  it('el SMTP de salida lleva tiempos de espera fijos, para no colgarse con un servidor que no contesta (molinangel)', async () => {
    const creado = await conectar(SUPER, {
      nombre: 'Timeout SMTP', direccion: `tmout1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'smtp.hostinger.com', smtpClave: CLAVE_SMTP_BUENA,
    });
    const r = await probarEnvio(SUPER, {}, creado.body.data.id);
    expect(r.status).toBe(200);
    expect(SMTP_LLAMADAS[0].conexion.connectionTimeout).toBe(15000);
    expect(SMTP_LLAMADAS[0].conexion.greetingTimeout).toBe(10000);
    expect(SMTP_LLAMADAS[0].conexion.socketTimeout).toBe(20000);
  });

  it('sin servidor propio, con el del servidor (.env): manda por él (origen: servidor)', async () => {
    vi.stubEnv('SMTP_HOST', 'smtp.servidor.test');
    vi.stubEnv('SMTP_USER', `respaldo@${dom}`);
    vi.stubEnv('SMTP_PASSWORD', CLAVE_ENV_BUENA);
    const creado = await conectar(SUPER, { nombre: 'Sin propio', direccion: `sinpropio1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO });
    const r = await probarEnvio(SUPER, {}, creado.body.data.id);
    expect(r.status).toBe(200);
    expect(r.body.data.ok).toBe(true);
    expect(r.body.data.origen).toBe('servidor');
    expect(SMTP_LLAMADAS[0].conexion.auth.pass).toBe(CLAVE_ENV_BUENA);
  });

  it('sin servidor propio ni del servidor: 400 SIN_SALIDA, no manda nada', async () => {
    vi.stubEnv('SMTP_HOST', '');
    vi.stubEnv('SMTP_USER', '');
    vi.stubEnv('SMTP_PASSWORD', '');
    const creado = await conectar(SUPER, { nombre: 'Ninguno', direccion: `ninguno1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO });
    const r = await probarEnvio(SUPER, {}, creado.body.data.id);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('SIN_SALIDA');
    expect(SMTP_LLAMADAS).toHaveLength(0);
  });

  it('con «Guardar copia en Enviados» activado, la prueba también la deja por IMAP', async () => {
    const creado = await conectar(SUPER, {
      nombre: 'Con copia', direccion: `concopia1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'smtp.hostinger.com', smtpClave: CLAVE_SMTP_BUENA, copiaEnEnviados: true,
    });
    const r = await probarEnvio(SUPER, {}, creado.body.data.id);
    expect(r.status).toBe(200);
    expect(r.body.data.ok).toBe(true);
    expect(r.body.data.copiaEnEnviados).toBe(true);
    expect(IMAP_APPENDS).toHaveLength(1);
    expect(IMAP_APPENDS[0].path).toBe('Sent');
  });

  it('con la copia desactivada, no toca el buzón por IMAP para nada de esto', async () => {
    const creado = await conectar(SUPER, {
      nombre: 'Sin copia', direccion: `sincopia1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'smtp.hostinger.com', smtpClave: CLAVE_SMTP_BUENA,
    });
    const r = await probarEnvio(SUPER, {}, creado.body.data.id);
    expect(r.status).toBe(200);
    expect(r.body.data.copiaEnEnviados).toBe(null);
    expect(IMAP_APPENDS).toHaveLength(0);
  });

  it('un servidor de salida con la contraseña equivocada: ok:false, sin 500', async () => {
    const creado = await conectar(SUPER, {
      nombre: 'x', direccion: `malaclave1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'smtp.hostinger.com', smtpClave: 'una-clave-que-no-es',
    });
    const r = await probarEnvio(SUPER, {}, creado.body.data.id);
    expect(r.status).toBe(200);
    expect(r.body.data.ok).toBe(false);
  });
});

describe('CRM-ISEIE#1056 · quién puede', () => {
  it('sin el permiso correos.buzones no se puede probar el envío', async () => {
    const creado = await conectar(SUPER, {
      nombre: 'x', direccion: `permiso1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'smtp.hostinger.com', smtpClave: CLAVE_SMTP_BUENA,
    });
    const r = await probarEnvio(GESTORA, {}, creado.body.data.id);
    expect(r.status).toBe(403);
    expect(SMTP_LLAMADAS).toHaveLength(0);
  });
});

describe('CRM-ISEIE#1056 · candado por campus (paridad con CRM#1274, molinangel 28/12)', () => {
  it('un buzón de un campus no sirve para una llamada de otro campus ni sin campus', async () => {
    const { conexionSalida, mandarPorBuzon } = await import('../src/shared/services/correo-salida.service.js');
    const OTRO_CAMPUS = 999999;
    const buzon = {
      smtpHost: 'smtp.hostinger.com', smtpClave: CLAVE_SMTP_BUENA,
      usuario: `campus@${dom}`, clave: CLAVE_BUENA, projectId: MIO,
    };
    expect(conexionSalida(buzon, MIO)).toBeTruthy();
    expect(conexionSalida(buzon, OTRO_CAMPUS)).toBeNull();
    expect(conexionSalida(buzon, null)).toBeNull();

    const r = await mandarPorBuzon(buzon, {
      to: `destino-general@${dom}`, subject: 'x', htmlContent: '<p>x</p>', projectId: OTRO_CAMPUS,
    });
    expect(r.sent).toBe(false);
    expect(r.reason).toBe('SIN_SALIDA');
    expect(SMTP_LLAMADAS).toHaveLength(0);
  });

  it('un buzón sin campus (general) sirve para cualquier llamada', async () => {
    vi.stubEnv('EMAIL_LISTA_BLANCA', `@${dom}`);
    const { conexionSalida, mandarPorBuzon } = await import('../src/shared/services/correo-salida.service.js');
    const buzonGeneral = {
      smtpHost: 'smtp.hostinger.com', smtpClave: CLAVE_SMTP_BUENA,
      usuario: `general@${dom}`, clave: CLAVE_BUENA, projectId: null,
    };
    expect(conexionSalida(buzonGeneral, MIO)).toBeTruthy();
    expect(conexionSalida(buzonGeneral, null)).toBeTruthy();
    const r = await mandarPorBuzon(buzonGeneral, { to: `destino-general@${dom}`, subject: 'x', htmlContent: '<p>x</p>' });
    expect(r.sent).toBe(true);
  });
});

describe('CRM-ISEIE#1056 · revisión de molinangel (puerto y SSRF de la copia)', () => {
  it('con el IMAP del buzón en el puerto 143 (STARTTLS), la copia no fuerza TLS directo', async () => {
    const { guardarEnEnviadosDelBuzon } = await import('../src/shared/services/copia-en-enviados.service.js');
    const buzon = { host: `imap143.${dom}`, puerto: 143, usuario: `copia143@${dom}`, clave: CLAVE_BUENA };
    const ok = await guardarEnEnviadosDelBuzon(buzon, {
      de: `copia143@${dom}`, para: `destino143@${dom}`, asunto: 'x', html: '<p>x</p>', fecha: new Date(), messageId: `<copia143@${dom}>`,
    });
    expect(ok).toBe(true);
    const op = IMAP_OPCIONES.at(-1);
    expect(op.port).toBe(143);
    expect(op.secure).toBe(false);
    expect(op.doSTARTTLS).toBe(true);
  });

  it('con el host del buzón resolviendo a una IP interna, la copia no conecta (mismo filtro que la lectura)', async () => {
    const { guardarEnEnviadosDelBuzon } = await import('../src/shared/services/copia-en-enviados.service.js');
    const antesOpciones = IMAP_OPCIONES.length;
    const ok = await guardarEnEnviadosDelBuzon(
      { host: 'interno.red-propia.test', puerto: 993, usuario: `copiainterna@${dom}`, clave: CLAVE_BUENA },
      { de: `copiainterna@${dom}`, para: `destino@${dom}`, asunto: 'x', html: '<p>x</p>', fecha: new Date(), messageId: `<interna@${dom}>` },
    );
    expect(ok).toBe(false);
    expect(IMAP_OPCIONES).toHaveLength(antesOpciones);
  });

  it('se conecta a la IP ya comprobada, con el nombre original como servername', async () => {
    const { guardarEnEnviadosDelBuzon } = await import('../src/shared/services/copia-en-enviados.service.js');
    const buzon = { host: `imapservername.${dom}`, puerto: 993, usuario: `srv@${dom}`, clave: CLAVE_BUENA };
    await guardarEnEnviadosDelBuzon(buzon, {
      de: `srv@${dom}`, para: `destino@${dom}`, asunto: 'x', html: '<p>x</p>', fecha: new Date(), messageId: `<srv@${dom}>`,
    });
    const op = IMAP_OPCIONES.at(-1);
    expect(op.host).toBe('203.0.113.56');
    expect(op.servername).toBe(`imapservername.${dom}`);
  });

  it('la copia por IMAP lleva los mismos tiempos de espera que la lectura', async () => {
    const { guardarEnEnviadosDelBuzon } = await import('../src/shared/services/copia-en-enviados.service.js');
    const buzon = { host: `imaptimeout.${dom}`, puerto: 993, usuario: `tout@${dom}`, clave: CLAVE_BUENA };
    await guardarEnEnviadosDelBuzon(buzon, {
      de: `tout@${dom}`, para: `destino@${dom}`, asunto: 'x', html: '<p>x</p>', fecha: new Date(), messageId: `<tout@${dom}>`,
    });
    const op = IMAP_OPCIONES.at(-1);
    expect(op.connectionTimeout).toBe(15000);
    expect(op.greetingTimeout).toBe(10000);
    expect(op.socketTimeout).toBe(20000);
  });
});

describe('CRM-ISEIE#1056 · indicador «manda por aquí» sin descifrar (molinangel)', () => {
  it('al crear con servidor propio, manda_por_si_mismo queda en true', async () => {
    const r = await conectar(SUPER, {
      nombre: 'Marca propia', direccion: `propiomarca1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO,
      smtpHost: 'smtp.hostinger.com', smtpClave: CLAVE_SMTP_BUENA,
    });
    expect(r.body.data.manda_por_si_mismo).toBe(true);
  });

  it('al crear sin servidor propio, manda_por_si_mismo queda en false', async () => {
    const r = await conectar(SUPER, { nombre: 'Sin marca', direccion: `sinmarca1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO });
    expect(r.body.data.manda_por_si_mismo).toBe(false);
  });

  it('al añadir el servidor propio a un buzón que no lo tenía, pasa a true', async () => {
    const creado = await conectar(SUPER, { nombre: 'Luego propio', direccion: `luegopropio1056@${dom}`, clave: CLAVE_BUENA, project_id: MIO });
    expect(creado.body.data.manda_por_si_mismo).toBe(false);
    const r = await cambiar(SUPER, creado.body.data.id, { smtpHost: 'smtp.hostinger.com', smtpClave: CLAVE_SMTP_BUENA });
    expect(r.status).toBe(200);
    expect(r.body.data.manda_por_si_mismo).toBe(true);
  });
});
