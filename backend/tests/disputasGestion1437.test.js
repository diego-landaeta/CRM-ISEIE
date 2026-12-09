import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * CRM#1437 (encargo de Carlos del 07/12, tablero #1391): panel de disputas.
 *
 * Lo que se comprueba:
 *   · el correo va también a dirección (sin repetir a quien ya es admin), y
 *     sale aunque el campus no tenga admins;
 *   · tercer aviso al resolverse, ganada o perdida, solo si se avisó al entrar;
 *   · el correo no lleva datos de tarjeta;
 *   · una cuenta desconectada, con error, sin leer o atrasada es un problema
 *     que se enseña, no «0 disputas»;
 *   · responsable, notas y «respondida» solo en disputas de los campus de
 *     quien pide, y cada cambio queda en el historial;
 *   · los correos de dirección se validan.
 *
 *   npx vitest run tests/disputasGestion1437.test.js
 */

const modelo = vi.hoisted(() => ({
  ESTADOS_ABIERTOS: ['warning_needs_response', 'warning_under_review', 'needs_response', 'under_review'],
  ESTADOS_SIN_RESPONDER: ['warning_needs_response', 'needs_response'],
  ESTADOS_RESUELTOS: ['won', 'lost'],
  upsertDisputa: vi.fn(),
  cargoDelCrm: vi.fn(),
  reservarAviso: vi.fn(),
  soltarAviso: vi.fn(),
  destinatarios: vi.fn(),
  campus: vi.fn(),
  listar: vi.fn(),
  estadoDelSondeo: vi.fn(),
  ajustes: vi.fn(),
  guardarAjustes: vi.fn(),
  porId: vi.fn(),
  historial: vi.fn(),
  candidatos: vi.fn(),
  anotar: vi.fn(),
  ponerResponsable: vi.fn(),
  ponerRespondida: vi.fn(),
}));
const pagos = vi.hoisted(() => ({ upsertSyncState: vi.fn(), marcarDisputaEnElCargo: vi.fn(), listProjectsWithStripe: vi.fn() }));
const campana = vi.hoisted(() => ({ notifyUsers: vi.fn() }));
const brevo = vi.hoisted(() => ({ sendEmail: vi.fn() }));
const ambito = vi.hoisted(() => ({ proyectosDelAmbito: vi.fn(), campusDeTodos: vi.fn() }));

vi.mock('../src/modules/stripe-payments/disputas.model.js', () => modelo);
vi.mock('../src/modules/stripe-payments/stripe-payments.model.js', () => pagos);
vi.mock('../src/modules/notifications/notifications.service.js', () => campana);
vi.mock('../src/shared/services/brevo.service.js', () => brevo);
vi.mock('../src/shared/utils/ambito.js', () => ambito);

const svc = await import('../src/modules/stripe-payments/disputas.service.js');
const ctrl = await import('../src/modules/stripe-payments/disputas.controller.js');

const fila = (extra = {}) => ({
  id: 7, project_id: 2, dispute_id: 'dp_1', charge_id: 'ch_1', amount: 120, currency: 'EUR',
  status: 'needs_response', evidence_due_by: '2026-12-20T00:00:00Z', livemode: false,
  customer_name: 'Alumna Inventada', customer_email: 'alumna@prueba.test',
  avisada_at: null, recordada_at: null, resuelta_avisada_at: null, nueva: true, ...extra,
});
const disputaStripe = (extra = {}) => ({
  id: 'dp_1', object: 'dispute', charge: 'ch_1', amount: 12000, currency: 'eur', status: 'won',
  reason: 'fraudulent', evidence_details: { due_by: 1797000000 }, livemode: false, created: 1795000000, ...extra,
});
const res = () => { const r = {}; r.json = vi.fn(() => r); r.status = vi.fn(() => r); return r; };

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.DISPUTAS_CORREO_ACTIVO;
  modelo.reservarAviso.mockResolvedValue(true);
  modelo.destinatarios.mockResolvedValue([{ id: 1, email: 'admin@prueba.test', nombre: 'Admin' }]);
  modelo.ajustes.mockResolvedValue({ correos: [] });
  modelo.campus.mockResolvedValue({ id: 2, nombre: 'Campus Inventado', empresa: 'Empresa Inventada' });
  modelo.cargoDelCrm.mockResolvedValue(null);
  campana.notifyUsers.mockResolvedValue({ id: 99 });
  brevo.sendEmail.mockResolvedValue({ sent: true });
});

