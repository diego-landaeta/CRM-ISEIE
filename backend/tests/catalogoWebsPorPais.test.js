import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Más de una web de catálogo por campus, cada una con su país (migración 355),
 * contra la base de verdad y con las webs simuladas (`fetch`).
 *
 * El caso: ISEIE tiene iseie.com (la principal, en español) y dos webs más,
 * ie.iseie.com (Irlanda, inglés) y fr.iseie.com (Francia, francés). Sus
 * formularios entran en el MISMO campus con el programa en su idioma.
 *
 * Lo que se defiende:
 *   · una web se da de alta con su país y se importa por la Store API pública;
 *     sus productos quedan marcados con la web y el país, con el nombre limpio;
 *     volver a importar no duplica y retira los que la web ya no tiene;
 *   · un nombre que ya tiene el campus no se pisa: sale con «(FR)»;
 *   · el prospecto de ie./fr. casa con el programa de SU catálogo: por la URL de
 *     la ficha, por el slug y por el nombre en inglés o en francés (sin mirar
 *     mayúsculas ni acentos);
 *   · el de la web principal sigue como siempre (nombre y slug en español), aunque
 *     otra web tenga un producto con el mismo slug;
 *   · cambiar el país de la web lo cambia en sus productos; quitarla los retira.
 *
 *   npx vitest run tests/catalogoWebsPorPais.test.js
 */

const { default: app } = await import('../src/app.js');
const { default: pool } = await import('../src/shared/config/db.js');
const { default: wcModulo } = await import('../src/modules/woocommerce/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { mapearProducto, normalizarWeb } = await import('../src/modules/woocommerce/catalogo-webs.js');
const { direccionComparable } = await import('../src/modules/leads/programa.js');

const wcApp = express();
wcApp.use(express.json());
wcApp.use(wcModulo.prefix, wcModulo.router);
wcApp.use(errorHandler);
const wc = supertest(wcApp);
const crm = supertest(app);

const MARCA = `catpais${Date.now().toString(36)}`;
const DOMINIO = `${MARCA}.test`;          // la «iseie.com» de la prueba
const CORREO = `@${MARCA}-leads.test`;
const WEB_IE = `https://ie.${DOMINIO}`;
const WEB_FR = `https://fr.${DOMINIO}`;
let P; let API_KEY; let SUPER; let auth;
let WEB_IE_ID; let WEB_FR_ID;
const ES = {};                             // productos de la web principal
let n = 0;

const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);

/** Un producto de la Store API de WooCommerce, como lo devuelve de verdad. */
const item = (id, name, permalink, price = '1980', extra = {}) => ({
  id, name, slug: permalink.split('/').filter(Boolean).pop(), permalink, sku: '',
  short_description: '', description: `<p>${name} <strong>ISEIE</strong></p>`,
  prices: { price, regular_price: price, currency_code: 'EUR', currency_minor_unit: 0 },
  images: [{ id: 1, src: `${permalink}imagen.webp` }],
  ...extra,
});

const CATALOGO_IE = [
  item(56085, 'Diploma in Dermocosmetics', `${WEB_IE}/pharmacy/pharmacy-diplomas/diploma-in-dermocosmetics/`),
  item(56090, 'Digital Law and Artificial Intelligence Course', `${WEB_IE}/law/law-courses/digital-law-ai-course/`, '960'),
  item(56091, 'Master&#8217;s in Digital Law', `${WEB_IE}/law/law-masters/masters-in-digital-law/`, '4200'),
  // Mismo slug que un programa de la web principal: el de ie. solo gana a los de ie.
  item(56092, 'Executive Coaching', `${WEB_IE}/business/coaching-ejecutivo/`, '1500'),
];

/** Las webs simuladas: cada dirección devuelve su catálogo, en páginas de 100. */
function websDevuelven(catalogos) {
  const pedidas = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    pedidas.push(String(url));
    const u = new URL(url);
    const todo = catalogos[`${u.protocol}//${u.hostname}`];
    if (!todo) return { ok: false, status: 404, headers: new Headers(), json: async () => ({}) };
    const pagina = Number(u.searchParams.get('page'));
    const porPagina = Number(u.searchParams.get('per_page'));
    const trozo = todo.slice((pagina - 1) * porPagina, pagina * porPagina);
    const headers = new Headers({ 'x-wp-total': String(todo.length), 'x-wp-totalpages': String(Math.ceil(todo.length / porPagina) || 1) });
    return { ok: true, status: 200, headers, json: async () => trozo };
  }));
  return pedidas;
}

