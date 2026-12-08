import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * CRM#1450 / CRM-ISEIE#1061 (Diego, 07/12/2026): la cola de facturación va por la
 * hora REAL del cargo en Stripe, no por cuándo se apuntó el cobro en el CRM.
 *
 * El caso: un cargo de las 7 de la mañana no se asoció solo (tarjeta de otra
 * persona) y se apuntó a mano después que otro de las 11. La cola ordenaba los
 * cobros de un día por id, así que obligaba a facturar primero el de las 11. En
 * producción, el 05/12: el cargo de las 12:17 llevó la 340 y el de las 18:14 la 339.
 *
 * Lo que se defiende:
 *   · a igual día manda el momento del cobro (Stripe, o cuándo se apuntó); el id
 *     solo desempata;
 *   · la cola, el bloqueo (`hayPendientesAnteriores`) y el aviso (`primeroAnterior`)
 *     dicen lo mismo;
 *   · dos avisos: «se adelanta» y «llegó tarde» (ya había factura de un cobro
 *     posterior: no se renumera, sale con el número siguiente).
 */

const svc = await import('../src/modules/invoices/invoices.service.js');
const { facturaPosterior } = await import('../src/modules/invoices/invoices.model.js');
const { horaDeMadrid } = await import('../src/shared/utils/diaDeMadrid.js');

// El mismo día: el de las 11 se apuntó primero (id menor); el de las 7, después.
const ONCE = { payment_id: 10, conversion_id: 1, fecha: '2026-12-05', importe: '100.00', cliente: 'Alumna Once',
  momento: new Date('2026-12-05T10:00:00Z'), apuntado_at: new Date('2026-12-05T10:00:30Z') };
const SIETE = { payment_id: 11, conversion_id: 2, fecha: '2026-12-05', importe: '80.00', cliente: 'Alumna Siete',
  momento: new Date('2026-12-05T06:00:00Z'), apuntado_at: new Date('2026-12-05T14:00:00Z') };

describe('el orden de la cola, sin base', () => {
  it('a igual día va antes el cargo de Stripe más temprano, aunque se apuntara después', () => {
    expect(svc.vaAntes(SIETE, ONCE)).toBe(true);
    expect(svc.vaAntes(ONCE, SIETE)).toBe(false);
  });

  it('el día manda sobre la hora', () => {
    const ayer = { ...ONCE, payment_id: 99, fecha: '2026-12-04', momento: new Date('2026-12-04T22:00:00Z') };
    expect(svc.vaAntes(ayer, SIETE)).toBe(true);
  });

  it('sin momento (o a la misma hora) desempata el id, como antes', () => {
    const a = { payment_id: 5, fecha: '2026-12-05' };
    const b = { payment_id: 7, fecha: '2026-12-05' };
    expect(svc.vaAntes(a, b)).toBe(true);
    const m = new Date('2026-12-05T09:00:00Z');
    expect(svc.vaAntes({ ...b, momento: m }, { ...a, momento: m })).toBe(false);
  });

  it('HAY_ANTERIORES nombra al de las 7 si se intenta el de las 11, y al revés no para', () => {
    const cola = [SIETE, ONCE];
    expect(svc.primeroAnterior(cola, ONCE)?.payment_id).toBe(11);
    expect(svc.primeroAnterior(cola, SIETE)).toBeNull();
  });

  it('el texto del aviso dice la hora en España', () => {
    expect(svc.textoDelCobro(SIETE)).toBe('80,00 € del 05/12/2026 a las 07:00 de Alumna Siete (venta 2, cobro 11)');
    expect(svc.datosDelCobro(SIETE)).toMatchObject({ payment_id: 11, fecha: '2026-12-05', hora: '07:00' });
  });

  it('horaDeMadrid: invierno +1, verano +2, vacío null', () => {
    expect(horaDeMadrid('2026-12-05T11:17:00Z')).toBe('12:17');
    expect(horaDeMadrid('2026-07-05T05:02:00Z')).toBe('07:02');
    expect(horaDeMadrid(null)).toBeNull();
  });
});

