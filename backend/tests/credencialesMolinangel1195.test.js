import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect, afterAll } from 'vitest';
import pool from '../src/shared/config/db.js';
import * as model from '../src/modules/credentials/credentials.model.js';
import * as salud from '../src/modules/integrations/salud.model.js';
import { conexionesDeGoogle } from '../src/modules/integrations/conexiones.js';
import { proyectosConGA4 } from '../src/modules/google-analytics/google-analytics.service.js';
import { proyectosConGSC } from '../src/modules/search-console/search-console.service.js';
import { _internals as googleAdsScheduler } from '../src/jobs/googleAdsTokenScheduler.js';

/**
 * PR #1195 (CRM-ISEIE#894) · revisión de molinangel, 30/12 (y segunda vuelta
 * sobre el mismo commit): cobertura contra la base real de los puntos 2, 3 y
 * 4 — toda lógica de backend. El punto 1 es solo del frontend (SettingsPage.jsx:
 * qué `project_id` manda el diálogo); su prueba está en
 * `frontend/src/__smoke__/credencialMolinangel1195.test.jsx`.
 *
 * El punto 3 ya lo cubría `mcpMoodleCredencial.test.js` para Moodle; aquí se
 * cubren las otras cinco lecturas que la revisión señaló por su nombre: Salud
 * (project_integrations no, pero `api_credentials` sí), el panel de
 * Conexiones, GA4, Search Console y el scheduler de refresco de Google Ads.
 *
 *   npx vitest run tests/credencialesMolinangel1195.test.js
 */

// `service` es un enum de Postgres (api_service): no admite un nombre
// inventado. Se usa 'brevo' (uno real) de verdad, y la base local de
// pruebas no tiene ninguna credencial global de 'brevo' hoy (comprobado
// a mano) — aun así, todo queda recortado por `project_id` o borrado al
// final, para no depender de que siga así.
const MARCA = `molinangel${Date.now().toString(36)}`;
const SERVICIO = 'brevo';
const credsCreadas = [];

// Red de seguridad por si algún `it` falla a mitad y no llega a su propia
// limpieza: todo lo de este archivo lleva `MARCA` en el nombre del proyecto
// o va en `credsCreadas`, así que esto lo barre igual.
afterAll(async () => {
  for (const id of credsCreadas) await pool.query('DELETE FROM api_credentials WHERE id = $1', [id]);
  await pool.query(`DELETE FROM api_credentials WHERE project_id IN (SELECT id FROM projects WHERE nombre LIKE $1)`, [`${MARCA}%`]);
  await pool.query(`DELETE FROM projects WHERE nombre LIKE $1`, [`${MARCA}%`]);
});

describe('punto #2 — una clave global no se duplica al "cambiarla"', () => {
  it('upsert dos veces con project_id: null actualiza la misma fila, no crea una segunda', async () => {
    const r1 = await model.upsert({ project_id: null, service: SERVICIO, entorno: 'produccion', value: 'valor-uno' });
    credsCreadas.push(r1.id);
    expect(r1.creado).toBe(true);

    // "Cambiarla": segundo upsert, mismo (project_id null, service, entorno).
    const r2 = await model.upsert({ project_id: null, service: SERVICIO, entorno: 'produccion', value: 'valor-dos' });
    expect(r2.creado).toBe(false); // antes del fix esto daba `true`: una fila nueva.
    expect(r2.id).toBe(r1.id); // y es la MISMA fila.

    const { rows } = await pool.query(
      `SELECT id FROM api_credentials WHERE service = $1 AND project_id IS NULL`,
      [SERVICIO]
    );
    expect(rows).toHaveLength(1); // antes del fix había 2.
    expect(await model.getDecryptedValue(SERVICIO, null)).toBe('valor-dos');
  });

  it('una global (project_id null) y una de campus (mismo service/entorno) no chocan entre sí', async () => {
    const { rows: [p] } = await pool.query(
      `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id`,
      [`${MARCA} campus`, `${MARCA.toLowerCase()}-campus`]
    );
    const proyecto = p.id;

    const campus = await model.upsert({ project_id: proyecto, service: SERVICIO, entorno: 'produccion', value: 'valor-campus' });
    credsCreadas.push(campus.id);

    const { rows } = await pool.query(
      `SELECT project_id FROM api_credentials WHERE service = $1 AND entorno = 'produccion'`,
      [SERVICIO]
    );
    expect(rows).toHaveLength(2); // la global del test anterior + esta de campus.
  });
});