async function importar(webId) {
  const r = await wc.post(`/api/woocommerce/webs-catalogo/${webId}/importar?projectId=${P}`).set(auth).send({});
  expect(r.status, JSON.stringify(r.body)).toBe(202);
  await vi.waitFor(async () => {
    const [w] = await q('SELECT ultimo_estado FROM catalogo_webs WHERE id = $1', [webId]);
    expect(w.ultimo_estado).not.toBe('importando');
  }, { timeout: 10_000, interval: 100 });
  return (await q('SELECT * FROM catalogo_webs WHERE id = $1', [webId]))[0];
}

/** Alta de un prospecto por el webhook del CRM; devuelve su producto. */
async function entra(datos) {
  n += 1;
  const res = await crm.post(`/api/leads/webhooks/${MARCA}`).set('X-API-Key', API_KEY).send({
    nombre: `Prospecto ${n}`, email: `p${n}-${Date.now()}${CORREO}`, telefono: `+35380000${String(1000 + n)}`, ...datos,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const [l] = await q('SELECT producto_interes_id, pais_origen FROM leads WHERE id = $1', [res.body.data.lead_id]);
  return l;
}

const productoDe = async (webId, externoId) =>
  (await q('SELECT * FROM products WHERE catalogo_web_id = $1 AND catalogo_externo_id = $2', [webId, externoId]))[0];

beforeAll(async () => {
  const [p] = await q(
    `INSERT INTO projects (nombre, slug, webhook_api_key, paises_por_subdominio)
     VALUES ($1, $1, $2, $3) RETURNING id, webhook_api_key`,
    [MARCA, `${MARCA}-key`, JSON.stringify({ ie: 'IE', fr: 'FR' })]);
  P = p.id; API_KEY = p.webhook_api_key;
  const [u] = await q(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ('Prueba catálogo por país', $1, 'x', 'superadmin') RETURNING id`,
    [`super${CORREO}`]);
  SUPER = u.id;
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [SUPER, P]);
  auth = { Authorization: `Bearer ${jwt.sign({ userId: SUPER, role: 'superadmin' }, process.env.JWT_SECRET, { expiresIn: '10m' })}` };
  // El catálogo de la web principal, en español y sin país.
  const alta = async (k, nombre, url) => {
    ES[k] = (await q('INSERT INTO products (project_id, nombre, precio, url_info) VALUES ($1, $2, 1000, $3) RETURNING id', [P, nombre, url]))[0].id;
  };
  await alta('dermo', 'Diplomado en Dermocosmética', `https://${DOMINIO}/farmacia/diplomado-en-dermocosmetica/`);
  await alta('coaching', 'Coaching Ejecutivo', `https://${DOMINIO}/empresa/coaching-ejecutivo/`);
});

afterEach(() => { vi.unstubAllGlobals(); });

afterAll(async () => {
  const leads = `(SELECT id FROM leads WHERE email LIKE '%${CORREO}')`;
  for (const t of ['lead_utms', 'lead_interactions', 'lead_reminders', 'lead_status_history', 'lead_products']) {
    await pool.query(`DELETE FROM ${t} WHERE lead_id IN ${leads}`).catch(() => {});
  }
  await pool.query(`DELETE FROM leads WHERE email LIKE '%${CORREO}'`).catch(() => {});
  await pool.query('DELETE FROM products WHERE project_id = $1', [P]).catch(() => {});
  await pool.query('DELETE FROM catalogo_webs WHERE project_id = $1', [P]).catch(() => {});
  await pool.query('DELETE FROM user_projects WHERE user_id = $1', [SUPER]).catch(() => {});
  await pool.query('DELETE FROM users WHERE id = $1', [SUPER]).catch(() => {});
  await pool.query('DELETE FROM projects WHERE id = $1', [P]).catch(() => {});
  await pool.end();
});

describe('las piezas sueltas', () => {
  it('la dirección de la web se queda en protocolo y dominio; nada de direcciones internas', () => {
    expect(normalizarWeb('ie.iseie.com/algo/')).toEqual({ store_url: 'https://ie.iseie.com', host: 'ie.iseie.com' });
    expect(normalizarWeb('https://www.fr.iseie.com')).toEqual({ store_url: 'https://www.fr.iseie.com', host: 'fr.iseie.com' });
    for (const mala of ['http://localhost', 'https://127.0.0.1', 'https://ie.iseie.com:8080', 'ftp://ie.iseie.com', 'intranet']) {
      expect(() => normalizarWeb(mala), mala).toThrow();
    }
  });

  it('el producto de la Store API: nombre sin entidades, precio en euros, ficha y foto', () => {
    const m = mapearProducto(item(7, 'Master&#8217;s in Digital Law', 'https://ie.iseie.com/law/masters-in-digital-law/', '420000',
      { prices: { price: '420000', currency_code: 'EUR', currency_minor_unit: 2 } }));
    expect(m).toMatchObject({
      externo_id: 7, nombre: 'Master’s in Digital Law', precio: 4200, moneda: 'EUR',
      url_info: 'https://ie.iseie.com/law/masters-in-digital-law/', descripcion: 'Master’s in Digital Law ISEIE',
    });
  });

  it('direcciones comparables: sin protocolo, www, consulta ni barra final', () => {
    expect(direccionComparable('https://www.IE.iseie.com/Pharmacy/diploma/?utm_source=fb'))
      .toBe('ie.iseie.com/pharmacy/diploma');
  });
});

describe('dar de alta una web con su país e importarla', () => {
  it('se da de alta desde la pantalla (dirección + país) y no se repite', async () => {
    const r = await wc.post(`/api/woocommerce/webs-catalogo?projectId=${P}`).set(auth)
      .send({ store_url: `${WEB_IE}/`, pais: 'ie', nombre: 'ISEIE Irlanda' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ store_url: WEB_IE, host: `ie.${DOMINIO}`, pais: 'IE' });
    WEB_IE_ID = r.body.data.id;

    const otra = await wc.post(`/api/woocommerce/webs-catalogo?projectId=${P}`).set(auth).send({ store_url: WEB_IE, pais: 'IE' });
    expect(otra.status).toBe(409);
    const mal = await wc.post(`/api/woocommerce/webs-catalogo?projectId=${P}`).set(auth).send({ store_url: WEB_FR, pais: 'Francia' });
    expect(mal.status).toBe(400);
  });

  it('la importación trae su catálogo marcado con la web y el país', async () => {
    const pedidas = websDevuelven({ [WEB_IE]: CATALOGO_IE });
    const w = await importar(WEB_IE_ID);
    expect(w).toMatchObject({ ultimo_estado: 'ok', total_leidos: 4, total_creados: 4, total_actualizados: 0 });
    expect(pedidas[0]).toBe(`${WEB_IE}/wp-json/wc/store/v1/products?per_page=100&page=1`);

    const dermo = await productoDe(WEB_IE_ID, 56085);
    expect(dermo).toMatchObject({
      project_id: P, nombre: 'Diploma in Dermocosmetics', pais_catalogo: 'IE', source_type: 'web_pais', active: true,
      url_info: `${WEB_IE}/pharmacy/pharmacy-diplomas/diploma-in-dermocosmetics/`,
    });
    expect(Number(dermo.precio)).toBe(1980);
    expect((await productoDe(WEB_IE_ID, 56091)).nombre).toBe('Master’s in Digital Law');

    // Los de la web principal, intactos.
    const es = await q('SELECT nombre, pais_catalogo, catalogo_web_id FROM products WHERE id = ANY($1::int[]) ORDER BY id', [[ES.dermo, ES.coaching]]);
    expect(es.every((p) => p.pais_catalogo === null && p.catalogo_web_id === null)).toBe(true);
  });

  it('el listado del Catálogo los trae con su país (la etiqueta «IE»)', async () => {
    const r = await crm.get(`/api/products?projectId=${P}`).set(auth);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const dermoIe = r.body.data.find((p) => p.nombre === 'Diploma in Dermocosmetics');
    expect(dermoIe.pais_catalogo).toBe('IE');
    expect(r.body.data.find((p) => p.id === ES.dermo).pais_catalogo).toBeNull();
  });

  it('una web con más de 100 programas se lee página a página; un nombre que ya está sale con «(FR)»', async () => {
    const r = await wc.post(`/api/woocommerce/webs-catalogo?projectId=${P}`).set(auth).send({ store_url: WEB_FR, pais: 'FR' });
    WEB_FR_ID = r.body.data.id;
    const relleno = Array.from({ length: 99 }, (_, i) =>
      item(70000 + i, `Programme ${i}`, `${WEB_FR}/divers/programme-${i}/`, '500'));
    const catalogo = [
      item(60001, 'Diplôme en Contrats Internationaux', `${WEB_FR}/droit/diplomes-droit/diplome-en-contrats-internationaux/`, '1620'),
      ...relleno,
      item(60002, 'Coaching Ejecutivo', `${WEB_FR}/commerce/coaching-executif/`, '1500'),
    ];
    const pedidas = websDevuelven({ [WEB_FR]: catalogo });
    const w = await importar(WEB_FR_ID);
    expect(w).toMatchObject({ ultimo_estado: 'ok', total_leidos: 101, total_creados: 101 });
    expect(pedidas).toHaveLength(2);
    expect((await productoDe(WEB_FR_ID, 60002)).nombre).toBe('Coaching Ejecutivo (FR)');
    // El de la web principal no se ha tocado.
    expect((await q('SELECT nombre, active FROM products WHERE id = $1', [ES.coaching]))[0]).toEqual({ nombre: 'Coaching Ejecutivo', active: true });
  });

  it('volver a importar no duplica: actualiza y retira lo que la web ya no tiene', async () => {
    // Sin el Máster (56091) y con otro precio para el Diploma (56085).
    const sinElMaster = CATALOGO_IE.filter((x) => x.id !== 56091)
      .map((x) => (x.id === 56085 ? { ...x, prices: { ...x.prices, price: '2100' } } : x));
    websDevuelven({ [WEB_IE]: sinElMaster });
    const w = await importar(WEB_IE_ID);
    expect(w).toMatchObject({ ultimo_estado: 'ok', total_leidos: 3, total_creados: 0, total_actualizados: 3, total_retirados: 1 });
    const [{ total }] = await q('SELECT COUNT(*)::int AS total FROM products WHERE catalogo_web_id = $1', [WEB_IE_ID]);
    expect(total).toBe(4);
    expect(Number((await productoDe(WEB_IE_ID, 56085)).precio)).toBe(2100);
    expect((await productoDe(WEB_IE_ID, 56091)).active).toBe(false);
    // Vuelve el Máster para lo que sigue.
    websDevuelven({ [WEB_IE]: CATALOGO_IE });
    await importar(WEB_IE_ID);
    expect((await productoDe(WEB_IE_ID, 56091)).active).toBe(true);
  });

  it('si la web no responde, la importación queda en error y no retira nada', async () => {
    websDevuelven({});
    const w = await importar(WEB_IE_ID);
    expect(w.ultimo_estado).toBe('error');
    expect(w.ultimo_error).toMatch(/Store API/);
    const [{ activos }] = await q('SELECT COUNT(*)::int AS activos FROM products WHERE catalogo_web_id = $1 AND active', [WEB_IE_ID]);
    expect(activos).toBe(4);
  });

  it('la pantalla ve cada web con sus programas y el país que le da «País por subdominio»', async () => {
    const r = await wc.get(`/api/woocommerce/webs-catalogo?projectId=${P}`).set(auth);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const ie = r.body.data.webs.find((w) => w.id === WEB_IE_ID);
    expect(ie).toMatchObject({ pais: 'IE', productos: 4, pais_por_subdominio: 'IE' });
  });
});

describe('el programa del prospecto que entra por ie./fr.', () => {
  it('por la URL de la ficha del programa (con sus utm) → el de ie., y con su país de entrada', async () => {
    const l = await entra({
      landing_url: `${WEB_IE}/pharmacy/pharmacy-diplomas/diploma-in-dermocosmetics/?utm_source=fb&utm_medium=paid`,
      producto_interes: 'Algo que no casa',
    });
    expect(l.producto_interes_id).toBe((await productoDe(WEB_IE_ID, 56085)).id);
    expect(l.pais_origen).toBe('IE');
  });

  it('por el nombre en inglés, desde una página que no es la ficha', async () => {
    const l = await entra({ landing_url: `${WEB_IE}/contact/`, producto_interes: 'Digital Law and Artificial Intelligence Course' });
    expect(l.producto_interes_id).toBe((await productoDe(WEB_IE_ID, 56090)).id);
  });

  it('por el nombre en francés, sin mirar mayúsculas, acentos ni espacios de más', async () => {
    const l = await entra({ landing_url: `${WEB_FR}/`, producto_interes: '  diplome en  contrats internationaux ' });
    expect(l.producto_interes_id).toBe((await productoDe(WEB_FR_ID, 60001)).id);
    expect(l.pais_origen).toBe('FR');
  });

  it('el nombre con la comilla de WordPress también casa', async () => {
    const l = await entra({ landing_url: `${WEB_IE}/`, producto_interes: "Master's in Digital Law" });
    expect(l.producto_interes_id).toBe((await productoDe(WEB_IE_ID, 56091)).id);
  });

  it('mismo slug en ie. y en la principal: desde ie. gana el de ie.', async () => {
    const l = await entra({ landing_url: `${WEB_IE}/otra-ruta/coaching-ejecutivo/` });
    expect(l.producto_interes_id).toBe((await productoDe(WEB_IE_ID, 56092)).id);
  });

  it('si en su catálogo no está, sigue buscando en el general (como siempre)', async () => {
    const l = await entra({ landing_url: `${WEB_IE}/contact/`, producto_interes: 'Diplomado en Dermocosmética' });
    expect(l.producto_interes_id).toBe(ES.dermo);
  });
});

describe('lo de la web principal sigue igual', () => {
  it('por el slug de su página → el programa en español', async () => {
    const l = await entra({ landing_url: `https://${DOMINIO}/empresa/coaching-ejecutivo/` });
    expect(l.producto_interes_id).toBe(ES.coaching);
    expect(l.pais_origen).toBeNull();
  });

  it('por el nombre en español → el programa en español', async () => {
    const l = await entra({ landing_url: `https://${DOMINIO}/`, producto_interes: 'Diplomado en Dermocosmética' });
    expect(l.producto_interes_id).toBe(ES.dermo);
  });

  it('sin dirección y con un nombre que también está en fr. con «(FR)» → el de la principal', async () => {
    const l = await entra({ producto_interes: 'Coaching Ejecutivo' });
    expect(l.producto_interes_id).toBe(ES.coaching);
  });
});

describe('cambiar o quitar una web', () => {
  it('cambiar su país lo cambia en sus productos', async () => {
    const r = await wc.patch(`/api/woocommerce/webs-catalogo/${WEB_FR_ID}?projectId=${P}`).set(auth).send({ pais: 'BE' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const [{ paises }] = await q('SELECT array_agg(DISTINCT pais_catalogo) AS paises FROM products WHERE catalogo_web_id = $1', [WEB_FR_ID]);
    expect(paises).toEqual(['BE']);
  });

  it('quitarla retira sus productos (no los borra)', async () => {
    const r = await wc.delete(`/api/woocommerce/webs-catalogo/${WEB_FR_ID}?projectId=${P}`).set(auth);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.retirados).toBe(101);
    const [{ activos, total }] = await q(
      `SELECT COUNT(*) FILTER (WHERE active)::int AS activos, COUNT(*)::int AS total
         FROM products WHERE project_id = $1 AND pais_catalogo = 'BE'`, [P]);
    expect(activos).toBe(0);
    expect(total).toBe(101);
  });

  it('otra persona sin el campus no ve ni toca sus webs', async () => {
    const [g] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ('Gestora ajena', $1, 'x', 'admin') RETURNING id`, [`ajena${CORREO}`]);
    try {
      const ajena = { Authorization: `Bearer ${jwt.sign({ userId: g.id, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '10m' })}` };
      const r = await wc.get(`/api/woocommerce/webs-catalogo?projectId=${P}`).set(ajena);
      expect(r.status).toBe(403);
    } finally {
      await q('DELETE FROM users WHERE id = $1', [g.id]);
    }
  });
});