describe('los avisos del orden, sin base', () => {
  it('«se adelanta»: llegó después que otro del mismo día que en Stripe es posterior', () => {
    const a = svc.avisosDeOrden(SIETE, [SIETE, ONCE]);
    expect(a.se_adelanta).toMatchObject({ payment_id: 10 });
    expect(a.se_adelanta.texto).toBe('Llegó al CRM después que el cobro de las 11:00 de Alumna Once, pero en Stripe es anterior: va primero.');
    expect(svc.avisosDeOrden(ONCE, [SIETE, ONCE])).toEqual({});
  });

  it('«llegó tarde»: con factura ya emitida de un cobro posterior', () => {
    const a = svc.avisosDeOrden({ ...SIETE, factura_posterior: 'F-0339' }, [SIETE]);
    expect(a.factura_posterior.numero).toBe('F-0339');
    expect(a.factura_posterior.texto).toContain('no se renumera');
  });

  it('facturaPosterior: solo cuenta una factura de un cobro POSTERIOR que ya existía al apuntar este', () => {
    const facturas = [
      // De un cobro posterior, emitida antes de apuntar SIETE: cuenta.
      { numero: '339', created_at: new Date('2026-12-05T12:00:00Z'), fecha: '2026-12-05', momento: ONCE.momento },
      // De un cobro posterior, pero emitida después de apuntar SIETE: no cuenta.
      { numero: '341', created_at: new Date('2026-12-05T15:00:00Z'), fecha: '2026-12-06', momento: new Date('2026-12-06T09:00:00Z') },
      // De un cobro ANTERIOR: no cuenta.
      { numero: '338', created_at: new Date('2026-12-05T11:00:00Z'), fecha: '2026-12-04', momento: new Date('2026-12-04T09:00:00Z') },
    ];
    expect(facturaPosterior(SIETE, facturas)).toBe('339');
    expect(facturaPosterior({ ...SIETE, apuntado_at: new Date('2026-12-05T11:30:00Z') }, facturas)).toBeNull();
    expect(facturaPosterior(SIETE, [])).toBeNull();
  });
});

describe('con la base de verdad', () => {
  let pool; let model; let CAMPUS;
  const ids = { projects: [] };
  const MARCA = `C1450${Date.now().toString(36)}`;
  const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
  const pagos = {};

  async function cobro(clave, horaMadrid) {
    const [l] = await q('INSERT INTO leads (project_id, nombre, email) VALUES ($1, $2, $3) RETURNING id',
      [CAMPUS, `${MARCA} ${clave}`, `${clave.toLowerCase()}@${MARCA.toLowerCase()}.test`]);
    const [c] = await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion)
       VALUES ($1, $2, 'Curso de prueba', 100, 100, CURRENT_DATE) RETURNING id`, [l.id, CAMPUS]);
    const [p] = await q(
      'INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, 100, CURRENT_DATE) RETURNING id', [c.id]);
    await q(
      `INSERT INTO stripe_payments (project_id, stripe_id, type, status, amount, currency, stripe_created_at,
                                    conversion_id, conversion_payment_id)
       VALUES ($1, $2, 'charge', 'succeeded', 100, 'eur', (CURRENT_DATE + $3::time) AT TIME ZONE 'Europe/Madrid', $4, $5)`,
      [CAMPUS, `ch_${MARCA}_${clave}`, horaMadrid, c.id, p.id]);
    pagos[clave] = p.id;
  }

  beforeAll(async () => {
    ({ default: pool } = await import('../src/shared/config/db.js'));
    model = await import('../src/modules/invoices/invoices.model.js');
    const [p] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
      [`${MARCA} campus`, `${MARCA.toLowerCase()}-campus`, `${MARCA}-key`]);
    CAMPUS = p.id;
    ids.projects.push(CAMPUS);
    // Primero se apunta el de las 11 (id menor); después, el de las 7.
    await cobro('ONCE', '11:00');
    await cobro('SIETE', '07:00');
  });

  afterAll(async () => {
    await q('DELETE FROM stripe_payments WHERE project_id = ANY($1::int[])', [ids.projects]);
    await q('DELETE FROM conversions WHERE project_id = ANY($1::int[])', [ids.projects]);
    await q('DELETE FROM leads WHERE project_id = ANY($1::int[])', [ids.projects]);
    await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
    await pool.end();
  });

  it('la cola pone primero el cargo de las 7, con su hora', async () => {
    const cola = await model.listPagosSinFactura(CAMPUS);
    expect(pagos.ONCE).toBeLessThan(pagos.SIETE);
    expect(cola.map((x) => x.payment_id)).toEqual([pagos.SIETE, pagos.ONCE]);
    expect(horaDeMadrid(cola[0].momento)).toBe('07:00');
    expect(cola[0].factura_posterior).toBeNull();
  });

  it('el bloqueo dice lo mismo: el de las 11 espera; el de las 7, no', async () => {
    const [{ fecha }] = await q('SELECT fecha::text AS fecha FROM conversion_payments WHERE id = $1', [pagos.ONCE]);
    expect(await model.hayPendientesAnteriores(CAMPUS, fecha, pagos.ONCE)).toBe(true);
    expect(await model.hayPendientesAnteriores(CAMPUS, fecha, pagos.SIETE)).toBe(false);
  });

  it('la pantalla de la cola trae la hora y el aviso «se adelanta»', async () => {
    const r = await svc.getFacturacionAlDia(CAMPUS);
    const [primero, segundo] = r.cola;
    expect(primero).toMatchObject({ payment_id: pagos.SIETE, hora: '07:00', es_el_siguiente: true });
    expect(primero.se_adelanta?.payment_id).toBe(pagos.ONCE);
    expect(segundo).toMatchObject({ payment_id: pagos.ONCE, hora: '11:00', es_el_siguiente: false });
    expect(segundo.se_adelanta).toBeUndefined();
  });
});
