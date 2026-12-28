import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Lo que la comercial escribe desde su móvil también tiene autora (CRM#1621).
 *
 * El seguimiento comercial contaba 726 WhatsApp salientes de una semana «sin
 * comercial»: llegaban por el aviso de Evolution con `fromMe` y se guardaban
 * sin `enviado_por`. La instancia es de una persona (`crm-u<id>`), y lo que
 * sale de ella lo ha escrito esa persona.
 */

const guardados = [];

vi.mock('../src/modules/whatsapp/evolution.client.js', () => ({
  configurado: () => true,
  usuarioDeInstancia: (i) => { const m = /-u(\d+)$/.exec(String(i || '')); return m ? Number(m[1]) : null; },
  instanciaDe: (id) => `crm-u${id}`,
  PREFIJO: 'crm',
  descargarMedia: async () => null,
  fotoDe: async () => null,
  grupoDe: async () => null,
}));

vi.mock('../src/modules/whatsapp/chat.model.js', () => ({
  actualizarAvatar: async () => 0,
  datosDeGrupo: async () => 0,
  marcarEliminado: async () => 0,
  conversacionDe: async (d) => ({ id: 1, ...d }),
  guardarMensaje: async (d) => { guardados.push(d); return { id: 10, ...d }; },
  mensajePorWaId: async () => null,
  marcarEstado: async () => null,
  salientesRecientes: async () => 0,
  porId: async () => ({ id: 1, instancia: 'crm-u6' }),
}));

let servicio;
beforeEach(async () => {
  guardados.length = 0;
  vi.resetModules();
  servicio = await import('../src/modules/whatsapp/chat.service.js');
});

const aviso = ({ instancia = 'crm-u6', fromMe }) => ({
  instance: instancia,
  data: {
    key: { remoteJid: '34600111222@s.whatsapp.net', id: `WA-${fromMe ? 'SALE' : 'ENTRA'}`, fromMe },
    pushName: 'Persona de prueba',
    message: { conversation: 'hola' },
    messageTimestamp: Math.floor(Date.now() / 1000),
  },
});

describe('autora de los WhatsApp escritos desde el móvil', () => {
  it('un mensaje que SALE del número de la comercial 6 lleva su autora', async () => {
    await servicio.recibir(aviso({ fromMe: true }));
    expect(guardados[0]?.direccion).toBe('saliente');
    expect(guardados[0]?.enviadoPor).toBe(6);
  });

  it('un mensaje que ENTRA no tiene autora del equipo', async () => {
    await servicio.recibir(aviso({ fromMe: false }));
    expect(guardados[0]?.direccion).toBe('entrante');
    expect(guardados[0]?.enviadoPor).toBeNull();
  });

  it('una instancia que no es de nadie no se inventa autora', async () => {
    await servicio.recibir(aviso({ instancia: 'crm', fromMe: true }));
    expect(guardados[0]?.enviadoPor ?? null).toBeNull();
  });
});