describe('correo a dirección', () => {
  it('se suma a los admins sin repetir a quien ya lo recibe, sin mayúsculas ni huecos', () => {
    const para = [{ email: 'Admin@prueba.test' }];
    expect(svc.correosDeDireccion({ correos: [' direccion@prueba.test ', 'admin@prueba.test', 'DIRECCION@prueba.test'] }, para))
      .toEqual(['direccion@prueba.test']);
    expect(svc.correosDeDireccion(null, para)).toEqual([]);
  });

  it('con el correo encendido, dirección va en el mismo envío', async () => {
    process.env.DISPUTAS_CORREO_ACTIVO = 'true';
    modelo.ajustes.mockResolvedValue({ correos: ['direccion@prueba.test'] });
    const r = await svc.avisar(fila(), 'nueva');
    expect(r).toMatchObject({ avisado: true, correo: 'ENVIADO', destinatarios: 1, direccion: 1 });
    expect(brevo.sendEmail.mock.calls[0][0].to).toEqual([{ email: 'admin@prueba.test' }, { email: 'direccion@prueba.test' }]);
  });

  it('un campus sin admins avisa igual a dirección (sin campana, nadie con cuenta)', async () => {
    process.env.DISPUTAS_CORREO_ACTIVO = 'true';
    modelo.destinatarios.mockResolvedValue([]);
    modelo.ajustes.mockResolvedValue({ correos: ['direccion@prueba.test'] });
    const r = await svc.avisar(fila(), 'nueva');
    expect(r.avisado).toBe(true);
    expect(campana.notifyUsers).not.toHaveBeenCalled();
    expect(modelo.soltarAviso).not.toHaveBeenCalled();
    expect(brevo.sendEmail.mock.calls[0][0].to).toEqual([{ email: 'direccion@prueba.test' }]);
  });

  it('sin admins ni dirección, la reserva se suelta como antes', async () => {
    modelo.destinatarios.mockResolvedValue([]);
    const r = await svc.avisar(fila(), 'nueva');
    expect(r).toEqual({ avisado: false, motivo: 'SIN_DESTINATARIOS' });
    expect(modelo.soltarAviso).toHaveBeenCalledWith(7, 'avisada_at');
  });

  it('el correo no lleva datos de tarjeta', () => {
    const c = svc.armarCorreo(fila({ card_last4: '4242', brand: 'visa' }), { nombre: 'Campus Inventado' }, 'nueva');
    // (La plantilla dice «tarjetas de cifra» en su CSS: se buscan el número y la marca.)
    expect(`${c.htmlContent}${c.textContent}`).not.toMatch(/4242|visa/i);
  });
});

describe('aviso al resolverse', () => {
  it('ganada y perdida, con su propio título y su propia marca', async () => {
    const g = svc.textosDelAviso(fila({ status: 'won' }), { nombre: 'Campus Inventado' }, 'resuelta');
    const p = svc.textosDelAviso(fila({ status: 'lost' }), { nombre: 'Campus Inventado' }, 'resuelta');
    expect(g.titulo).toMatch(/^Disputa ganada/);
    expect(p.titulo).toMatch(/^Disputa perdida/);
    expect(p.mensaje).toMatch(/resuelta en contra/);
    await svc.avisar(fila({ status: 'lost' }), 'resuelta');
    expect(modelo.reservarAviso).toHaveBeenCalledWith(7, 'resuelta_avisada_at');
  });

  it('el sondeo la avisa una vez, solo si se avisó al entrar', async () => {
    modelo.upsertDisputa.mockResolvedValue(fila({ status: 'won', nueva: false, avisada_at: '2026-12-01T10:00:00Z' }));
    const a = await svc.guardar(2, disputaStripe(), { cargoCrm: null });
    expect(a.aviso).toMatchObject({ avisado: true });
    expect(modelo.reservarAviso).toHaveBeenCalledWith(7, 'resuelta_avisada_at');

    vi.clearAllMocks();
    // Ya cerrada cuando el CRM la vio por primera vez: nada.
    modelo.upsertDisputa.mockResolvedValue(fila({ status: 'lost', avisada_at: null }));
    expect((await svc.guardar(2, disputaStripe({ status: 'lost' }), { cargoCrm: null })).aviso).toBeNull();
    // Ya avisada del resultado: nada.
    modelo.upsertDisputa.mockResolvedValue(fila({ status: 'won', avisada_at: 'ya', resuelta_avisada_at: 'ya' }));
    expect((await svc.guardar(2, disputaStripe(), { cargoCrm: null })).aviso).toBeNull();
    // Devuelta al cliente (charge_refunded) no es ni ganada ni perdida.
    expect(svc.debeAvisarResuelta(fila({ status: 'charge_refunded', avisada_at: 'ya' }))).toBe(false);
    expect(modelo.reservarAviso).not.toHaveBeenCalled();
  });
});

