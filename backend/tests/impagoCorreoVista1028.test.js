import { describe, it, expect, vi, beforeEach } from 'vitest';

/** CRM-ISEIE#1028 (Diego, 09/12): vista previa del correo que recibe el alumno, desde el ajuste del campus. */

const m = vi.hoisted(() => ({ campus: null, mios: [3] }));
vi.mock('../src/modules/impagos/impagos.model.js', () => ({ campusParaCorreo: async () => m.campus }));
vi.mock('../src/shared/utils/ambito.js', () => ({ campusDeTodos: async () => m.mios, exigirCampusSuyo: vi.fn() }));
vi.mock('../src/shared/config/db.js', () => ({ query: vi.fn() }));

const { verCorreo } = await import('../src/modules/impagos/impagos.controller.js');

function llamar(params, q = {}) {
  const res = { json: vi.fn() }; const next = vi.fn();
  return verCorreo({ params, query: q, user: { userId: 1 } }, res, next).then(() => ({ res, next }));
}

beforeEach(() => {
  m.mios = [3];
  m.campus = { project_id: 3, nombre: 'Campus Inventado', slug: 'inventado', logo_url: null, emoji: null, correo_facturacion: 'facturacion@ejemplo.test', dias_gracia: 2, modo: 'apagado' };
});

describe('vista previa del correo al alumno (CRM-ISEIE#1028)', () => {
  it('el de la suspensión, con la marca del campus y su correo de facturación', async () => {
    const { res, next } = await llamar({ projectId: '3' });
    expect(next).not.toHaveBeenCalled();
    const d = res.json.mock.calls[0][0].data;
    expect(d.asunto).toBe('Tu acceso al campus está suspendido temporalmente');
    expect(d.html).toContain('mailto:facturacion@ejemplo.test');
    expect(d.html).toContain('Hola Laura,');
    expect(d.responderA).toBe('facturacion@ejemplo.test');
    expect(d.diasGracia).toBe(2);
  });

  it('el de la reactivación, y el correo que se está escribiendo manda sobre el guardado', async () => {
    const { res } = await llamar({ projectId: '3' }, { tipo: 'reactivado', correo: 'cobros@ejemplo.test' });
    const d = res.json.mock.calls[0][0].data;
    expect(d.asunto).toContain('vuelve a estar activo');
    expect(d.responderA).toBe('cobros@ejemplo.test');
  });

  it('sin correo de facturación lo dice', async () => {
    m.campus.correo_facturacion = null;
    const { res } = await llamar({ projectId: '3' });
    expect(res.json.mock.calls[0][0].data.sinCorreoFacturacion).toBe(true);
  });

  it('un campus que no es tuyo no se ve, y un correo mal escrito se rechaza', async () => {
    m.mios = [9];
    let r = await llamar({ projectId: '3' });
    expect(r.next.mock.calls[0][0].statusCode).toBe(404);
    m.mios = [3];
    r = await llamar({ projectId: '3' }, { correo: 'no-es-correo' });
    expect(r.next.mock.calls[0][0].statusCode).toBe(400);
  });
});
