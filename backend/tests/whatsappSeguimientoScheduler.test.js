import { describe, it, expect, vi, beforeEach } from 'vitest';

// CRM#1572: la vuelta de la mañana. Un aviso por persona, solo con la foto recién
// hecha (un reinicio a media mañana no lo repite) y solo si hay algo que hacer.
const notifyUsers = vi.fn();
const fotoDelDia = vi.fn();
const lista = vi.fn();
const usaWhatsapp = vi.fn();

vi.mock('../src/shared/config/db.js', () => ({
  getClient: vi.fn(),
  query: vi.fn(async (_sql, [ids]) => ({ rows: ids.map((id) => ({ id, role: 'gestor', active: true })) })),
}));
vi.mock('../src/modules/notifications/notifications.service.js', () => ({ notifyUsers: (...a) => notifyUsers(...a) }));
vi.mock('../src/modules/whatsapp/roles.js', () => ({ usaWhatsapp: (...a) => usaWhatsapp(...a) }));
vi.mock('../src/modules/whatsapp/seguimiento.model.js', () => ({
  cerrarDias: vi.fn(async () => ({ hechos: 0, borradas: 0 })),
  personasConChats: vi.fn(async () => [4, 5, 6, 7]),
  fotoDelDia: (...a) => fotoDelDia(...a),
  lista: (...a) => lista(...a),
}));

const { seguimientoDelDia } = await import('../src/jobs/whatsappSeguimientoScheduler.js');

const resumen = (contestar, volver) => ({ resumen: { contestar, volver_a_escribir: volver } });

describe('seguimiento de WhatsApp: la vuelta de la mañana', () => {
  beforeEach(() => {
    notifyUsers.mockReset();
    usaWhatsapp.mockReset().mockImplementation(async (u) => u.id !== 7);
    fotoDelDia.mockReset().mockImplementation(async (id) => ({ fecha: '2026-12-16', creada: id !== 5 }));
    lista.mockReset().mockImplementation(async (id) => (id === 4 ? resumen(2, 1) : resumen(0, 0)));
  });

  it('avisa a quien tiene algo, con la foto recién hecha y WhatsApp activado', async () => {
    const r = await seguimientoDelDia(new Date('2026-12-16T07:00:00Z'));
    // 4: avisada. 5: la foto ya estaba (reinicio). 6: nada que hacer. 7: sin WhatsApp.
    expect(r).toMatchObject({ personas: 4, fotos: 2, avisadas: 1 });
    expect(notifyUsers).toHaveBeenCalledTimes(1);
    const aviso = notifyUsers.mock.calls[0][0];
    expect(aviso).toMatchObject({
      targetUserIds: [4],
      type: 'whatsapp_seguimiento',
      title: 'Tienes 3 seguimientos de WhatsApp para hoy',
      message: '2 esperan tu respuesta y a 1 toca volver a escribir. Están en la Cola del día, por orden.',
      link_path: '/leads/cola?seguimiento=1',
    });
    expect(fotoDelDia).not.toHaveBeenCalledWith(7, expect.anything());
  });

  it('si una persona falla, sigue con las demás', async () => {
    fotoDelDia.mockImplementation(async (id) => {
      if (id === 4) throw new Error('caída');
      return { fecha: '2026-12-16', creada: true };
    });
    lista.mockImplementation(async () => resumen(1, 0));
    const r = await seguimientoDelDia(new Date('2026-12-16T07:00:00Z'));
    expect(r.avisadas).toBe(2);
    expect(notifyUsers.mock.calls.map((c) => c[0].targetUserIds[0])).toEqual([5, 6]);
    expect(notifyUsers.mock.calls[0][0].title).toBe('Tienes 1 seguimiento de WhatsApp para hoy');
  });
});