describe('cuentas que no se pueden leer', () => {
  const AHORA = Date.UTC(2026, 11, 8, 12);
  const s = (extra) => ({ conectada: true, disputes_last_error: null, disputes_synced_at: new Date(AHORA - 600000).toISOString(), ...extra });

  it('desconectada, con error, sin leer o atrasada; leída hace poco, bien', () => {
    expect(svc.problemaDeLaCuenta(s({ conectada: false }), { ahora: AHORA }).tipo).toBe('desconectada');
    expect(svc.problemaDeLaCuenta(s({ disputes_last_error: 'Invalid API Key' }), { ahora: AHORA }))
      .toMatchObject({ tipo: 'error', texto: expect.stringContaining('Invalid API Key') });
    expect(svc.problemaDeLaCuenta(s({ disputes_synced_at: null }), { ahora: AHORA }).tipo).toBe('sin_leer');
    expect(svc.problemaDeLaCuenta(s({ disputes_synced_at: null }), { ahora: AHORA, sondeoEncendido: false }).texto)
      .toMatch(/apagado/);
    expect(svc.problemaDeLaCuenta(s({ disputes_synced_at: new Date(AHORA - 5 * 3600000).toISOString() }), { ahora: AHORA }))
      .toMatchObject({ tipo: 'atrasada', texto: 'Sin leer desde hace 5 h' });
    expect(svc.problemaDeLaCuenta(s({}), { ahora: AHORA })).toBeNull();
  });

  it('la lista lleva el problema de cada cuenta y las fechas pedidas', async () => {
    ambito.proyectosDelAmbito.mockResolvedValue({ projectId: null, projectIds: [1, 2] });
    modelo.listar.mockResolvedValue([]);
    modelo.estadoDelSondeo.mockResolvedValue([{ project_id: 2, proyecto: 'Campus Inventado', conectada: false }]);
    const r = res(); const next = vi.fn();
    await ctrl.listar({ query: { desde: '2026-11-01', hasta: '2026-12-08' }, user: { userId: 5, role: 'admin' } }, r, next);
    expect(next).not.toHaveBeenCalled();
    expect(modelo.listar).toHaveBeenCalledWith({ projectId: null, projectIds: [1, 2], estado: 'abiertas', desde: '2026-11-01', hasta: '2026-12-08' });
    const data = r.json.mock.calls[0][0].data;
    expect(data.sondeo[0].problema.tipo).toBe('desconectada');
    expect(data.resumen.dias).toBe(3);
  });

  it('una fecha mal escrita es un 400', async () => {
    const next = vi.fn();
    await ctrl.listar({ query: { desde: '08/12/2026' }, user: { userId: 1, role: 'superadmin' } }, res(), next);
    expect(next.mock.calls[0][0].statusCode).toBe(400);
  });
});