describe('punto #4 — fuera de producción, se prefiere la clave de pruebas si existe', () => {
  // Cada caso en su propio proyecto desechable: `service` es el mismo enum
  // ('brevo') que el de arriba, así que aislar por project_id evita chocar
  // con la fila global del punto #2.
  const proyectosP4 = [];
  afterAll(async () => {
    if (!proyectosP4.length) return;
    await pool.query('DELETE FROM api_credentials WHERE project_id = ANY($1::int[])', [proyectosP4]);
    await pool.query('DELETE FROM projects WHERE id = ANY($1::int[])', [proyectosP4]);
  });
  async function proyectoNuevo(sufijo) {
    const { rows: [p] } = await pool.query(
      `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id`,
      [`${MARCA} ${sufijo}`, `${MARCA.toLowerCase()}-${sufijo}`]
    );
    proyectosP4.push(p.id);
    return p.id;
  }

  it('con las dos guardadas, getDecryptedValue sin soloProduccion devuelve la de pruebas', async () => {
    const p = await proyectoNuevo('p4a');
    await model.upsert({ project_id: p, service: SERVICIO, entorno: 'produccion', value: 'clave-produccion' });
    await model.upsert({ project_id: p, service: SERVICIO, entorno: 'pruebas', value: 'clave-pruebas' });

    // NODE_ENV en los tests no es 'production', así que exigirProduccion es
    // false salvo que se pida soloProduccion — aquí no se pide.
    // Antes del fix esto devolvía 'clave-produccion': la de pruebas nunca se usaba.
    expect(await model.getDecryptedValue(SERVICIO, p)).toBe('clave-pruebas');
  });

  it('con soloProduccion: true, siempre devuelve la de producción aunque haya las dos', async () => {
    const p = await proyectoNuevo('p4c');
    await model.upsert({ project_id: p, service: SERVICIO, entorno: 'produccion', value: 'clave-produccion' });
    await model.upsert({ project_id: p, service: SERVICIO, entorno: 'pruebas', value: 'clave-pruebas' });
    expect(await model.getDecryptedValue(SERVICIO, p, { soloProduccion: true })).toBe('clave-produccion');
  });

  it('si solo hay una de producción (sin la de pruebas), esa es la que devuelve', async () => {
    const p = await proyectoNuevo('p4b');
    await model.upsert({ project_id: p, service: SERVICIO, entorno: 'produccion', value: 'unica-produccion' });
    expect(await model.getDecryptedValue(SERVICIO, p)).toBe('unica-produccion');
  });
});

