import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from '../src/shared/config/db.js';
import * as R from '../src/modules/reports/report.model.js';
import * as S from '../src/modules/sales/sales.service.js';
import * as A from '../src/modules/accounting/accounting.model.js';
import * as G from '../src/modules/sales/sales.goals.js';
import * as C from '../src/modules/conversions/conversion.model.js';
import { pesoDeLaGestora, esDeLaGestora, parteDeLaGestora } from '../src/modules/conversions/parteDeGestora.js';

/**
 * LA PARTE DE CADA GESTORA, UNA SOLA VEZ (CRM-ISEIE#875 (gemela de CRM#1257)).
 *
 * Una venta atendida entre dos gestoras vale media para cada una. El peso estaba
 * escrito a mano en una veintena de consultas y cada informe que se olvidaba
 * sumaba la compartida entera a las dos (QA de #1182 y de #1225). Ahora vive en
 * `conversions/parteDeGestora.js`, y esta prueba hace de red:
 *
 *   1. RECORRE todos los informes y pantallas que aceptan una gestora, con la
 *      misma base (dos gestoras, dos ventas enteras y tres compartidas), y
 *      comprueba que TODOS dan la misma cifra: la suya, y que la suma de las
 *      dos es la venta entera.
 *   2. Comprueba que no queda ningun informe con la funcion exportada sin
 *      registrar aqui: uno nuevo que acepte `asesoraId`/`responsableId` falla
 *      hasta que se anade a la lista (o se excluye con su razon).
 *   3. Comprueba que ninguna consulta vuelve a escribir el peso a mano.
 *
 * Contra la base real: el reparto es SQL, y un mock del SQL no prueba el SQL.
 */

const MARCA = `PCG${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], leads: [], ventas: [] };
let PROYECTO; let ANA; let BERTA;

// Fechas relativas a hoy: el «Evolucion de ingresos» de Reportes mira los ultimos
// 12 meses, y una fecha fija dejaria la prueba en rojo dentro de un año.
const dia = (atras) => new Date(Date.now() - atras * 86400000).toISOString().slice(0, 10);
const DESDE = dia(30); const HASTA = dia(0);

// Lo que hay: Ana 1000 y Berta 500 enteras; tres compartidas (1200, 400 y 600
// con solo 300 cobrados, para el «por cobrar»).
//   vendido   Ana 1000+600+200+300 = 2100   Berta 500+600+200+300 = 1600   todas 3700
//   cobrado   Ana 1000+600+200+150 = 1950   Berta 500+600+200+150 = 1450   todas 3400
//   pendiente Ana 150                       Berta 150                      todas 300
const ESPERADO = {
  vendido: { ana: 2100, berta: 1600, todas: 3700 },
  cobrado: { ana: 1950, berta: 1450, todas: 3400 },
  pendiente: { ana: 150, berta: 150, todas: 300 },
};

async function venta(nombre, gestora, importe, cobrado, atras, reparto = null) {
  const l = await one(`INSERT INTO leads (project_id, nombre, email, telefono, responsable_id, status, fecha_solicitud)
                       VALUES ($1, $2, $3, '+34600000000', $4, 'convertido', $5) RETURNING id`,
    [PROYECTO, `${MARCA} ${nombre}`, `${nombre}@${MARCA.toLowerCase()}.test`, gestora, dia(atras + 1)]);
  ids.leads.push(l.id);
  const c = await one(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion, vendedora_id)
                       VALUES ($1, $2, 'Curso', $3, $4, $5, $6) RETURNING id`, [l.id, PROYECTO, importe, cobrado, dia(atras), gestora]);
  ids.ventas.push(c.id);
  await q(`INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, $2, $3, 'tarjeta')`, [c.id, cobrado, dia(atras)]);
  // Una factura por venta, por el total: es lo que lee «Facturado».
  await q(`INSERT INTO invoices (project_id, conversion_id, lead_id, ano, numero, codigo, fecha_emision, cliente_nombre, cliente_nif,
                                 cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais, items, base_imponible, total, estado, tipo)
           VALUES ($1, $2, $3, 2026, $4, $5, $6, 'Cliente', 'X1', 'Calle', 'Ciudad', '28000', 'España', '[]'::jsonb, $7, $7, 'emitida', 'normal')`,
    [PROYECTO, c.id, l.id, 900000 + c.id, `${MARCA}-${c.id}`, dia(atras), importe]);
  if (reparto) {
    await q(`INSERT INTO conversion_vendedoras (conversion_id, user_id, porcentaje) VALUES ($1, $2, 50), ($1, $3, 50)`,
      [c.id, reparto[0], reparto[1]]);
  }
  return c.id;
}

