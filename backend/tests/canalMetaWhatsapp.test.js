import { describe, it, expect } from 'vitest';
import { afinarWhatsappDeMeta, categoriaDelCanal, categoriaEnSql } from '../src/modules/leads/canal.js';
import { resumenParaElAviso } from '../src/modules/leads/aviso-formulario.js';
import { POR_WHATSAPP } from '../src/shared/utils/origenDelLead.js';

describe('Meta · WhatsApp: el WhatsApp que trae un anuncio de Meta', () => {
  it.each([
    ['UTM de pago de Facebook', { utm_source: 'fb', utm_medium: 'paid' }],
    ['UTM de pago de Audience Network, con mayúsculas', { utm_source: 'AN', utm_medium: 'Paid' }],
    ['UTM solo en la dirección', { landing_url: 'https://iseie.com/x/?utm_source=ig&utm_medium=paid' }],
    ['clic de un anuncio a WhatsApp', { ctwa_clid: 'ARxx' }],
    ['anuncio reconocido', { origenMeta: { meta_ad_id: '1' } }],
  ])('%s → meta_whatsapp', (_, datos) => {
    expect(afinarWhatsappDeMeta('whatsapp', datos)).toBe('meta_whatsapp');
  });

  it.each([
    ['sin ninguna pista', {}],
    ['enlace sin pagar de Instagram, aunque lleve fbclid', { utm_source: 'ig', utm_medium: 'social', landing_url: 'https://iseie.com/?fbclid=a' }],
    ['ChatGPT', { utm_source: 'chatgpt.com' }],
    ['anuncio de Google', { utm_source: 'google', utm_medium: 'cpc' }],
    ['dirección que no se puede leer', { landing_url: 'no es una url' }],
  ])('%s → sigue en whatsapp', (_, datos) => {
    expect(afinarWhatsappDeMeta('whatsapp', datos)).toBe('whatsapp');
  });

  it('no toca otros canales', () => {
    for (const c of ['meta_ads', 'organico', 'directo', null]) {
      expect(afinarWhatsappDeMeta(c, { utm_source: 'fb', utm_medium: 'paid', ctwa_clid: 'x' })).toBe(c);
    }
  });

  it('cuenta como Pago Meta; el WhatsApp sin anuncio, no', () => {
    expect(categoriaDelCanal('meta_whatsapp')).toBe('pago_meta');
    expect(categoriaDelCanal('whatsapp')).toBe('otros');
    expect(categoriaEnSql('c')).toContain("WHEN 'meta_whatsapp' THEN 'pago_meta'");
  });

  it('para la gestora sigue siendo alguien que escribió por WhatsApp', () => {
    expect(resumenParaElAviso({ canal_detectado: 'meta_whatsapp' }).porWhatsapp).toBe(true);
    expect(POR_WHATSAPP('l')).toContain("'meta_whatsapp'");
  });
});
