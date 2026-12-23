import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { firmaValida } from '../src/modules/whatsapp-cloud/whatsapp-cloud.firma.js';
import { config, instanciaDe, listaParaRecibir } from '../src/modules/whatsapp-cloud/whatsapp-cloud.config.js';

const secreto = 'app-secret-de-prueba';
function firmar(cuerpo) {
  return 'sha256=' + crypto.createHmac('sha256', secreto).update(Buffer.from(cuerpo)).digest('hex');
}

describe('firma del webhook de Meta', () => {
  it('acepta una firma correcta sobre el cuerpo en crudo', () => {
    const cuerpo = JSON.stringify({ hola: 'mundo' });
    expect(firmaValida(Buffer.from(cuerpo), firmar(cuerpo), secreto)).toBe(true);
  });

  it('rechaza si el cuerpo cambia un solo byte', () => {
    const firma = firmar('{"a":1}');
    expect(firmaValida(Buffer.from('{"a":2}'), firma, secreto)).toBe(false);
  });

  it('rechaza sin App Secret, sin cabecera o con otro prefijo', () => {
    const cuerpo = '{}';
    expect(firmaValida(Buffer.from(cuerpo), firmar(cuerpo), '')).toBe(false);
    expect(firmaValida(Buffer.from(cuerpo), '', secreto)).toBe(false);
    expect(firmaValida(Buffer.from(cuerpo), 'sha1=loquesea', secreto)).toBe(false);
  });
});

describe('configuración de la API oficial', () => {
  it('lee el mapa de líneas y cae en la única si no hay mapa', () => {
    const cfg = config({ WA_CLOUD_INSTANCIAS: '{"111":"crm-u7"}', WA_CLOUD_INSTANCIA: 'crm-u1' });
    expect(instanciaDe('111', cfg)).toBe('crm-u7');
    expect(instanciaDe('otro', cfg)).toBe('crm-u1');   // cae en la única
  });

  it('lista para recibir solo con verify token y app secret', () => {
    expect(listaParaRecibir(config({ WA_CLOUD_VERIFY_TOKEN: 't', WA_CLOUD_APP_SECRET: 's' }))).toBe(true);
    expect(listaParaRecibir(config({ WA_CLOUD_VERIFY_TOKEN: 't' }))).toBe(false);
  });

  it('un WA_CLOUD_INSTANCIAS roto no rompe la configuración', () => {
    const cfg = config({ WA_CLOUD_INSTANCIAS: '{esto no es json' });
    expect(cfg.mapaInstancias).toEqual({});
  });
});