beforeAll(async () => {
  PROYECTO = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, `${MARCA.toLowerCase()}`, `${MARCA}-k`])).id;
  const gestora = async (n) => {
    const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`]);
    ids.users.push(u.id);
    await q(`INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, TRUE)`, [u.id, PROYECTO]).catch(() => {});
    return u.id;
  };
  ANA = await gestora('ana'); BERTA = await gestora('berta');
  await venta('uno', ANA, 1000, 1000, 10);
  await venta('dos', BERTA, 500, 500, 9);
  await venta('tres', ANA, 1200, 1200, 8, [ANA, BERTA]);
  await venta('cuatro', ANA, 400, 400, 7, [ANA, BERTA]);
  await venta('cinco', BERTA, 600, 300, 6, [ANA, BERTA]);
}, 60000);

afterAll(async () => {
  await q('DELETE FROM invoices WHERE conversion_id = ANY($1::int[])', [ids.ventas]);
  await q('DELETE FROM conversion_vendedoras WHERE conversion_id = ANY($1::int[])', [ids.ventas]);
  await q('DELETE FROM conversion_payments WHERE conversion_id = ANY($1::int[])', [ids.ventas]);
  await q('DELETE FROM matriculas WHERE conversion_id = ANY($1::int[])', [ids.ventas]).catch(() => {});
  await q('DELETE FROM conversions WHERE id = ANY($1::int[])', [ids.ventas]);
  await q('DELETE FROM lead_status_history WHERE lead_id = ANY($1::int[])', [ids.leads]);
  await q('DELETE FROM leads WHERE id = ANY($1::int[])', [ids.leads]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM user_projects WHERE project_id = $1', [ids.proyecto3]).catch(() => {});
  await q('DELETE FROM projects WHERE id = $1', [ids.proyecto3]).catch(() => {});
  await q('DELETE FROM projects WHERE id = $1', [PROYECTO]);
  await pool.end();
});

const num = (v) => Number(v || 0);
const suma = (filas, f) => filas.reduce((t, r) => t + num(f(r)), 0);

// Cada entrada: de que funcion sale, que medidas da y como se leen. `quien` es
// 'ana', 'berta' o 'todas'; `id` es la gestora (undefined = sin recortar).
// Los informes que reparten por gestora (una fila cada una) devuelven la fila
// de la gestora pedida, o la suma de todas sin recortar.
const filtroR = (id) => ({ projectId: PROYECTO, from: DESDE, to: HASTA, asesoraId: id });
const filtroS = (id) => ({ projectId: PROYECTO, from: DESDE, to: HASTA, responsableId: id });
const SEGUN = (filas, clave, id, campo) => (id
  ? num(filas.find((f) => f[clave] === id)?.[campo])
  : suma(filas, (f) => f[campo]));

const INFORMES = [
  // ── Reportes ─────────────────────────────────────────────────────────────
  { nombre: 'overview', mide: ['vendido', 'cobrado', 'pendiente'], lee: async (id) => {
    const c = (await R.overview(filtroR(id))).conversions;
    return { vendido: num(c.ventas_brutas), cobrado: num(c.cobrado), pendiente: num(c.por_cobrar) };
  } },
  { nombre: 'panelReportes', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const p = await R.panelReportes(filtroR(id));
    return { vendido: p.kpis.vendido.value, cobrado: p.kpis.ingresos.value };
  } },
  { nombre: 'panelReportes (serie)', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const p = await R.panelReportes(filtroR(id));
    return { vendido: suma(p.serie, (r) => r.vendido), cobrado: suma(p.serie, (r) => r.ingresos) };
  } },
  { nombre: 'resumenMensual', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const f = await R.resumenMensual(filtroR(id));
    return { vendido: suma(f, (r) => r.ventas), cobrado: suma(f, (r) => r.cobrado) };
  } },
  { nombre: 'paisesMasVendidos', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const f = await R.paisesMasVendidos(filtroR(id));
    return { vendido: suma(f, (r) => r.vendido), cobrado: suma(f, (r) => r.cobrado) };
  } },
  { nombre: 'paisesDeEntrada', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const f = await R.paisesDeEntrada(filtroR(id));
    return { vendido: suma(f, (r) => r.vendido), cobrado: suma(f, (r) => r.cobrado) };
  } },
  { nombre: 'origenDeLosProspectos', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const f = await R.origenDeLosProspectos(filtroR(id));
    return { vendido: suma(f, (r) => r.vendido), cobrado: suma(f, (r) => r.cobrado) };
  } },
  { nombre: 'formacionesMasVendidas', mide: ['vendido'], lee: async (id) => ({
    vendido: suma(await R.formacionesMasVendidas(filtroR(id)), (r) => r.vendido),
  }) },
  { nombre: 'asesorasPorMes', mide: ['vendido', 'cobrado', 'pendiente'], lee: async (id) => {
    const f = await R.asesorasPorMes({ ...filtroR(id), agrupar: 'rango' });
    return {
      vendido: SEGUN(f, 'asesora_id', id, 'vendido'),
      cobrado: SEGUN(f, 'asesora_id', id, 'cobrado'),
      pendiente: SEGUN(f, 'asesora_id', id, 'pendiente'),
    };
  } },
  { nombre: 'ventasVendedora', mide: ['vendido', 'cobrado', 'pendiente'], lee: async (id) => {
    // Una fila por gestora del reparto, con su nombre. Con una gestora elegida
    // salen tambien las de con quien comparte: se lee solo la suya.
    const f = (await R.ventasVendedora(filtroR(id))).map((r) => ({ ...r, de: r.vendedora }));
    const nombre = id === ANA ? `${MARCA} ana` : `${MARCA} berta`;
    const fila = (campo) => (id ? num(f.find((r) => r.de === nombre)?.[campo]) : suma(f, (r) => r[campo]));
    return { vendido: fila('total'), cobrado: fila('cobrado'), pendiente: fila('pendiente') };
  } },
  // ── Ventas ───────────────────────────────────────────────────────────────
  { nombre: 'getTopProducts', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const t = (await S.getTopProducts(filtroS(id))).totales;
    return { vendido: t.facturado, cobrado: t.cobrado };
  } },
  { nombre: 'getResumenVentas', mide: ['vendido', 'cobrado', 'pendiente'], lee: async (id) => {
    const r = await S.getResumenVentas(filtroS(id));
    return { vendido: r.importe, cobrado: r.cobrado, pendiente: r.pendiente };
  } },
  { nombre: 'getDesglose', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const t = (await S.getDesglose(filtroS(id))).totales;
    return { vendido: t.vendido, cobrado: t.cobrado };
  } },
  { nombre: 'getSerieVentas', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const t = (await S.getSerieVentas(filtroS(id))).totales;
    return { vendido: t.vendido, cobrado: t.cobrado };
  } },
  { nombre: 'getVentasPorAsesora', mide: ['vendido', 'cobrado', 'pendiente'], lee: async (id) => {
    const f = await S.getVentasPorAsesora(filtroS(id));
    return {
      vendido: SEGUN(f, 'user_id', id, 'importe'),
      cobrado: SEGUN(f, 'user_id', id, 'cobrado'),
      pendiente: SEGUN(f, 'user_id', id, 'pendiente'),
    };
  } },
  { nombre: 'getVentasPorCliente', mide: ['vendido', 'cobrado', 'pendiente'], lee: async (id) => {
    const f = (await S.getVentasPorCliente(filtroS(id))).clientes;
    return { vendido: suma(f, (r) => r.importe), cobrado: suma(f, (r) => r.cobrado), pendiente: suma(f, (r) => r.pendiente) };
  } },
  { nombre: 'getFacturado', mide: ['vendido'], lee: async (id) => {
    // Cada venta lleva una factura por su total: lo facturado es lo vendido.
    const f = await S.getFacturado(filtroS(id));
    return { vendido: f.total.facturado };
  } },
  { nombre: 'getFacturado (por gestora)', mide: ['vendido'], lee: async (id) => {
    const f = (await S.getFacturado(filtroS(id))).gestoras;
    return { vendido: SEGUN(f, 'user_id', id, 'facturado') };
  } },
  // ── Contabilidad, comisiones y listado de ventas ─────────────────────────
  { nombre: 'getDashboardStats', mide: ['vendido', 'cobrado', 'pendiente'], lee: async (id) => {
    const i = (await A.getDashboardStats({ projectId: PROYECTO, from: DESDE, to: HASTA, personas: id ? [id] : null })).ingresos;
    return { vendido: i.total_facturado, cobrado: i.total_cobrado, pendiente: i.total_pendiente };
  } },
  { nombre: 'getGestoresStats', mide: ['vendido', 'cobrado'], lee: async (id) => {
    const f = (await G.getGestoresStats({ projectId: PROYECTO, from: DESDE, to: HASTA })).gestores;
    return { vendido: SEGUN(f, 'user_id', id, 'vendido'), cobrado: SEGUN(f, 'user_id', id, 'cobrado') };
  } },
];

// Funciones que aceptan una gestora y NO estan arriba, con la razon. Una nueva
// que acepte `asesoraId`/`responsableId`/`personas` y no este ni aqui ni arriba
// hace fallar la prueba «ninguna funcion se queda fuera».
const EXCLUIDAS = {
  // Sin dinero: cuentan prospectos, toques o tiempos.
  seguimientoYTiempos: 'solo prospectos y tiempos',
  tasaDeCierre: 'solo prospectos',
  detalleTasaDeCierre: 'lista de prospectos',
  prospectosReport: 'lista de prospectos',
  // Listados: una fila por venta, la venta tal cual (la descarga y el popup).
  // Cada gestora ve las suyas, la compartida en las dos; lo cubre «los listados».
  ventasReport: 'listado, una fila por venta',
  generalReport: 'listado, una fila por prospecto y venta',
  generalFacturacionReport: 'listado, una fila por prospecto y venta',
  cobrosMensuales: 'listado, una fila por cobro',
  cobrosMensualesNetos: 'listado, una fila por cobro',
  ventasPorAsesoraReport: 'listado, una fila por venta',
  ventasSinFacturaEnRango: 'aviso de ventas por facturar: la venta es la misma para las dos',
  detalleMetrica: 'popup con las filas de un numero de arriba (lo pesa con la misma funcion)',
  miPuesto: 'ranking por gestora: sale de asesorasPorMes',
  ventasSinFormacion: 'lista para arreglar el catalogo, venta a venta',
  getMyStats: 'sale de getGestoresStats',
  cuotasDelPeriodo: 'lista de cuotas por cobrar, una fila por cuota',
  filasDelPeriodo: 'lista de ventas del periodo, una fila por venta',
  listProductos: 'lista de productos',
  // Los dos que NO dan la parte, a proposito de momento (queda dicho en la PR de CRM-ISEIE#875):
  findAll: 'la lista de Ventas: cada fila es la venta entera con su etiqueta «A MEDIAS» y sus totales suman las filas',
  getReceivable: 'cobros por reclamar: va por la gestora del prospecto (leads.responsable_id), no por el reparto',
};

describe('todos los informes dan la misma cifra para cada gestora', () => {
  for (const informe of INFORMES) {
    it(informe.nombre, async () => {
      const ana = await informe.lee(ANA);
      const berta = await informe.lee(BERTA);
      const todas = await informe.lee(undefined);
      for (const medida of informe.mide) {
        const dice = `${informe.nombre} · ${medida}`;
        expect({ dice, v: Number(num(ana[medida]).toFixed(2)) }).toEqual({ dice, v: ESPERADO[medida].ana });
        expect({ dice, v: Number(num(berta[medida]).toFixed(2)) }).toEqual({ dice, v: ESPERADO[medida].berta });
        expect({ dice, v: Number(num(todas[medida]).toFixed(2)) }).toEqual({ dice, v: ESPERADO[medida].todas });
        // Lo que pedia la issue: la suma de las dos es la venta entera.
        expect({ dice, v: Number((num(ana[medida]) + num(berta[medida])).toFixed(2)) })
          .toEqual({ dice, v: Number(num(todas[medida]).toFixed(2)) });
      }
    }, 60000);
  }
});

describe('los listados enseñan la venta compartida a las dos', () => {
  // Una fila por venta o por cobro, la venta tal cual: cada gestora ve las suyas
  // y la compartida sale en las dos. Su parte en dinero la dan los informes de arriba.
  const clientes = async (lista, id, campo) => new Set((await lista(filtroR(id))).map((f) => f[campo].replace(`${MARCA} `, '')));
  for (const [nombre, lista, campo] of [
    ['ventasReport', R.ventasReport, 'cliente'],
    ['ventasPorAsesoraReport', R.ventasPorAsesoraReport, 'cliente'],
    ['cobrosMensuales', R.cobrosMensuales, 'cliente'],
  ]) {
    it(nombre, async () => {
      const a = await clientes(lista, ANA, campo);
      const b = await clientes(lista, BERTA, campo);
      expect([...a].sort()).toEqual(['cinco', 'cuatro', 'tres', 'uno']);
      expect([...b].sort()).toEqual(['cinco', 'cuatro', 'dos', 'tres']);
    });
  }
});

describe('el ayudante', () => {
  it('el peso y el filtro llevan el parametro con su ::int[]', () => {
    expect(pesoDeLaGestora('c', '$3')).toContain('ANY($3::int[])');
    expect(esDeLaGestora('', '?')).toContain('r.conversion_id = id AND');
    expect(esDeLaGestora('c', '$1', { columna: 'sp.conversion_id' })).toContain('r.conversion_id = sp.conversion_id');
  });
  it('parteDeLaGestora no toca la lista que recibe', () => {
    const lista = [1, 2];
    const r = parteDeLaGestora([ANA], 'c', lista);
    expect(lista).toEqual([1, 2]);
    expect(r.params).toEqual([1, 2, [ANA]]);
    expect(r.peso).toContain('$3');
    expect(parteDeLaGestora(null, 'c', lista)).toMatchObject({ peso: '1', existe: '', params: [1, 2] });
  });
  it('sin gestora no multiplica por nada', () => {
    expect(parteDeLaGestora([], 'c', []).peso).toBe('1');
  });
});

// ── Las dos redes ──────────────────────────────────────────────────────────
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(AQUI, '..', 'src');

function ficheros(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return ficheros(p);
    return p.endsWith('.js') ? [p] : [];
  });
}

describe('ningun informe se queda fuera ni lo hace a su manera', () => {
  it('toda funcion exportada que acepta una gestora esta en la lista o excluida con su razon', () => {
    const conocidas = new Set([
      ...INFORMES.map((i) => i.nombre.split(' ')[0]),
      'getTopProducts', 'getFacturado', 'getResumenVentas', 'getDesglose', 'getSerieVentas', 'getVentasPorAsesora',
      'getVentasPorCliente', 'getDashboardStats', 'getReceivable', 'getGestoresStats', 'findAll',
      ...Object.keys(EXCLUIDAS),
    ]);
    const sinRegistrar = [];
    for (const f of ['modules/reports/report.model.js', 'modules/sales/sales.service.js', 'modules/sales/sales.goals.js',
      'modules/accounting/accounting.model.js', 'modules/conversions/conversion.model.js']) {
      const src = fs.readFileSync(path.join(SRC, f), 'utf8');
      const re = /export\s+async\s+function\s+(\w+)\s*\(([^)]*)\)/g;
      let m;
      while ((m = re.exec(src))) {
        const [, nombre, params] = m;
        if (/\b(asesoraId|responsableId|personas)\b/.test(params) && !conocidas.has(nombre)) sinRegistrar.push(`${f}: ${nombre}`);
      }
    }
    expect(sinRegistrar).toEqual([]);
  });

  it('las funciones registradas existen (un cambio de nombre no deja la prueba mirando a nadie)', () => {
    const todo = { ...R, ...S, ...A, ...G, ...C };
    const faltan = Object.keys(EXCLUIDAS).filter((n) => typeof todo[n] !== 'function');
    expect(faltan).toEqual([]);
  });

  it('nadie escribe el peso o el filtro de la gestora a mano: se pide a parteDeGestora.js', () => {
    const quien = [];
    // `SUM(r.peso)` sobre la vista, o su filtro por venta con una lista de gestoras.
    const aMano = [
      /SELECT\s+SUM\(\s*r\.peso\s*\)\s+FROM\s+conversion_reparto/i,
      /conversion_reparto\s+\w+\s+WHERE\s+\w+\.conversion_id\s*=\s*[\w.]+\s+AND\s+\w+\.vendedora_id\s*=\s*ANY/i,
      /conversion_reparto\s+\w+\s+WHERE\s+\w+\.conversion_id\s*=\s*[\w.]+\s+AND\s+\w+\.vendedora_id\s+IS\s+NOT\s+NULL/i,
    ];
    for (const f of ficheros(SRC)) {
      if (f.endsWith('parteDeGestora.js')) continue;
      const src = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').replace(/\s+/g, ' ');
      for (const re of aMano) if (re.test(src)) quien.push(`${path.relative(SRC, f)} · ${re.source.slice(0, 40)}`);
    }
    expect(quien).toEqual([]);
  });
});

// ── Tres gestoras y una venta sin gestora ──────────────────────────────────
// Con dos gestoras la mitad es exacta. Con tres (33,33 / 33,33 / 33,34) las
// partes llevan decimales de mas y cada informe redondea a su manera: lo que se
// pide es que lo de las tres sume lo que es de las tres, y que la venta sin
// gestora no se cuele en ninguna ni se pierda en el total. Proyecto aparte, para
// no tocar las cifras de arriba.
describe('tres gestoras y una venta sin gestora', () => {
  const ids3 = { proyecto: null, gestoras: [] };
  const [PA, PB, PC] = [0, 1, 2];
  let ventaCuotas;

  async function ventaEn(nombre, gestora, importe, cobros, reparto = null) {
    const l = await one(`INSERT INTO leads (project_id, nombre, email, telefono, responsable_id, status, fecha_solicitud)
                         VALUES ($1, $2, $3, '+34600000001', $4, 'convertido', $5) RETURNING id`,
      [ids3.proyecto, `${MARCA}3 ${nombre}`, `${nombre}@${MARCA.toLowerCase()}3.test`, gestora, dia(2)]);
    ids.leads.push(l.id);
    const total = cobros.reduce((t, c) => t + c, 0);
    const c = await one(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion, vendedora_id)
                         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [l.id, ids3.proyecto, `Curso ${nombre}`, importe, total, dia(1), gestora]);
    ids.ventas.push(c.id);
    for (const [i, cobro] of cobros.entries()) {
      await q(`INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, $2, $3, 'tarjeta')`, [c.id, cobro, dia(1 - (i > 0 ? 1 : 0))]);
    }
    if (reparto) {
      await q(`INSERT INTO conversion_vendedoras (conversion_id, user_id, porcentaje) VALUES ($1, $2, 33.33), ($1, $3, 33.33), ($1, $4, 33.34)`,
        [c.id, ...reparto]);
    }
    return c.id;
  }

  beforeAll(async () => {
    ids3.proyecto = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
      [`${MARCA}3 campus`, `${MARCA.toLowerCase()}3`, `${MARCA}3-k`])).id;
    ids.proyecto3 = ids3.proyecto;
    for (const n of ['carla', 'dani', 'eva']) {
      const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
        [`${MARCA}3 ${n}`, `${n}@${MARCA.toLowerCase()}3.test`]);
      ids.users.push(u.id);
      ids3.gestoras.push(u.id);
      await q(`INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, TRUE)`, [u.id, ids3.proyecto]).catch(() => {});
    }
    const g = ids3.gestoras;
    // 100 de una vez, entre las tres: 33,33 / 33,33 / 33,34.
    await ventaEn('entre tres', g[PA], 100, [100], g);
    // 10 en tres cobros (3,33 + 3,33 + 3,34): sus partes (3,333 / 3,333 / 3,334) no son centimos.
    ventaCuotas = await ventaEn('entre tres en cuotas', g[PB], 10, [3.33, 3.33, 3.34], g);
    // Una venta que no es de nadie: ni vendedora ni responsable del prospecto.
    await ventaEn('sin gestora', null, 250, [250]);
  }, 60000);

  const f3 = (id) => ({ projectId: ids3.proyecto, from: DESDE, to: HASTA, asesoraId: id });
  const redondea = (v) => Number(num(v).toFixed(2));
  // Cada informe da para una gestora la cifra que le toca, sin redondear antes de sumar.
  const MEDIDAS = [
    ['overview', async (id) => { const c = (await R.overview(f3(id))).conversions; return { vendido: c.ventas_brutas, cobrado: c.cobrado }; }],
    ['resumenMensual', async (id) => { const f = await R.resumenMensual(f3(id)); return { vendido: suma(f, (r) => r.ventas), cobrado: suma(f, (r) => r.cobrado) }; }],
    ['panelReportes', async (id) => { const p = await R.panelReportes(f3(id)); return { vendido: p.kpis.vendido.value, cobrado: p.kpis.ingresos.value }; }],
    ['origenDeLosProspectos', async (id) => { const f = await R.origenDeLosProspectos(f3(id)); return { vendido: suma(f, (r) => r.vendido), cobrado: suma(f, (r) => r.cobrado) }; }],
    ['formacionesMasVendidas', async (id) => ({ vendido: suma(await R.formacionesMasVendidas(f3(id)), (r) => r.vendido) })],
  ];

  for (const [nombre, lee] of MEDIDAS) {
    it(`${nombre}: las tres gestoras suman lo de las tres, y todas incluye la venta sin gestora`, async () => {
      const [a, b, c] = await Promise.all(ids3.gestoras.map((id) => lee(id)));
      const todas = await lee(undefined);
      // Las dos ventas entre tres valen 110; la sin gestora, 250: en «todas», 360.
      // Cada cifra va a centimos (36,66 + 36,66 + 36,67), asi que la suma puede quedar a un centimo de 110.
      const aCentimo = (suma3, total) => Math.abs(suma3 - total) <= 0.02;
      expect({ nombre, ok: aCentimo(num(a.vendido) + num(b.vendido) + num(c.vendido), 110) }).toEqual({ nombre, ok: true });
      expect({ nombre, v: redondea(todas.vendido) }).toEqual({ nombre, v: 360 });
      // Cada una, su parte: 33,33 + 3,333 (el redondeo se hace al final, no por venta).
      expect({ nombre, v: redondea(a.vendido) }).toEqual({ nombre, v: 36.66 });
      expect({ nombre, v: redondea(b.vendido) }).toEqual({ nombre, v: 36.66 });
      expect({ nombre, v: redondea(c.vendido) }).toEqual({ nombre, v: 36.67 });
      if (a.cobrado !== undefined) {
        expect({ nombre, ok: aCentimo(num(a.cobrado) + num(b.cobrado) + num(c.cobrado), 110) }).toEqual({ nombre, ok: true });
        expect({ nombre, v: redondea(todas.cobrado) }).toEqual({ nombre, v: 360 });
      }
    }, 60000);
  }

  it('el popup de ventas suma lo mismo que el informe, con los centimos de las tres', async () => {
    const popup = (id) => R.detalleMetrica({ projectId: ids3.proyecto, from: DESDE, to: HASTA, tipo: 'ventas', asesoraId: id });
    let total = 0;
    for (const id of ids3.gestoras) {
      const filas = await popup(id);
      const delInforme = num((await R.overview(f3(id))).conversions.ventas_brutas);
      // Sin redondear fila a fila: tres filas de 3,33 no suman los 10 de la venta.
      expect({ id, v: Number(suma(filas, (r) => r.importe).toFixed(4)) }).toEqual({ id, v: Number(delInforme.toFixed(4)) });
      total += suma(filas, (r) => r.importe);
    }
    expect(redondea(total)).toBe(110);
    // La venta sin gestora sale solo con «sin»: no es de ninguna de las tres.
    const sin = await popup('sin');
    expect(sin.map((r) => r.cliente.replace(`${MARCA}3 `, ''))).toEqual(['sin gestora']);
    expect(redondea(suma(sin, (r) => r.importe))).toBe(250);
  }, 60000);

  it('el popup de cobros suma lo mismo que el informe', async () => {
    let total = 0;
    for (const id of ids3.gestoras) {
      // Las tres cajas de lo cobrado: de ventas del periodo, de anteriores y cuotas.
      let delPopup = 0;
      for (const tipo of ['cobros-periodo', 'cobros-anteriores', 'cobros-cuotas']) {
        const filas = await R.detalleMetrica({ projectId: ids3.proyecto, from: DESDE, to: HASTA, tipo, base: 'cobro', asesoraId: id });
        delPopup += suma(filas, (r) => r.importe);
      }
      const delInforme = num((await R.overview(f3(id))).conversions.cobrado);
      expect({ id, v: Number(delPopup.toFixed(4)) }).toEqual({ id, v: Number(delInforme.toFixed(4)) });
      total += delPopup;
    }
    expect(redondea(total)).toBe(110);
    expect(ventaCuotas).toBeTruthy();
  }, 60000);
});
