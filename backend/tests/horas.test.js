import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';

/**
 * #1329 · Las reglas del control de horas, sin base ni red: el modelo, R2, el
 * acceso y los permisos están simulados. Lo que impide la base (solape
 * simultáneo) se prueba en horasBase.test.js.
 *
 *   npx vitest run tests/horas.test.js
 */

const db = vi.hoisted(() => ({}));

vi.mock('../src/modules/horas/horas.model.js', () => {
  const solapa = (a, b) => a.user_id === b.user_id && a.inicio < b.fin && a.fin > b.inicio;
  const fila = (t) => ({
    id: t.id, user_id: t.userId, inicio: t.inicio, fin: t.fin, abierto: t.abierto, nota: t.nota,
    project_id: t.projectId, tarea_id: t.tareaId, tarifa: t.tarifa, moneda: t.moneda,
  });
  const comprobar = (nuevo) => {
    if (db.tramos.some((t) => t.id !== nuevo.id && solapa(t, nuevo))) throw Object.assign(new Error('solape'), { code: '23P01' });
  };
  const consultas = {
    tarea: async (id) => db.tareas.find((t) => t.id === id) || null,
    archivarTarea: async (id) => { db.tareas.find((t) => t.id === id).archivada_at = new Date(); },
    porId: async (id) => db.tramos.find((t) => t.id === id) || null,
    insertar: async (t) => { comprobar(fila(t)); db.tramos.push(fila(t)); },
    actualizar: async (id, cambios) => {
      const t = db.tramos.find((x) => x.id === id);
      comprobar({ ...t, ...cambios });
      Object.assign(t, cambios);
    },
  };
  return {
    tareasDe: async (userId) => db.tareas.filter((t) => t.user_id === userId && !t.archivada_at),
    crearTarea: async ({ userId, projectId, nombre }) => {
      const t = { id: db.tareas.length + 1, user_id: userId, project_id: projectId, nombre, archivada_at: null };
      db.tareas.push(t);
      return t;
    },
    cambiarTarea: async (id, { projectId, nombre }) => Object.assign(db.tareas.find((t) => t.id === id), { project_id: projectId, nombre }),
    tramosDeTodos: async () => db.tramos.map((t) => ({
      ...t, persona: db.usuarios.find((u) => u.id === t.user_id).nombre,
      tarea: db.tareas.find((x) => x.id === t.tarea_id)?.nombre ?? null, proyecto: null,
    })),
    tramosAbiertosHasta: async (limite) => db.tramos.filter((t) => t.abierto && t.fin >= limite)
      .map((t) => ({ ...t, nombre: db.usuarios.find((u) => u.id === t.user_id).nombre, tarea: null, proyecto: null })),
    personasDelContador: async () => db.usuarios.map((u) => ({ user_id: u.id, nombre: u.nombre })),
    tarifasDe: async (userId) => db.tarifas[userId] || [],
    sociedadDelProyecto: async (id) => db.sociedadDe[id] ?? null,
    crearEquipo: async (e) => { db.equipos.push(e); return { id: db.equipos.length }; },
    equipoPorHuella: async (h) => {
      const i = db.equipos.findIndex((e) => e.tokenHash === h && !e.revocado);
      if (i < 0) return null;
      const u = db.usuarios.find((x) => x.id === db.equipos[i].userId);
      return { equipo_id: i + 1, user_id: u.id, nombre: u.nombre, role: u.role, active: u.active };
    },
    revocarEquipo: async (id) => { db.equipos[id - 1].revocado = true; },
    avisoAceptado: async (userId) => db.avisos.has(userId),
    aceptarAviso: async ({ userId }) => { db.avisos.add(userId); },
    proyectosDe: async (userId) => db.proyectos[userId] || [],
    conBloqueoDePersona: async (_userId, fn) => fn(consultas),
    tramoPorId: consultas.porId,
    tramosEntre: async (userId, desde, hasta) => db.tramos
      .filter((t) => t.user_id === userId && t.fin > desde && t.inicio < hasta),
    capturaPorId: async (id) => db.capturas.find((c) => c.id === id) || null,
    insertarCaptura: async (c) => { db.capturas.push({ ...c, user_id: c.userId, r2_key: c.r2Key }); },
    capturasDelDia: async (userId) => db.capturas.filter((c) => c.user_id === userId),
    personaEnAmbito: async (userId, ambito) => ambito.includes(db.empresaDe[userId]),
    ajustesDe: async (userId) => db.ajustes.get(userId) || null,
    guardarAjustes: async (userId, cambios) => { db.ajustes.set(userId, { ...db.ajustes.get(userId), ...cambios }); },
  };
});
vi.mock('../src/shared/services/r2.service.js', () => ({
  uploadToR2: async (key, buffer, tipo) => { db.r2.push({ key, size: buffer.length, tipo }); return key; },
  getFromR2: async (key) => {
    if (key.includes('perdida')) throw Object.assign(new Error('x'), { name: 'NoSuchKey' });
    return { body: key };
  },
  deleteFromR2: async () => {},
}));
vi.mock('../src/modules/auth/auth.service.js', async () => {
  const { AppError } = await import('../src/shared/utils/AppError.js');
  return {
    comprobarCredenciales: async (email, password) => {
      const u = db.usuarios.find((x) => x.email === email);
      if (!u || password !== 'clave-de-prueba') throw new AppError('Credenciales incorrectas', 401, 'INVALID_CREDENTIALS');
      return u;
    },
  };
});
vi.mock('../src/modules/auth/auth.model.js', () => ({ logActivity: async () => {} }));
vi.mock('../src/modules/permissions/permissions.service.js', () => ({
  buildPermissionsMap: async (id) => ({ 'horas.fichar': !db.sinPermiso.has(id) }),
}));
vi.mock('../src/modules/facturas-colaborador/facturas-colaborador.service.js', () => ({
  ambitoDe: async (user) => (user.role === 'superadmin' ? null : [db.empresaDe[user.userId]]),
}));

