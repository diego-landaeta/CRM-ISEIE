import { describe, it, expect, beforeEach, vi } from 'vitest';

/** Correo de los cobros sin asociar (tarea 2024): a quién va cada uno y cuándo. */
const db = vi.hoisted(() => ({ cobros: [], candidatas: [], solos: [] }));
const sendEmail = vi.hoisted(() => vi.fn());
vi.mock('../src/shared/config/db.js', () => ({ query: async (sql) => ({ rows: /aviso_comercial_conversion_id/.test(sql) ? db.cobros : [] }) }));
vi.mock('../src/modules/stripe-payments/aviso-comercial.js', () => ({ candidatas: async () => db.candidatas }));
vi.mock('../src/modules/stripe-payments/asociar-claros.js', () => ({
  asociarClarosActivo: (env) => env.STRIPE_ASOCIAR_CLAROS_ACTIVO === 'true',
  asociarClaros: async () => { if (db.solos.length) db.cobros = db.cobros.slice(db.solos.length); return db.solos; },
}));
vi.mock('../src/modules/conversions/saldar-cuotas.js', () => ({ margenDeCuota: async () => 1 }));
vi.mock('../src/shared/config/modulosPantalla.js', async (o) => ({ ...(await o()), conPantalla: (_c, f) => f() }));
vi.mock('../src/shared/services/brevo.service.js', () => ({ sendEmail }));
const { avisarCobrosSueltos, correosPorEmpresa } = await import('../src/jobs/stripeSinAsociarCorreo.js');

const env = { STRIPE_SIN_ASOCIAR_CORREO_ACTIVO: 'true', STRIPE_SIN_ASOCIAR_CORREO_A: '8:una@e.test, dos@e.test', STRIPE_SIN_ASOCIAR_RESUMEN_A: 'jefe@e.test' };
const MANANA = new Date('2026-12-28T08:10:00Z'); // 9:10 en Madrid
const TARDE = new Date('2026-12-28T15:10:00Z'); // 16:10
const cobro = (x) => ({ id: 1, project_id: 2, importe: 500, entro: '2026-12-28T05:00:00Z', dia: '28/12/2026', titular: 'Persona <Prueba>', correo_pagador: 'p@e.test', campus: 'Campus', empresa_id: 8, lead_id: null, alumno: null, correo_comercial: null, ...x });
const pasar = (ahora = TARDE, e = env) => avisarCobrosSueltos({ ahora, env: e });
const a = () => sendEmail.mock.calls.map(([c]) => c.to);

beforeEach(() => { db.cobros = [cobro()]; db.candidatas = []; db.solos = []; sendEmail.mockReset().mockResolvedValue({ sent: true }); });

describe('correo de cobros sin asociar', () => {
  it('apagado de serie, y fuera de las 9, 16 y 21 no sale nada', async () => {
    expect(await pasar(TARDE, {})).toEqual({ omitido: 'apagado' });
    expect(await pasar(new Date('2026-12-28T11:00:00Z'))).toEqual({ omitido: 'fuera de hora' });
    expect(sendEmail).not.toHaveBeenCalled();
  });
  it('con venta probable va solo a su comercial; sin ella, a los correos de la empresa', async () => {
    db.cobros = [cobro({ id: 1, lead_id: 9, alumno: 'Alumna', correo_comercial: 'Comercial@e.test' }), cobro({ id: 2 })];
    expect(await pasar()).toEqual({ cobros: 2, asociados: 0, correos: 3, sin_destino: 0 });
    expect(a()).toEqual(['comercial@e.test', 'una@e.test', 'dos@e.test']);
    expect(sendEmail.mock.calls[0][0].htmlContent).toContain('leads/9');
    expect(sendEmail.mock.calls[1][0].htmlContent).not.toContain('leads/9');
    expect(sendEmail.mock.calls[1][0].htmlContent).toContain('Persona &lt;Prueba&gt;');
  });
  it('enseña las fichas posibles, solo las del mejor nivel', async () => {
    db.candidatas = [{ cargo_id: 1, lead_id: 20, alumno: 'A', nivel: 2 }, { cargo_id: 1, lead_id: 21, alumno: 'B', nivel: 2 }, { cargo_id: 1, lead_id: 22, alumno: 'C', nivel: 3 }];
    await pasar();
    const html = sendEmail.mock.calls[0][0].htmlContent;
    expect(html).toContain('leads/20'); expect(html).toContain('leads/21'); expect(html).not.toContain('leads/22');
  });
  it('un correo por persona y pasada: la clave cambia con la hora', async () => {
    await pasar(TARDE); await pasar(new Date('2026-12-28T15:40:00Z')); await pasar(new Date('2026-12-28T20:05:00Z'));
    const claves = sendEmail.mock.calls.map(([c]) => c.clave).filter((c) => c.includes('una@'));
    expect(claves).toEqual(['stripe-sin-asociar-una@e.test-2026-12-28-16', 'stripe-sin-asociar-una@e.test-2026-12-28-16', 'stripe-sin-asociar-una@e.test-2026-12-28-21']);
  });
  it('el resumen a dirección: solo a las 9 y solo lo de más de 48 horas', async () => {
    db.cobros = [cobro({ entro: '2026-12-25T10:00:00Z' })];
    await pasar(TARDE); expect(a()).not.toContain('jefe@e.test');
    await pasar(MANANA); expect(a()).toContain('jefe@e.test');
    sendEmail.mockClear(); db.cobros = [cobro()];
    await pasar(MANANA); expect(a()).not.toContain('jefe@e.test');
  });
  it('con venta probable y sin comercial activa, nombra la ficha', async () => {
    db.cobros = [cobro({ lead_id: 9, alumno: 'Alumna' })];
    await pasar();
    expect(a()).toEqual(['una@e.test', 'dos@e.test']);
    expect(sendEmail.mock.calls[0][0].htmlContent).toContain('leads/9');
    expect(sendEmail.mock.calls[0][0].htmlContent).not.toContain('No se encuentra ninguna ficha');
  });
  it('lo asociado solo va en el resumen y no en el correo de las comerciales', async () => {
    db.solos = [{ cargo_id: 1, lead_id: 9, alumno: 'Alumna', importe: 500, por: 'mismo correo' }];
    expect(await pasar()).toMatchObject({ cobros: 1, asociados: 0 }); // apagado: no asocia
    sendEmail.mockClear();
    expect(await pasar(TARDE, { ...env, STRIPE_ASOCIAR_CLAROS_ACTIVO: 'true' })).toEqual({ cobros: 0, asociados: 1, correos: 1, sin_destino: 0 });
    expect(a()).toEqual(['jefe@e.test']);
    expect(sendEmail.mock.calls[0][0].subject).toBe('Stripe · 1 cobro asociado solo');
  });
  it('sin correos para esa empresa no se inventa un destino: se cuenta', async () => {
    db.cobros = [cobro({ empresa_id: 99 })];
    expect(await pasar()).toEqual({ cobros: 1, asociados: 0, correos: 0, sin_destino: 1 });
  });
  it('lee los correos por empresa y descarta lo que no lo es', () => {
    expect([...correosPorEmpresa('8:a@x.es,mal;;x:b@x.es;10: c@y.es ')]).toEqual([[8, ['a@x.es']], [10, ['c@y.es']]]);
  });
});
