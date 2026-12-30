import { describe, it, expect, vi, beforeEach } from 'vitest';
import { anuncioDe } from '../src/modules/whatsapp/media.service.js';

/**
 * CRM#1571: quien escribe desde un anuncio de clic a WhatsApp trae el anuncio y
 * el identificador del clic (`ctwaClid`) en un `externalAdReply`. Al recibir el
 * mensaje se apunta en la conversación y pasa al origen del prospecto.
 *
 * La forma es la real: la de los mensajes que guarda Evolution (contextInfo de
 * fuera), con valores inventados.
 */

const AD = {
  sourceType: 'ad', sourceId: '120212345678900123', sourceUrl: 'https://fb.me/abcPrueba',
  title: 'Curso de prueba', body: 'texto del anuncio', ctwaClid: 'Afd_PRUEBA_ctwa_1571', sourceApp: 'instagram',
};

describe('anuncioDe', () => {
  it('lo saca del contextInfo de fuera, que es donde lo pone Evolution', () => {
    expect(anuncioDe({ conversation: 'Hola, info' }, { externalAdReply: AD })).toEqual({
      ctwaClid: 'Afd_PRUEBA_ctwa_1571', anuncioId: '120212345678900123', url: 'https://fb.me/abcPrueba', titulo: 'Curso de prueba',
    });
  });
  it('y de dentro del tipo, como lo manda Baileys crudo', () => {
    expect(anuncioDe({ extendedTextMessage: { text: 'Hola', contextInfo: { externalAdReply: AD } } })?.ctwaClid)
      .toBe('Afd_PRUEBA_ctwa_1571');
  });
  it('una publicación compartida no es un anuncio', () => {
    expect(anuncioDe({ conversation: 'mira' }, { externalAdReply: { ...AD, sourceType: 'post', ctwaClid: undefined } })).toBeNull();
  });
  it('un mensaje normal, nada', () => {
    expect(anuncioDe({ conversation: 'hola' }, { stanzaId: 'X' })).toBeNull();
    expect(anuncioDe(null, null)).toBeNull();
  });
  it('lo que no tiene forma se descarta sin romper', () => {
    const r = anuncioDe({ conversation: 'x' }, { externalAdReply: { sourceType: 'ad', sourceId: 'no-es-numero', sourceUrl: 'javascript:alert(1)', ctwaClid: 'c'.repeat(900) } });
    expect(r).toMatchObject({ anuncioId: null, url: null });
    expect(r.ctwaClid).toHaveLength(500);
  });
});

const llamadas = { apuntar: [], alProspecto: [], guardados: [] };
let conversacion = { id: 1 };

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
  conversacionDe: async (d) => ({ ...conversacion, ...d }),
  guardarMensaje: async (d) => { llamadas.guardados.push(d); return { id: 10, ...d }; },
  mensajePorWaId: async () => null,
  marcarEstado: async () => null,
  salientesRecientes: async () => 0,
  porId: async () => ({ id: 1, instancia: 'crm-u1' }),
  apuntarAnuncio: async (id, anuncio) => { llamadas.apuntar.push({ id, anuncio }); return { id, lead_id: conversacion.lead_id ?? null, anuncio_ctwa_clid: anuncio.ctwaClid, anuncio_lead_id: null }; },
  anuncioAlProspecto: async (id) => { llamadas.alProspecto.push(id); return true; },
}));

let servicio;
beforeEach(async () => {
  for (const k of Object.keys(llamadas)) llamadas[k].length = 0;
  conversacion = { id: 1 };
  vi.resetModules();
  servicio = await import('../src/modules/whatsapp/chat.service.js');
});

const deEvolution = ({ fromMe = false, contextInfo } = {}) => ({
  instance: 'crm-u1',
  data: {
    key: { remoteJid: '34600157199@s.whatsapp.net', id: `WA-${Math.random()}`, fromMe },
    pushName: 'Persona de prueba',
    message: { conversation: 'Hola, quiero información' },
    contextInfo,
    messageTimestamp: Math.floor(Date.now() / 1000),
  },
});

describe('al recibir un mensaje desde un anuncio', () => {
  it('se apunta en la conversación y el mensaje se guarda igual', async () => {
    await servicio.recibir(deEvolution({ contextInfo: { externalAdReply: AD } }));
    expect(llamadas.apuntar).toHaveLength(1);
    expect(llamadas.apuntar[0].anuncio.anuncioId).toBe('120212345678900123');
    expect(llamadas.guardados).toHaveLength(1);
    // Sin prospecto todavía: nada que llevar.
    expect(llamadas.alProspecto).toHaveLength(0);
  });
  it('si la conversación ya es de un prospecto, pasa a su origen', async () => {
    conversacion = { id: 1, lead_id: 77 };
    await servicio.recibir(deEvolution({ contextInfo: { externalAdReply: AD } }));
    expect(llamadas.alProspecto).toEqual([1]);
  });
  it('y también si el anuncio llegó sin el clic', async () => {
    conversacion = { id: 1, lead_id: 77, anuncio_ctwa_clid: null, anuncio_at: new Date(), anuncio_lead_id: null };
    await servicio.recibir(deEvolution());
    expect(llamadas.alProspecto).toEqual([1]);
  });
  it('un prospecto que aparece después lo recibe con el siguiente mensaje, aunque no traiga anuncio', async () => {
    conversacion = { id: 1, lead_id: 77, anuncio_ctwa_clid: 'Afd_PRUEBA_ctwa_1571', anuncio_lead_id: null };
    await servicio.recibir(deEvolution());
    expect(llamadas.apuntar).toHaveLength(0);
    expect(llamadas.alProspecto).toEqual([1]);
  });
  it('ya llevado a ese prospecto, no se repite', async () => {
    conversacion = { id: 1, lead_id: 77, anuncio_ctwa_clid: 'Afd_PRUEBA_ctwa_1571', anuncio_lead_id: 77 };
    await servicio.recibir(deEvolution());
    expect(llamadas.alProspecto).toHaveLength(0);
  });
  it('lo que mandamos nosotros no cuenta como clic', async () => {
    await servicio.recibir(deEvolution({ fromMe: true, contextInfo: { externalAdReply: AD } }));
    expect(llamadas.apuntar).toHaveLength(0);
  });
});
