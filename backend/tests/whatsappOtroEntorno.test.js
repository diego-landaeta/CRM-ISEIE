import { describe, it, expect, vi, beforeEach } from 'vitest';

// 23/12/2026: una cuenta vinculada en pruebas dejo miles de mensajes en
// produccion y tumbo el servidor de WhatsApp pidiendo una foto por mensaje.

const query = vi.fn(async () => ({ rows: [] }));
vi.mock('../src/shared/config/db.js', () => ({ query: (...a) => query(...a) }));

const guardarMensaje = vi.fn(async () => ({ id: 1, ts: new Date() }));
const conversacionDe = vi.fn(async () => ({ id: 7, lead_id: null, avatar_url: null, nombre: 'Marta' }));
vi.mock('../src/modules/whatsapp/chat.model.js', () => ({
  guardarMensaje: (...a) => guardarMensaje(...a),
  conversacionDe: (...a) => conversacionDe(...a),
  actualizarAvatar: vi.fn(async () => {}),
  actualizarEstado: vi.fn(async () => {}),
  apuntarInteraccion: vi.fn(async () => {}),
  corregirTexto: vi.fn(async () => {}),
  datosDeGrupo: vi.fn(async () => null),
  hayConversaciones: vi.fn(async () => true),
  marcarEliminado: vi.fn(async () => 0),
  marcarLeida: vi.fn(async () => {}),
  mensajePorId: vi.fn(async () => null),
  mensajePorWaId: vi.fn(async () => null),
  mensajes: vi.fn(async () => []),
  porId: vi.fn(async () => null),
  salientesRecientes: vi.fn(async () => []),
  ultimoEntranteSinLeer: vi.fn(async () => null),
}));
vi.mock('../src/modules/whatsapp/evolution.client.js', async (orig) => {
  const real = await orig();
  // Devuelven promesa: el camino del mensaje encadena `.then` sobre la foto y
  // sobre los datos del grupo, y un `vi.fn()` pelado devuelve undefined.
  return {
    ...real,
    configurado: () => false,
    bajarMedia: vi.fn(async () => null),
    fotoDe: vi.fn(async () => null),
    grupoDe: vi.fn(async () => null),
  };
});

const servicio = await import('../src/modules/whatsapp/chat.service.js');
const politica = await import('../src/modules/whatsapp/politica.js');
const evolution = await import('../src/modules/whatsapp/evolution.client.js');


const AHORA = Math.floor(Date.now() / 1000);
const PROPIA = evolution.instanciaDe(7);
const msj = (id, numero, ts = AHORA) => ({
  key: { id, remoteJid: `${numero}@s.whatsapp.net`, fromMe: false },
  message: { conversation: 'hola' }, messageTimestamp: ts, pushName: 'Marta',
});
const vivo = (instance, m) => servicio.recibir({ event: 'messages.upsert', instance, data: m });
let conv = 100;

beforeEach(() => {
  vi.clearAllMocks();
  conv += 1;
  conversacionDe.mockImplementation(async () => ({ id: conv, telefono: '34600111222', lead_id: null, avatar_url: null, nombre: 'Marta' }));
});

describe('las cuentas de otro entorno no entran', () => {
  it('se descarta un mensaje y una tanda de una cuenta ajena', async () => {
    expect((await vivo('otro-u443', msj('A1', '34600111222'))).ignorado).toMatch(/otro entorno/);
    expect((await servicio.recibir({ event: 'messages.set', instance: 'otro-u443', data: [msj('A2', '34600111222')] })).ignorado).toMatch(/otro entorno/);
    await servicio._historialGuardado();
    expect(guardarMensaje).not.toHaveBeenCalled();
  });
  it('la propia entra, y un nombre sin la forma prefijo-uN tambien', async () => {
    await vivo(PROPIA, msj('B1', '34600111222'));
    await vivo('puente', msj('B2', '34600111222'));
    expect(guardarMensaje).toHaveBeenCalledTimes(2);
    expect(politica.esDeOtroEntorno(null)).toBe(false);
  });
});

describe('las fotos no saturan el servidor de WhatsApp', () => {
  it('cargar el historial no pide ninguna foto', async () => {
    await servicio.recibir({ event: 'messages.set', instance: PROPIA, data: [1, 2, 3].map((n) => msj(`C${n}`, '34600111222')) });
    await servicio._historialGuardado();
    expect(guardarMensaje).toHaveBeenCalledTimes(3);
    expect(evolution.fotoDe).not.toHaveBeenCalled();
  });
  it('en vivo se pide una sola vez aunque no haya foto', async () => {
    for (const n of [1, 2, 3]) await vivo(PROPIA, msj(`D${n}`, '34600111222'));
    expect(evolution.fotoDe).toHaveBeenCalledTimes(1);
  });
});
