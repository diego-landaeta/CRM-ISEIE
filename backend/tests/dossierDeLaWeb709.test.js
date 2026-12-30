import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import { dossierDeLaWeb } from '../src/modules/dossiers/dossier-web.js';
import { avisoDeImportacion, ejecutarImportacion, importarLasDelDia } from '../src/modules/woocommerce/catalogo-webs.js';
import pool from '../src/shared/config/db.js';

// #709 · Sin PDF subido, el dossier es el que genera la web; y las webs de otros
// países se importan solas cada día sin vaciar el catálogo si la web viene a medias.
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const marca = `d709${Date.now().toString(36)}`;
const WEB = `https://fr.${marca}.test`;

describe('dossierDeLaWeb', () => {
  afterEach(() => { delete process.env.DOSSIER_WEB_HOSTS; });
  it('añade folleto=pdf en las tres webs que lo generan', () => {
    expect(dossierDeLaWeb('https://iseie.com/medicina/master-x/')).toBe('https://iseie.com/medicina/master-x/?folleto=pdf');
    expect(dossierDeLaWeb('https://fr.iseie.com/droit/cours-y/?a=1#z')).toBe('https://fr.iseie.com/droit/cours-y/?a=1&folleto=pdf');
    expect(dossierDeLaWeb('https://ie.iseie.com/law/z/')).toContain('folleto=pdf');
  });
  it('nada si no hay enlace, es la portada o es de otra web', () => {
    for (const u of [null, '', 'no es un enlace', 'https://iseie.com/', 'http://iseie.com/x/', 'https://otra.com/x/', 'https://iseie.com.otra.com/x/']) {
      expect(dossierDeLaWeb(u)).toBeNull();
    }
  });
  it('se puede añadir otra web por configuración', () => {
    process.env.DOSSIER_WEB_HOSTS = 'otra.com';
    expect(dossierDeLaWeb('https://otra.com/x/')).toBe('https://otra.com/x/?folleto=pdf');
  });
});

describe('avisoDeImportacion', () => {
  it('nada que avisar, null; si no, lo que hay que mirar', () => {
    expect(avisoDeImportacion({})).toBeNull();
    expect(avisoDeImportacion({ fallidos: 1, sinPrecio: 3, precioAlto: 2 })).toBe('1 producto(s) sin guardar · 3 sin precio · 2 por encima de 6.000');
  });
});

describe('la importación de cada día', () => {
  let P; let web;
  const item = (i, price = '900') => ({ id: i, name: `Cours ${marca} ${i}`, permalink: `${WEB}/c/${i}/`, prices: { price, currency_code: 'EUR', currency_minor_unit: 0 } });
  const devuelve = (items) => async () => ({ ok: true, json: async () => items, headers: { get: () => '1' } });
  const activos = async () => (await q('SELECT COUNT(*)::int n FROM products WHERE catalogo_web_id=$1 AND active', [web.id]))[0].n;
  const estado = async () => (await q('SELECT * FROM catalogo_webs WHERE id=$1', [web.id]))[0];

  beforeAll(async () => {
    [{ id: P }] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $1, $1) RETURNING id', [marca]);
    [web] = await q("INSERT INTO catalogo_webs (project_id, store_url, host, pais) VALUES ($1, $2, $3, 'FR') RETURNING *", [P, WEB, `fr.${marca}.test`]);
    await ejecutarImportacion(web, { fetchFn: devuelve(Array.from({ length: 10 }, (_, i) => item(i + 1))) });
  });
  afterAll(async () => {
    await q('DELETE FROM products WHERE project_id=$1', [P]);
    await q('DELETE FROM catalogo_webs WHERE project_id=$1', [P]);
    await q('DELETE FROM projects WHERE id=$1', [P]);
  });

  it('si la web viene a medias no retira nada, y lo dice', async () => {
    expect(await activos()).toBe(10);
    await ejecutarImportacion(web, { fetchFn: devuelve([item(1), item(2)]), automatica: true });
    expect(await activos()).toBe(10);
    expect((await estado()).ultimo_error).toMatch(/no se ha retirado ninguno/);
  });
  it('si falta uno, lo retira; y avisa de los precios raros', async () => {
    const lista = Array.from({ length: 9 }, (_, i) => item(i + 1));
    lista[0] = item(1, '85215'); lista[1] = item(2, '0');
    await ejecutarImportacion(web, { fetchFn: devuelve(lista), automatica: true });
    expect(await activos()).toBe(9);
    expect((await estado()).ultimo_error).toBe('1 sin precio · 1 por encima de 6.000');
  });
  it('de madrugada, y una sola vez al día', async () => {
    await q("UPDATE catalogo_webs SET ultima_importacion_at = NOW() - INTERVAL '1 day' WHERE id=$1", [web.id]);
    const fetchFn = devuelve(Array.from({ length: 9 }, (_, i) => item(i + 1)));
    expect(await importarLasDelDia({ hora: 12, fetchFn, projectId: P })).toEqual([]);
    expect(await importarLasDelDia({ hora: 4, fetchFn, projectId: P })).toHaveLength(1);
    expect(await importarLasDelDia({ hora: 4, fetchFn, projectId: P })).toHaveLength(0);
  });
});