describe('responsable, notas y «respondida»', () => {
  const req = (extra = {}) => ({ params: { id: '7' }, body: {}, user: { userId: 5, role: 'admin' }, ...extra });
  beforeEach(() => {
    modelo.porId.mockResolvedValue(fila({ responsable_id: null, respondida_at: null }));
    ambito.campusDeTodos.mockResolvedValue([1, 2]);
    modelo.historial.mockResolvedValue([]);
    modelo.candidatos.mockResolvedValue([{ id: 5, nombre: 'Admin Inventada' }, { id: 6, nombre: 'Soporte Inventado' }]);
  });

  it('la de otro campus es un 404, para no decir que existe', async () => {
    ambito.campusDeTodos.mockResolvedValue([1]);
    const next = vi.fn();
    await ctrl.detalle(req(), res(), next);
    expect(next.mock.calls[0][0].statusCode).toBe(404);
    await ctrl.anotar(req({ body: { texto: 'hola' } }), res(), next);
    expect(next.mock.calls[1][0].statusCode).toBe(404);
    expect(modelo.anotar).not.toHaveBeenCalled();
  });

  it('poner responsable y marcar respondida: cada cosa al historial, con quien la hizo', async () => {
    const r = res(); const next = vi.fn();
    await ctrl.gestionar(req({ body: { responsableId: 6, respondida: true } }), r, next);
    expect(next).not.toHaveBeenCalled();
    expect(modelo.ponerResponsable).toHaveBeenCalledWith(7, 6);
    expect(modelo.anotar).toHaveBeenCalledWith(7, 5, 'responsable', 'Soporte Inventado');
    expect(modelo.ponerRespondida).toHaveBeenCalledWith(7, 5, true);
    expect(modelo.anotar).toHaveBeenCalledWith(7, 5, 'respondida');
    expect(r.json.mock.calls[0][0].data.candidatos).toHaveLength(2);
  });

  it('lo que ya estaba así no se apunta otra vez', async () => {
    modelo.porId.mockResolvedValue(fila({ responsable_id: 6, respondida_at: '2026-12-08T10:00:00Z' }));
    await ctrl.gestionar(req({ body: { responsableId: 6, respondida: true } }), res(), vi.fn());
    expect(modelo.anotar).not.toHaveBeenCalled();
  });

  it('quitar el responsable y desmarcar respondida', async () => {
    modelo.porId.mockResolvedValue(fila({ responsable_id: 6, respondida_at: '2026-12-08T10:00:00Z' }));
    await ctrl.gestionar(req({ body: { responsableId: null, respondida: false } }), res(), vi.fn());
    expect(modelo.ponerResponsable).toHaveBeenCalledWith(7, null);
    expect(modelo.anotar).toHaveBeenCalledWith(7, 5, 'responsable', null);
    expect(modelo.anotar).toHaveBeenCalledWith(7, 5, 'no_respondida');
  });

  it('alguien que no lleva las disputas del campus no puede ser responsable', async () => {
    const next = vi.fn();
    await ctrl.gestionar(req({ body: { responsableId: 99 } }), res(), next);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: 'RESPONSABLE_NO_VALIDO' });
    expect(modelo.ponerResponsable).not.toHaveBeenCalled();
  });

  it('sin nada que cambiar, o con una nota vacía, 400', async () => {
    const next = vi.fn();
    await ctrl.gestionar(req({ body: {} }), res(), next);
    await ctrl.anotar(req({ body: { texto: '   ' } }), res(), next);
    expect(next.mock.calls.map((c) => c[0].statusCode)).toEqual([400, 400]);
    expect(next.mock.calls[1][0].message).toBe('Escribe la nota');
  });

  it('la nota se guarda recortada', async () => {
    await ctrl.anotar(req({ body: { texto: '  Llamada a la alumna: dice que no reconoce el cargo  ' } }), res(), vi.fn());
    expect(modelo.anotar).toHaveBeenCalledWith(7, 5, 'nota', 'Llamada a la alumna: dice que no reconoce el cargo');
  });
});

describe('ajustes de dirección', () => {
  it('guarda los correos en minúsculas y sin repetir; uno mal escrito es un 400', async () => {
    modelo.guardarAjustes.mockImplementation(async (correos) => ({ correos, cambiado_por: 'Dirección', updated_at: 'hoy' }));
    const r = res(); const next = vi.fn();
    await ctrl.guardarAjustes({ body: { correos: ['Direccion@prueba.test', 'direccion@prueba.test', 'otra@prueba.test'] }, user: { userId: 1 } }, r, next);
    expect(next).not.toHaveBeenCalled();
    expect(modelo.guardarAjustes).toHaveBeenCalledWith(['direccion@prueba.test', 'otra@prueba.test'], 1);
    expect(r.json.mock.calls[0][0].data).toMatchObject({ correos: ['direccion@prueba.test', 'otra@prueba.test'], correoActivo: false });

    await ctrl.guardarAjustes({ body: { correos: ['no-es-correo'] }, user: { userId: 1 } }, res(), next);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, message: 'Hay un correo que no es valido' });
  });
});
