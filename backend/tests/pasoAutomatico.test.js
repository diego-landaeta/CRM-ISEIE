/** Registrar un contacto tacha el paso que toca, uno por persona y día (3.1.14, Diego 22/12). */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import pg from 'pg';

// Contra Postgres de verdad: la regla es SQL. Tablas mínimas en un esquema propio.
const ESQUEMA = `paso_auto_${process.pid}`;
let hayBase = true;
let db; let modelo; let chat; let regla;
const LEAD = 1;

async function dias(sql) { return (await db.query(sql)).rows; }
const pasos = () => dias(`SELECT orden, estado, hecho_por FROM lead_steps ORDER BY orden`);
const hechos = async () => (await pasos()).filter((p) => p.estado === 'hecho').map((p) => p.orden);
const cerrados = async () => (await dias(
  `SELECT ls.orden FROM lead_steps ls WHERE ls.estado = 'pendiente' AND ${regla.PASO_CERRADO('ls')} ORDER BY 1`)).map((r) => r.orden);
/** Un contacto de antes de la 3.1.14, hace `n` días. */
const viejo = (n, tipo = 'whatsapp') => db.query(
  `INSERT INTO lead_interactions (lead_id, tipo, created_by, fecha, created_at)
   VALUES (1, $1, 3, TIMESTAMPTZ '${regla.INICIO_TACHADO}' - $2 * INTERVAL '1 day', TIMESTAMPTZ '${regla.INICIO_TACHADO}' - $2 * INTERVAL '1 day')`, [tipo, n]);

beforeAll(async () => {
  db = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000 });
  try { await db.connect(); } catch (err) {
    if (process.env.CI) throw err;
    hayBase = false; return;
  }
  await db.query(`CREATE SCHEMA ${ESQUEMA}`);
  await db.query(`SET search_path TO ${ESQUEMA}`);
  await db.query(`
    CREATE TABLE leads (id int PRIMARY KEY, project_id int, status text, created_at timestamptz, fecha_solicitud timestamptz, deleted_at timestamptz);
    CREATE TABLE lead_interactions (id serial PRIMARY KEY, lead_id int, tipo text, nota text, created_by int, fecha timestamptz DEFAULT now(), created_at timestamptz DEFAULT now());
    CREATE TABLE lead_steps (id serial PRIMARY KEY, lead_id int, orden int, fecha_prevista date, estado text DEFAULT 'pendiente', hecho_at timestamptz, hecho_por int, updated_at timestamptz);`);
  // El código va por su propio pool: se le manda al mismo esquema antes de cargarlo.
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${ESQUEMA} -c jit=off`);
  process.env.DATABASE_URL = url.toString();
  regla = await import('../src/shared/utils/pasoCerrado.js');
  modelo = await import('../src/modules/leads/lead.model.js');
  chat = await import('../src/modules/whatsapp/chat.model.js');
});
afterAll(async () => {
  if (hayBase && db) await db.query(`DROP SCHEMA IF EXISTS ${ESQUEMA} CASCADE`);
  await db?.end().catch(() => {});
});
beforeEach(async (ctx) => {
  if (!hayBase) return ctx.skip();
  await db.query('TRUNCATE leads, lead_interactions, lead_steps RESTART IDENTITY');
  await db.query(`INSERT INTO leads VALUES (1, 5, 'nuevo', now(), now(), NULL)`);
  await db.query(`INSERT INTO lead_steps (lead_id, orden, fecha_prevista) VALUES (1,1,CURRENT_DATE),(1,2,CURRENT_DATE+2),(1,3,CURRENT_DATE+4),(1,4,CURRENT_DATE+7)`);
});

describe('al registrar un contacto', () => {
  it('tacha el paso que toca, con quién lo hizo', async () => {
    await modelo.createInteraction(LEAD, 'whatsapp', 'hola', 3, null);
    expect((await pasos())[0]).toEqual({ orden: 1, estado: 'hecho', hecho_por: 3 });
    expect(await hechos()).toEqual([1]);
    expect(await cerrados()).toEqual([]);
  });
  it('dos el mismo día: el segundo no tacha el siguiente', async () => {
    await modelo.createInteraction(LEAD, 'whatsapp', 'hola', 3, null);
    await modelo.createInteraction(LEAD, 'llamada', 'le llamo', 3, null);
    expect(await hechos()).toEqual([1]);
    expect(await cerrados()).toEqual([]);
  });
  it('otro día, aunque sea antes de la fecha del paso, tacha el siguiente', async () => {
    await viejo(1);
    expect(await cerrados()).toEqual([1]);
    await modelo.createInteraction(LEAD, 'llamada', 'le llamo', 3, null);
    expect(await hechos()).toEqual([2]);
    expect(await cerrados()).toEqual([1]);
  });
  it('una nota no tacha nada', async () => {
    await modelo.createInteraction(LEAD, 'nota', 'apunte', 3, null);
    expect(await hechos()).toEqual([]);
  });
  it('si ese día ya marcó un paso a mano, no tacha otro', async () => {
    await db.query(`UPDATE lead_steps SET estado = 'hecho', hecho_at = now() WHERE orden = 1`);
    await modelo.createInteraction(LEAD, 'email', 'correo', 3, null);
    expect(await hechos()).toEqual([1]);
  });
  it('una llamada de WhatsApp también', async () => {
    await chat.apuntarInteraccion({ leadId: LEAD, nota: 'Llamada', userId: 3 });
    expect(await hechos()).toEqual([1]);
  });
  it('desde la cola, con su paso, no se tacha aquí', async () => {
    await modelo.createInteraction(LEAD, 'llamada', 'x', 3, null, { tachar: false });
    expect(await hechos()).toEqual([]);
  });
});

describe('lo que ya estaba apuntado', () => {
  it('cada día de contacto cierra un paso, aunque fuera antes de su fecha', async () => {
    await viejo(5); await viejo(4); await viejo(4, 'llamada');
    expect(await cerrados()).toEqual([1, 2]);
  });
  it('el contacto de un paso marcado a mano no cierra además el siguiente', async () => {
    await viejo(5); await viejo(4);
    await db.query(`UPDATE lead_steps SET estado = 'hecho', hecho_at = TIMESTAMPTZ '${regla.INICIO_TACHADO}' - INTERVAL '4 days' WHERE orden = 1`);
    expect(await cerrados()).toEqual([]);
  });
  it('tachar ahora a mano el que ya estaba cubierto no cierra otro', async () => {
    await viejo(5);
    await db.query(`UPDATE lead_steps SET estado = 'hecho', hecho_at = now() WHERE orden = 1`);
    expect(await cerrados()).toEqual([]);
  });
});
