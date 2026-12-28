import { describe, it, expect } from 'vitest';

/** El clic de un anuncio a WhatsApp que llega por el webhook no se pierde al validar (CRM#1571). */
const { webhookLeadSchema } = await import('../src/modules/leads/lead.validation.js');
const { afinarWhatsappDeMeta } = await import('../src/modules/leads/canal.js');

describe('ctwa_clid por el webhook', () => {
  it('pasa la validación y con él el canal es Meta · WhatsApp', () => {
    const d = webhookLeadSchema.parse({ nombre: 'Prueba', telefono: '+34600000000', canal: 'whatsapp', ctwa_clid: 'CLIC-1' });
    expect(d.ctwa_clid).toBe('CLIC-1');
    expect(afinarWhatsappDeMeta(d.canal, d)).toBe('meta_whatsapp');
  });
  it('sin él, un WhatsApp normal sigue siendo WhatsApp', () => {
    const d = webhookLeadSchema.parse({ nombre: 'Prueba', telefono: '+34600000000', canal: 'whatsapp' });
    expect(afinarWhatsappDeMeta(d.canal, d)).toBe('whatsapp');
  });
});
