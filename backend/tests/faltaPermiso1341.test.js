import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';

/**
 * CRM#1341 · Lo que no se puede hacer por permisos dice QUÉ permiso falta, con
 * el nombre del catálogo (nunca la clave), y quién lo da.
 *
 *   · la frase, con uno o con varios permisos, y sin jerga si la clave no está
 *     en el catálogo;
 *   · el 403 de `puede()` la lleva, con `data.permisos`; con su aviso propio, el suyo;
 *   · el descuento de los links: ya no «solo el admin», sino el permiso;
 *   · el motivo de no poder borrar cada prospecto (sin permiso, de otra, con venta).
 */

const { textoFaltaPermiso, errorFaltaPermiso, QUIEN_LO_DA } = await import('../src/shared/utils/faltaPermiso.js');

describe('la frase', () => {
  it('con un permiso: su nombre del catálogo y quién lo da', () => {
    expect(textoFaltaPermiso('leads.delete', { para: 'borrar este prospecto' }))
      .toBe(`Para borrar este prospecto hace falta el permiso «Borrar prospectos». ${QUIEN_LO_DA}`);
  });

  it('con varios: cualquiera de ellos', () => {
    expect(textoFaltaPermiso(['conversions.edit', 'conversions.delete']))
      .toBe(`Para esto hace falta uno de estos permisos: «Editar conversiones» o «Borrar conversiones». ${QUIEN_LO_DA}`);
  });

  it('una clave que no está en el catálogo no se enseña', () => {
    const t = textoFaltaPermiso('algo.interno');
    expect(t).not.toContain('algo.interno');
    expect(t).toMatch(/^No tienes permiso para esto\. Si lo necesitas, pídeselo a un admin/);
  });

  it('el 403 lleva los permisos que faltan, con su nombre', () => {
    const e = errorFaltaPermiso('links_pago.configurar', { para: 'descontar más' });
    expect(e.statusCode).toBe(403);
    expect(e.code).toBe('FORBIDDEN');
    expect(e.data).toEqual({ permisos: [{ clave: 'links_pago.configurar', nombre: 'Configurar los links de pago' }] });
  });
});

describe('el 403 de una ruta', () => {
  const sin = vi.hoisted(() => ({ permisos: {} }));
  vi.mock('../src/modules/permissions/permissions.service.js', async (orig) => ({
    ...(await orig()),
    explicarPermisos: async () => ({ mapa: sin.permisos }),
  }));

  it('dice qué permiso falta (y, con su aviso propio, el suyo)', async () => {
    const { puede } = await import('../src/shared/middleware/permissions.js');
    const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
    const app = express();
    app.use((req, _res, next) => { req.user = { userId: 1, role: 'gestor' }; next(); });
    app.delete('/prospecto', puede('leads.delete'), (_req, res) => res.json({ ok: true }));
    app.get('/whatsapp', puede('whatsapp.view', { mensaje: 'No tienes activado el WhatsApp del CRM.', code: 'WHATSAPP_OFF' }), (_req, res) => res.json({ ok: true }));
    app.use(errorHandler);
    const r = await supertest(app).delete('/prospecto');
    expect(r.status).toBe(403);
    expect(r.body.error).toBe(`Para esto hace falta el permiso «Borrar prospectos». ${QUIEN_LO_DA}`);
    expect(r.body.code).toBe('FORBIDDEN');
    const w = await supertest(app).get('/whatsapp');
    expect(w.body).toMatchObject({ error: 'No tienes activado el WhatsApp del CRM.', code: 'WHATSAPP_OFF' });
  });
});

describe('el descuento de los links', () => {
  it('ya no dice «solo el admin»: dice el permiso', async () => {
    const { comprobarReglas } = await import('../src/modules/links-pago/links-pago.service.js');
    const cfg = { monedas: ['EUR'], moneda_defecto: 'EUR', caducidad_dias: 7, caducidad_max_dias: 30, descuento_max_pct: 0 };
    let error;
    try {
      comprobarReglas({ cfg, prod: { precio: 1000, moneda: 'EUR' }, importe: 900, moneda: 'EUR', esAdmin: false });
    } catch (e) { error = e; }
    expect(error?.code).toBe('DESCUENTO_MAXIMO');
    expect(error.message).not.toMatch(/solo el admin/);
    expect(error.message).toContain('hace falta el permiso «Configurar los links de pago»');
    expect(error.data.permisos[0].clave).toBe('links_pago.configurar');
  });
});

describe('por qué no se puede borrar un prospecto', () => {
  it('los tres motivos nombran el permiso que falta', async () => {
    const m = await import('../src/modules/leads/puede-eliminar.js');
    expect(m.MOTIVO_SIN_PERMISO).toContain('«Borrar prospectos»');
    expect(m.MOTIVO_DE_OTRA).toMatch(/^Es de otra gestora\. .*«Borrar cualquier prospecto»/);
    expect(m.MOTIVO_CON_VENTA).toMatch(/^Tiene una venta\. .*«Borrar cualquier prospecto»/);
  });
});
