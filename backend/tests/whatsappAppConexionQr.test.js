import { describe, it, expect, vi, beforeEach } from 'vitest';

// La app de escritorio conecta el WhatsApp de la gestora por QR, pero la sesión
// vive en el SERVIDOR (Evolution), como la web del CRM. Aquí se comprueba que:
//  - sin aceptar el aviso no se da QR (queda registro del consentimiento);
//  - el QR se pide para la instancia de la propia gestora (…-u<id>);
//  - el estado dice si está conectada.
// Todo con dobles: ni red ni base. Ningún dato real.

vi.mock('../src/shared/config/db.js', () => ({ query: vi.fn(async () => ({ rows: [] })), getClient: vi.fn() }));
vi.mock('../src/shared/services/localStorage.service.js', () => ({ saveLocal: vi.fn(), getUploadsDir: vi.fn() }));

const evolution = {
  instanciaDe: (id) => `crm-u${id}`,
  configurado: vi.fn(() => true),
  estado: vi.fn(async () => ({ ok: true, datos: { instance: { state: 'open' } } })),
  crearInstancia: vi.fn(async () => ({ ok: true, datos: { qrcode: { base64: 'data:image/png;base64,AAAA' } } })),
  qr: vi.fn(async () => ({ ok: true, datos: { qrcode: { base64: 'data:image/png;base64,BBBB' } } })),
};
vi.mock('../src/modules/whatsapp/evolution.client.js', () => evolution);
vi.mock('../src/modules/whatsapp/politica.js', () => ({ apuntarModo: vi.fn(), MODOS: ['cero', 'rapido', 'todo'] }));
const apuntarConsentimiento = vi.fn(async () => true);
vi.mock('../src/modules/whatsapp/chat.model.js', () => ({ apuntarConsentimiento, guardarAdjunto: vi.fn() }));
vi.mock('../src/modules/whatsapp/chat.service.js', () => ({ recibir: vi.fn() }));
vi.mock('../src/modules/whatsapp/media.service.js', () => ({ enUtf8: (x) => x, extensionDe: () => 'bin' }));

const servicio = await import('../src/modules/whatsapp-app/whatsapp-app.service.js');

describe('conectar el WhatsApp de la gestora por QR desde la app', () => {
  beforeEach(() => { apuntarConsentimiento.mockClear(); evolution.crearInstancia.mockClear(); });

  it('sin aceptar el aviso, no hay QR y no se llama a Evolution', async () => {
    await expect(servicio.conectarWhatsapp({ id: 7 }, { acepto: false }))
      .rejects.toMatchObject({ code: 'FALTA_CONSENTIMIENTO' });
    expect(evolution.crearInstancia).not.toHaveBeenCalled();
  });

  it('aceptando, registra el consentimiento y pide el QR de su instancia', async () => {
    const r = await servicio.conectarWhatsapp({ id: 7 }, { acepto: true, modo: 'rapido', ip: '1.2.3.4' });
    expect(apuntarConsentimiento).toHaveBeenCalledTimes(1);
    expect(apuntarConsentimiento.mock.calls[0][0]).toMatchObject({ userId: 7, aceptadoPor: 7, instancia: 'crm-u7' });
    expect(evolution.crearInstancia).toHaveBeenCalledWith('crm-u7', 'rapido');
    expect(r.qr).toMatch(/^data:image\/png/);
    expect(r.instancia).toBe('crm-u7');
  });

  it('el estado dice si está conectada', async () => {
    const e = await servicio.estadoWhatsapp({ id: 9 });
    expect(evolution.estado).toHaveBeenCalledWith('crm-u9');
    expect(e).toMatchObject({ instancia: 'crm-u9', conectado: true, estado: 'open' });
  });

  it('si Evolution no está configurado, lo dice y no conecta', async () => {
    evolution.configurado.mockReturnValueOnce(false);
    await expect(servicio.conectarWhatsapp({ id: 7 }, { acepto: true }))
      .rejects.toMatchObject({ code: 'WHATSAPP_NO_DISPONIBLE' });
  });
});