describe('punto #3 — las lecturas filtran por la columna entorno real, no por metadata', () => {
  // Un solo proyecto para las cuatro pruebas: cada una usa su propio
  // `service` (brevo/google_analytics/gsc/google_ads), así que no chocan
  // entre sí aunque compartan project_id. Se crea perezosamente la primera
  // vez que se pide (`proyectoP3`); la limpieza general del archivo (por
  // `nombre LIKE MARCA%`) se encarga de borrarlo al final, sin afterAll propio.
  let p3;

  async function proyectoP3() {
    if (p3) return p3;
    const { rows: [p] } = await pool.query(
      `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id`,
      [`${MARCA} punto3`, `${MARCA.toLowerCase()}-punto3`]
    );
    p3 = p.id;
    return p3;
  }

  it('salud.model.credenciales(): la de pruebas no cuenta, la de producción sí', async () => {
    const p = await proyectoP3();
    await model.upsert({ project_id: p, service: 'brevo', entorno: 'pruebas', value: 'brevo-pruebas' });
    let filas = await salud.credenciales([p]);
    expect(filas.find((f) => f.project_id === p)).toBeUndefined(); // antes del fix: sí aparecía (metadata nunca decía 'pruebas').

    await model.upsert({ project_id: p, service: 'brevo', entorno: 'produccion', value: 'brevo-produccion' });
    filas = await salud.credenciales([p]);
    expect(filas.find((f) => f.project_id === p)).toBeTruthy();
  });

  it('conexiones.conexionesDeGoogle() y google-analytics.proyectosConGA4(): igual, con un google_analytics', async () => {
    const p = await proyectoP3();
    await model.upsert({ project_id: p, service: 'google_analytics', entorno: 'pruebas', value: 'ga4-pruebas' });
    let google = await conexionesDeGoogle([p]);
    let ga4 = await proyectosConGA4();
    expect(google.find((g) => g.project_id === p)).toBeUndefined();
    expect(ga4.find((r) => r.project_id === p)).toBeUndefined();

    await model.upsert({ project_id: p, service: 'google_analytics', entorno: 'produccion', value: 'ga4-produccion' });
    google = await conexionesDeGoogle([p]);
    ga4 = await proyectosConGA4();
    expect(google.find((g) => g.project_id === p)).toBeTruthy();
    expect(ga4.find((r) => r.project_id === p)).toBeTruthy();
  });

  it('search-console.proyectosConGSC(): igual, con un gsc', async () => {
    const p = await proyectoP3();
    await model.upsert({ project_id: p, service: 'gsc', entorno: 'pruebas', value: 'gsc-pruebas' });
    let gsc = await proyectosConGSC();
    expect(gsc.find((r) => r.project_id === p)).toBeUndefined();

    await model.upsert({ project_id: p, service: 'gsc', entorno: 'produccion', value: 'gsc-produccion' });
    gsc = await proyectosConGSC();
    expect(gsc.find((r) => r.project_id === p)).toBeTruthy();
  });

  it('googleAdsTokenScheduler.loadActiveGoogleCreds(): igual, con un google_ads', async () => {
    const p = await proyectoP3();
    await model.upsert({ project_id: p, service: 'google_ads', entorno: 'pruebas', value: 'ads-pruebas' });
    let activas = await googleAdsScheduler.loadActiveGoogleCreds();
    expect(activas.find((r) => r.project_id === p)).toBeUndefined();

    await model.upsert({ project_id: p, service: 'google_ads', entorno: 'produccion', value: 'ads-produccion' });
    activas = await googleAdsScheduler.loadActiveGoogleCreds();
    expect(activas.find((r) => r.project_id === p)).toBeTruthy();
  });
});

describe('punto #5 — la limpieza de duplicados de la migración no borra la fila activa (revisión de molinangel, 31/12)', () => {
  it('si el duplicado nuevo (id mayor) quedó desactivado y el viejo (id menor) sigue activo, la limpieza borra el desactivado, no el activo', async () => {
    const { rows: [p] } = await pool.query(
      `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id`,
      [`${MARCA} p5`, `${MARCA.toLowerCase()}-p5`]
    );

    const vieja = await model.upsert({ project_id: p.id, service: SERVICIO, entorno: 'produccion', value: 'activa-de-verdad' });
    credsCreadas.push(vieja.id);

    // Para simular la base de antes de la 420 (sin el índice único, donde el
    // bug sí podía crear esta segunda fila): se quita el índice un momento.
    await pool.query('DROP INDEX IF EXISTS uq_ac_entorno_coalesce');

    // El duplicado que creaba el bug (antes de la 384/420, un segundo INSERT
    // en vez de un UPDATE): misma fila, pero con su propio id, mayor.
    const { rows: [dup] } = await pool.query(
      `INSERT INTO api_credentials (project_id, service, entorno, encrypted_value, iv, auth_tag)
       SELECT project_id, service, entorno, encrypted_value, iv, auth_tag FROM api_credentials WHERE id = $1
       RETURNING id`,
      [vieja.id]
    );
    credsCreadas.push(dup.id);

    // El usuario, sin saber que eran duplicados del bug, le da "Quitar" al
    // más nuevo pensando que es la basura — la vieja (de menor id) sigue
    // siendo la que de verdad usa el sistema.
    await model.remove(dup.id);

    const sqlMigracion420 = fs.readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations', '420_claves_entorno_coalesce_unico.sql'),
      'utf8'
    );
    await pool.query(sqlMigracion420);

    const { rows } = await pool.query(
      `SELECT id, active FROM api_credentials WHERE id = ANY($1::int[])`,
      [[vieja.id, dup.id]]
    );
    expect(rows).toHaveLength(1); // antes del fix, esto borraba la vieja (activa) y dejaba la desactivada.
    expect(rows[0].id).toBe(vieja.id);
    expect(rows[0].active).toBe(true);
  });
});