const { default: router, cuerpoDeCaptura } = await import('../src/modules/horas/horas.routes.js');
const servicio = await import('../src/modules/horas/horas.service.js');
const { repartirPorDias, segundosDelDia } = await import('../src/modules/horas/horas.reparto.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use('/api/horas/contador/captura', ...cuerpoDeCaptura);
app.use(express.json());
app.use('/api/horas', router);
app.use(errorHandler);
const api = supertest(app);

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPprueba')]);
const AHORA = new Date('2026-07-15T10:00:00Z');
const hex = (n) => n.toString(16).padStart(32, '0');
const hace = (min) => new Date(AHORA.getTime() - min * 60000).toISOString();
const tramo = (n, desde = 60, dura = 30, mas = {}) => ({ id: hex(n), inicio: hace(desde), fin: hace(desde - dura), ...mas });

/** El contador de una persona: entra, y acepta el aviso salvo que se diga que no. */
async function contador(email, acepta = true) {
  const r = await api.post('/api/horas/contador/entrar').send({ email, password: 'clave-de-prueba' });
  const con = (metodo, ruta) => api[metodo](`/api/horas/contador${ruta}`).set('Authorization', `Bearer ${r.body.data.token}`);
  if (acepta) await con('post', '/aceptar').send({});
  return {
    token: r.body.data.token,
    estado: () => con('get', '/estado'),
    aceptar: () => con('post', '/aceptar').send({}),
    tramo: (t) => con('post', '/tramo').send(t),
    captura: (id, q, cuerpo) => con('put', `/captura/${id}`).query(q).set('Content-Type', 'image/webp').send(cuerpo),
    salir: () => con('post', '/salir').send({}),
    tareas: () => con('get', '/tareas'),
    crear: (nombre, mas = {}) => con('post', '/tareas').send({ nombre, ...mas }),
    cambiar: (id, cambios) => con('patch', `/tareas/${id}`).send(cambios),
    quitar: (id) => con('delete', `/tareas/${id}`),
  };
}

const ANA = { userId: 1, role: 'colaborador' };
const BEA = { userId: 2, role: 'colaborador' };
const ADMIN_PROPIO = { userId: 3, role: 'admin' };
const ADMIN_AJENO = { userId: 4, role: 'admin' };

beforeEach(() => {
  vi.stubEnv('HORAS_ACTIVO', '1');
  vi.useFakeTimers({ toFake: ['Date'], now: AHORA });
  Object.assign(db, {
    usuarios: [
      { id: 1, email: 'ana@example.test', nombre: 'Ana', role: 'colaborador', active: true },
      { id: 2, email: 'bea@example.test', nombre: 'Bea', role: 'colaborador', active: true },
    ],
    equipos: [], tramos: [], tareas: [], capturas: [], r2: [], avisos: new Set(), sinPermiso: new Set(),
    proyectos: { 1: [{ id: 10, nombre: 'Web' }], 2: [{ id: 20, nombre: 'Privado' }] },
    empresaDe: { 1: 100, 2: 100, 3: 100, 4: 200 },
    ajustes: new Map(),
    tarifas: { 1: [{ issuer_id: 100, tarifa_hora: '10.00', moneda: 'EUR' }] },
    sociedadDe: { 10: 100, 11: 200, 20: 100 },
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe('#1329 · módulo apagado', () => {
  it('sin HORAS_ACTIVO todo contesta 404, también entrar, y no se registra nada', async () => {
    const c = await contador('ana@example.test');
    vi.stubEnv('HORAS_ACTIVO', '');
    expect((await api.post('/api/horas/contador/entrar').send({ email: 'ana@example.test', password: 'clave-de-prueba' })).status).toBe(404);
    for (const r of [c.estado(), c.aceptar(), c.tramo(tramo(1)), c.captura(hex(9), {}, WEBP), c.salir()]) {
      expect((await r).status).toBe(404);
    }
    expect(db.tramos).toHaveLength(0);
  });
});

describe('#1329 · contador', () => {
  it('sin aceptar el aviso no se registra nada; repetir un envío no duplica', async () => {
    const c = await contador('ana@example.test', false);
    expect((await c.tramo(tramo(1))).status).toBe(403);
    expect((await c.captura(hex(9), { tramo_id: hex(1), momento: hace(40), segundos: 60, actividad: 5 }, WEBP)).status).toBe(403);
    expect(db.tramos).toHaveLength(0);
    await c.aceptar();
    for (let i = 0; i < 2; i += 1) expect((await c.tramo(tramo(1))).body.data.hoy).toBe(1800);
    expect(db.tramos).toHaveLength(1);
    expect(db.tramos[0].tarifa).toBe(10);
  });

  it('rechaza el solape, el futuro, lo muy antiguo y lo que pasa de 24 horas', async () => {
    const c = await contador('ana@example.test');
    await c.tramo(tramo(1));
    expect((await c.tramo(tramo(2, 50))).status).toBe(409);
    expect((await c.tramo(tramo(3, 5, 60))).status).toBe(422);
    expect((await c.tramo(tramo(4, 15 * 24 * 60))).status).toBe(422);
    expect((await c.tramo(tramo(5, 30 * 60, 25 * 60))).status).toBe(422);
    expect((await c.tramo({ ...tramo(6), id: 'corto' })).status).toBe(422);
    expect(db.tramos).toHaveLength(1);
  });

  it('un tramo abierto se alarga y, una vez cerrado, ya no cambia', async () => {
    const c = await contador('ana@example.test');
    await c.tramo(tramo(1, 60, 10, { abierto: true }));
    await c.tramo(tramo(1, 60, 20, { abierto: true }));
    await c.tramo(tramo(1, 60, 25));
    expect((await c.tramo(tramo(1, 60, 50, { abierto: true }))).status).toBe(200);
    expect((await c.estado()).body.data.hoy).toBe(1500);
  });

  it('cambiar la tarifa no altera lo ya trabajado', async () => {
    const c = await contador('ana@example.test');
    await c.tramo(tramo(1));
    db.tarifas[1] = [{ issuer_id: 100, tarifa_hora: '12.00', moneda: 'USD' }];
    await c.tramo(tramo(2, 20, 10));
    expect(db.tramos.map((t) => [t.tarifa, t.moneda])).toEqual([[10, 'EUR'], [12, 'USD']]);
  });

  it('con varias sociedades manda la del proyecto; sin forma de saberlo, sin tarifa', async () => {
    db.tarifas[1] = [{ issuer_id: 100, tarifa_hora: '10.00', moneda: 'EUR' }, { issuer_id: 200, tarifa_hora: '15.00', moneda: 'USD' }];
    db.proyectos[1].push({ id: 11, nombre: 'Otra' });
    const c = await contador('ana@example.test');
    await c.tramo(tramo(1, 60, 10, { project_id: 11 }));
    await c.tramo(tramo(2, 40, 10, { project_id: 10 }));
    await c.tramo(tramo(3, 20, 10));
    expect(db.tramos.map((t) => [t.tarifa, t.moneda])).toEqual([[15, 'USD'], [10, 'EUR'], [null, null]]);
  });

  it('solo en sus proyectos', async () => {
    const c = await contador('ana@example.test');
    expect((await c.tramo(tramo(1, 60, 30, { project_id: 20 }))).status).toBe(422);
    expect((await c.tramo(tramo(2, 60, 30, { project_id: 10 }))).status).toBe(200);
  });

  it('salir anula la clave; desactivar a la persona o quitarle el permiso corta', async () => {
    const c = await contador('ana@example.test');
    db.sinPermiso.add(1);
    expect((await c.estado()).status).toBe(403);
    db.sinPermiso.clear();
    db.usuarios[0].active = false;
    expect((await c.estado()).status).toBe(403);
    db.usuarios[0].active = true;
    expect((await c.salir()).status).toBe(200);
    expect((await c.estado()).status).toBe(401);
    expect(db.equipos[0].tokenHash).not.toContain(c.token);
  });

  it('no hay forma de añadir horas a mano desde la sesión del CRM', async () => {
    expect((await api.post('/api/horas/tramos').send({})).status).toBe(404);
  });
});

describe('#1329 · capturas y lo de otra persona', () => {
  const q = () => ({ tramo_id: hex(1), momento: hace(40), segundos: 60, actividad: 50 });

  it('solo WebP y con tope de tamaño; repetir no sube dos veces', async () => {
    const c = await contador('ana@example.test');
    await c.tramo(tramo(1));
    expect((await c.captura(hex(9), q(), Buffer.from('<html>no es imagen'))).status).toBe(422);
    expect((await c.captura(hex(9), q(), Buffer.concat([WEBP, Buffer.alloc(servicio.MAX_IMAGEN)]))).status).toBe(422);
    for (let i = 0; i < 2; i += 1) expect((await c.captura(hex(9), q(), WEBP)).status).toBe(200);
    expect(db.r2).toEqual([{ key: `horas/1/2026-07/${hex(9)}.webp`, size: WEBP.length, tipo: 'image/webp' }]);
  });

  it('un archivo que ya no está en el almacenamiento es un 404, no un error del servidor', async () => {
    db.capturas.push({ id: hex(8), user_id: 1, r2_key: 'horas/1/perdida.webp' });
    await expect(servicio.imagenDeCaptura({ userId: 1, role: 'colaborador' }, hex(8), false)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('nada fuera del tramo: con el contador parado no hay capturas', async () => {
    const c = await contador('ana@example.test');
    await c.tramo(tramo(1));
    expect((await c.captura(hex(9), { ...q(), momento: hace(5) }, WEBP)).status).toBe(422);
    expect((await c.captura(hex(9), { ...q(), momento: hace(90) }, WEBP)).status).toBe(422);
    expect(db.capturas).toHaveLength(0);
  });

  it('nadie alarga ni fotografía el tramo de otra persona', async () => {
    const ana = await contador('ana@example.test');
    const bea = await contador('bea@example.test');
    await ana.tramo(tramo(1));
    expect((await bea.tramo(tramo(1))).status).toBe(422);
    expect((await bea.captura(hex(9), q(), WEBP)).status).toBe(422);
    expect(db.r2).toHaveLength(0);
    expect((await bea.estado()).body.data.hoy).toBe(0);
  });

  it('cada persona ve lo suyo; lo ajeno pide permiso y ser de su sociedad', async () => {
    const c = await contador('ana@example.test');
    await c.tramo(tramo(1));
    await c.captura(hex(9), q(), WEBP);
    const periodo = { desde: '2026-07-15', hasta: '2026-07-15' };
    expect((await servicio.verTramos(ANA, periodo, false)).dias).toEqual([{ dia: '2026-07-15', segundos: 1800 }]);
    await expect(servicio.verTramos(BEA, { ...periodo, user_id: 1 }, false)).rejects.toMatchObject({ statusCode: 404 });
    await expect(servicio.verTramos(ADMIN_AJENO, { ...periodo, user_id: 1 }, true)).rejects.toMatchObject({ statusCode: 404 });
    expect(await servicio.verCapturas(ANA, { dia: '2026-07-15' }, false)).toHaveLength(1);
    expect(await servicio.imagenDeCaptura(ANA, hex(9), false)).toBeTruthy();
    await expect(servicio.imagenDeCaptura(BEA, hex(9), false)).rejects.toMatchObject({ statusCode: 404 });
    await expect(servicio.verCapturas(BEA, { dia: '2026-07-15', user_id: 1 }, false)).rejects.toMatchObject({ statusCode: 404 });
    await expect(servicio.imagenDeCaptura(ADMIN_AJENO, hex(9), true)).rejects.toMatchObject({ statusCode: 404 });
    await expect(servicio.verCapturas(ADMIN_AJENO, { dia: '2026-07-15', user_id: 1 }, true)).rejects.toMatchObject({ statusCode: 404 });
    expect((await servicio.verTramos(ADMIN_PROPIO, { ...periodo, user_id: 1 }, true)).tramos).toHaveLength(1);
    expect(await servicio.imagenDeCaptura(ADMIN_PROPIO, hex(9), true)).toBeTruthy();
    await expect(servicio.guardarAjustesGenerales(ADMIN_PROPIO, { cada_min: 2 })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('las rutas con sesión no se abren sin sesión ni con la clave del contador', async () => {
    const c = await contador('ana@example.test');
    for (const ruta of ['/tramos', '/tareas', '/capturas', `/capturas/${hex(9)}/imagen`, '/ajustes', '/ahora', '/equipo/excel']) {
      expect((await api.get(`/api/horas${ruta}`)).status).toBe(401);
      expect((await api.get(`/api/horas${ruta}`).set('Authorization', `Bearer ${c.token}`)).status).toBe(401);
    }
  });
});

describe('#1329 · tareas propias', () => {
  it('cada persona lleva las suyas y nadie toca ni usa las de otra', async () => {
    const ana = await contador('ana@example.test');
    const bea = await contador('bea@example.test');
    const { id } = (await ana.crear('  Redactar  ', { project_id: 10 })).body.data;
    expect((await ana.crear('Ajena', { project_id: 20 })).status).toBe(422);
    expect((await ana.crear('   ')).status).toBe(422);
    expect((await ana.estado()).body.data.tareas.map((t) => t.nombre)).toEqual(['Redactar']);
    expect((await ana.cambiar(id, { nombre: 'Revisar' })).body.data.nombre).toBe('Revisar');
    expect((await bea.tareas()).body.data).toEqual([]);
    expect((await bea.cambiar(id, { nombre: 'Mía' })).status).toBe(404);
    expect((await bea.quitar(id)).status).toBe(404);
    expect((await bea.tramo(tramo(1, 60, 30, { tarea_id: id }))).status).toBe(422);
    // El proyecto es el de la tarea, mande lo que mande el envío.
    expect((await ana.tramo(tramo(2, 60, 30, { tarea_id: id, project_id: 20 }))).status).toBe(200);
    expect(db.tramos).toMatchObject([{ tarea_id: id, project_id: 10 }]);
  });

  it('quitarla la archiva, y las horas que lleguen después sin conexión no se pierden', async () => {
    const c = await contador('ana@example.test');
    const vacia = (await c.crear('Vacía')).body.data.id;
    const usada = (await c.crear('Usada')).body.data.id;
    await c.tramo(tramo(1, 60, 10, { tarea_id: usada }));
    expect((await c.quitar(vacia)).body.data).toEqual({ archivada: true });
    expect((await c.quitar(usada)).body.data).toEqual({ archivada: true });
    expect(db.tareas.map((t) => t.nombre)).toEqual(['Vacía', 'Usada']);
    expect((await c.tareas()).body.data).toEqual([]);
    expect(db.tramos).toHaveLength(1);
    // El contador no sabía que se quitó: empezado antes o después, cuenta.
    const despues = { id: hex(2), inicio: AHORA.toISOString(), fin: AHORA.toISOString(), tarea_id: usada };
    expect((await c.tramo(despues)).status).toBe(200);
    expect((await c.tramo(tramo(3, 200, 30, { tarea_id: vacia }))).status).toBe(200);
    expect(db.tramos).toHaveLength(3);
    // La de otra persona sigue sin valer.
    const bea = await contador('bea@example.test');
    expect((await bea.tramo(tramo(4, 30, 10, { tarea_id: usada }))).status).toBe(422);
  });

  it('con horas.view se ven las de su ámbito', async () => {
    await (await contador('ana@example.test')).crear('Redactar');
    expect(await servicio.verTareas(ADMIN_PROPIO, { user_id: 1 }, true)).toHaveLength(1);
    await expect(servicio.verTareas(ADMIN_AJENO, { user_id: 1 }, true)).rejects.toMatchObject({ statusCode: 404 });
    await expect(servicio.verTareas(BEA, { user_id: 1 }, false)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('#1329 · lo que piden las pantallas', () => {
  it('«Equipo» suma por persona y tarea, solo de quien se puede ver', async () => {
    const ana = await contador('ana@example.test');
    const { id } = (await ana.crear('Redactar')).body.data;
    await ana.tramo(tramo(1, 60, 10, { tarea_id: id }));
    await ana.tramo(tramo(2, 40, 5, { tarea_id: id }));
    await ana.tramo(tramo(3, 20, 5));
    const periodo = { desde: '2026-07-15', hasta: '2026-07-15' };
    const [p] = await servicio.verEquipo(ADMIN_PROPIO, periodo);
    expect([p.nombre, p.segundos, p.tareas.map((t) => [t.tarea, t.segundos])])
      .toEqual(['Ana', 1200, [['Redactar', 900], [null, 300]]]);
    expect(await servicio.verEquipo(ADMIN_AJENO, periodo)).toEqual([]);
    expect((await servicio.verTramos(ANA, periodo, false)).tramos[0].partes).toEqual([{ dia: '2026-07-15', segundos: 600 }]);
  });

  it('«ahora»: solo tramos abiertos con señal reciente y de su ámbito', async () => {
    const ana = await contador('ana@example.test');
    const bea = await contador('bea@example.test');
    await ana.tramo(tramo(1, 60, 58, { abierto: true }));
    await bea.tramo(tramo(2, 60, 30, { abierto: true })); // sin señal hace media hora
    expect((await servicio.verAhora(ADMIN_PROPIO)).map((p) => p.nombre)).toEqual(['Ana']);
    expect(await servicio.verAhora(ADMIN_AJENO)).toEqual([]);
    await ana.tramo(tramo(1, 60, 59));
    expect(await servicio.verAhora(ADMIN_PROPIO)).toEqual([]);
  });

  it('el Excel lleva lo mismo que la pantalla, por persona, tarea y día', async () => {
    const ana = await contador('ana@example.test');
    const { id } = (await ana.crear('Redactar')).body.data;
    await ana.tramo(tramo(1, 14 * 60, 90, { tarea_id: id })); // la víspera, de 22:00 a 23:30 en Madrid
    await ana.tramo(tramo(2, 60, 30));
    const { default: ExcelJS } = await import('exceljs');
    const libro = new ExcelJS.Workbook();
    const periodo = { desde: '2026-07-14', hasta: '2026-07-15' };
    await libro.xlsx.load(await servicio.excelEquipo(ADMIN_PROPIO, periodo));
    const filas = (n) => libro.getWorksheet(n).getSheetValues().slice(2).map((f) => f.slice(1));
    expect(filas('Por persona')).toEqual([['Ana', 2], ['Total', 2]]);
    expect(filas('Por tarea').map((f) => [f[1], f[3]])).toEqual([['Redactar', 1.5], ['Sin tarea', 0.5]]);
    expect(filas('Por día').map((f) => [f[1].toISOString().slice(0, 10), f[2]])).toEqual([['2026-07-14', 1.5], ['2026-07-15', 0.5]]);
    await libro.xlsx.load(await servicio.excelEquipo(ADMIN_AJENO, periodo));
    expect(libro.getWorksheet('Por persona').rowCount).toBe(2);
  });

  it('ajustes: dice quién puede tocar los generales y lista solo su ámbito', async () => {
    expect((await servicio.verAjustes(ADMIN_PROPIO)).puede_generales).toBe(false);
    expect((await servicio.verPersonas(ADMIN_PROPIO)).map((p) => p.nombre)).toEqual(['Ana', 'Bea']);
    expect(await servicio.verPersonas(ADMIN_AJENO)).toEqual([]);
  });
});

describe('#1329 · reparto por días de Madrid', () => {
  it('un tramo que cruza la medianoche se reparte entre los dos días', () => {
    const t = { inicio: new Date('2026-07-01T21:00:00Z'), fin: new Date('2026-07-01T23:00:00Z') };
    expect(repartirPorDias(t.inicio, t.fin)).toEqual([{ dia: '2026-07-01', segundos: 3600 }, { dia: '2026-07-02', segundos: 3600 }]);
    expect(segundosDelDia([t], '2026-07-02')).toBe(3600);
  });

  it('en invierno y en la noche del cambio de hora no se pierde nada', () => {
    expect(repartirPorDias('2026-01-10T22:30:00Z', '2026-01-10T23:30:00Z').map((p) => p.segundos)).toEqual([1800, 1800]);
    expect(repartirPorDias('2026-10-24T21:00:00Z', '2026-10-25T03:00:00Z'))
      .toEqual([{ dia: '2026-10-24', segundos: 3600 }, { dia: '2026-10-25', segundos: 18000 }]);
  });
});

// El último: el freno es por IP y dejaría sin entrar a las pruebas de después.
describe('#1329 · freno de intentos', () => {
  it('frena los intentos de entrar', async () => {
    const codigos = [];
    for (let i = 0; i < 11; i += 1) {
      codigos.push((await api.post('/api/horas/contador/entrar').send({ email: 'ana@example.test', password: 'no' })).status);
    }
    expect(codigos.at(-1)).toBe(429);
  });
});

describe('#1329 · el ensayo del borrado', () => {
  it('es de todas las empresas: con recorte, no se ve', async () => {
    await expect(servicio.ensayoDeBorrado(ADMIN_PROPIO)).rejects.toMatchObject({ statusCode: 403 });
  });
});
