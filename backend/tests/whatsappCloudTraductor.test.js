import { describe, it, expect } from 'vitest';
import { traducir, mensajeABaileys } from '../src/modules/whatsapp-cloud/whatsapp-cloud.traductor.js';

// El traductor convierte un webhook de la API oficial de Meta al mismo formato
// que entiende `chat.recibir` (el de Evolution). Pura: se prueba con cuerpos
// INVENTADOS, sin red ni base. Ningún dato real.

const cfg = { instanciaUnica: 'crm-u7', mapaInstancias: { '111': 'crm-u7', '222': 'psiko-u9' } };

function webhook(value, phoneNumberId = '111') {
  return { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: phoneNumberId }, ...value } }] }] };
}

describe('traductor de la API oficial de WhatsApp', () => {
  it('un texto entrante sale como messages.upsert con su jid, fecha y pushName', () => {
    const { cuerpos, avisos } = traducir(webhook({
      contacts: [{ wa_id: '34600111222', profile: { name: 'Prueba' } }],
      messages: [{ from: '34600111222', id: 'wamid.AAA', timestamp: '1700000000', type: 'text', text: { body: 'hola' } }],
    }), cfg);
    expect(avisos).toEqual([]);
    expect(cuerpos).toHaveLength(1);
    const b = cuerpos[0];
    expect(b.event).toBe('messages.upsert');
    expect(b.instance).toBe('crm-u7');
    expect(b.origen).toBe('app');            // no es de Evolution: no se le pregunta al puente
    expect(b.data.key).toEqual({ remoteJid: '34600111222@s.whatsapp.net', fromMe: false, id: 'wamid.AAA' });
    expect(b.data.pushName).toBe('Prueba');
    expect(b.data.messageTimestamp).toBe(1700000000);
    expect(b.data.message).toEqual({ conversation: 'hola' });
    expect(b._cloud).toBeNull();
  });

  it('cada línea de Meta cae en su instancia por el phone_number_id', () => {
    const { cuerpos } = traducir(webhook({
      messages: [{ from: '34600000000', id: 'x', timestamp: '1', type: 'text', text: { body: 'a' } }],
    }, '222'), cfg);
    expect(cuerpos[0].instance).toBe('psiko-u9');
  });

  it('un documento trae _cloud con el id para bajarlo luego y el nombre del fichero', () => {
    const { cuerpos } = traducir(webhook({
      messages: [{ from: '34600111222', id: 'wamid.DOC', timestamp: '1700000050', type: 'document',
        document: { id: 'MEDIA-9', mime_type: 'application/pdf', filename: 'presupuesto.pdf', caption: 'te paso esto' } }],
    }), cfg);
    const b = cuerpos[0];
    expect(b.data.message.documentMessage).toMatchObject({ fileName: 'presupuesto.pdf', mimetype: 'application/pdf', caption: 'te paso esto' });
    expect(b._cloud).toEqual({ mediaId: 'MEDIA-9', mime: 'application/pdf', nombre: 'presupuesto.pdf', tipo: 'documento' });
  });

  it('un audio de voz marca ptt', () => {
    const env = mensajeABaileys({ type: 'audio', audio: { id: 'A1', mime_type: 'audio/ogg', voice: true } });
    expect(env.message.audioMessage.ptt).toBe(true);
    expect(env._cloud.tipo).toBe('audio');
  });

  it('una reacción se descarta (no abre conversación)', () => {
    expect(mensajeABaileys({ type: 'reaction', reaction: { emoji: '👍' } })).toBeNull();
    const { cuerpos } = traducir(webhook({ messages: [{ from: '34600111222', id: 'r', timestamp: '1', type: 'reaction', reaction: { emoji: '👍' } }] }), cfg);
    expect(cuerpos).toEqual([]);
  });

  it('los estados entregado/leído/fallido se traducen a messages.update', () => {
    const { cuerpos } = traducir(webhook({
      statuses: [
        { id: 'wamid.1', status: 'delivered', timestamp: '1', recipient_id: '34600111222' },
        { id: 'wamid.2', status: 'read', timestamp: '2', recipient_id: '34600111222' },
        { id: 'wamid.3', status: 'failed', timestamp: '3', recipient_id: '34600111222' },
        { id: 'wamid.4', status: 'sent', timestamp: '4', recipient_id: '34600111222' },
      ],
    }), cfg);
    expect(cuerpos.map(c => [c.event, c.data.key.id, c.data.status])).toEqual([
      ['messages.update', 'wamid.1', 'DELIVERY_ACK'],
      ['messages.update', 'wamid.2', 'READ'],
      ['messages.update', 'wamid.3', 'FAILED'],
    ]);
  });

  it('sin línea configurada para ese phone_number_id, avisa y deja la instancia en null', () => {
    const { cuerpos, avisos } = traducir(webhook({
      messages: [{ from: '34600111222', id: 'z', timestamp: '1', type: 'text', text: { body: 'a' } }],
    }, '999'), { instanciaUnica: '', mapaInstancias: { '111': 'crm-u7' } });
    expect(avisos[0]).toMatch(/sin instancia/);
    expect(cuerpos[0].instance).toBeNull();
  });

  it('un tipo que no conocemos se guarda como un texto entre corchetes, no se pierde', () => {
    const env = mensajeABaileys({ type: 'order', order: {} });
    expect(env.message.conversation).toBe('[order]');
  });
});
