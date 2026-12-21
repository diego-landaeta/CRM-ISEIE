import { describe, it, expect } from 'vitest';
import { formarCodigoApp, saludDe } from './appEscritorio.api';

// CRM#1572: el código que se pega en la app de escritorio. La app lo lee con
// `leerCodigo` (src/codigo.js de su repo): `wacrm1.` + base64url de {u, k}.
describe('el código de la app de escritorio', () => {
  const CLAVE = `wap_${'Ab9_-'.repeat(9)}`;
  const leer = (c: string) => JSON.parse(Buffer.from(c.slice('wacrm1.'.length), 'base64url').toString('utf8'));

  it('lleva la dirección de la API y la clave, sin barra final', () => {
    const c = formarCodigoApp('https://360crm.tech/crm/api/', CLAVE);
    expect(c).toMatch(/^wacrm1\.[A-Za-z0-9_-]+$/);
    expect(leer(c)).toEqual({ u: 'https://360crm.tech/crm/api', k: CLAVE });
  });

  it('una dirección con acentos o eñes no rompe el código', () => {
    expect(leer(formarCodigoApp('https://crm.ñandú.test/api', CLAVE)).u).toBe('https://crm.ñandú.test/api');
  });
});

describe('cómo va la app de alguien', () => {
  const ahora = new Date('2026-12-20T10:00:00Z');
  const base = { prefijo: 'wap_abcdef', vinculada: true, ultimo_latido_at: '2026-12-20T09:30:00Z', ultimo_envio_at: '2026-12-19T23:51:00Z' };
  it('al día, atrasada, callada, sin vincular, pendiente y sin app', () => {
    expect(saludDe(base, ahora)).toBe('al_dia');
    expect(saludDe({ ...base, ultimo_envio_at: '2026-12-18T10:00:00Z' }, ahora)).toBe('atrasada');
    expect(saludDe({ ...base, ultimo_envio_at: null, ultimo_latido_at: '2026-12-17T10:00:00Z' }, ahora)).toBe('callada');
    expect(saludDe({ ...base, vinculada: false }, ahora)).toBe('sin_vincular');
    expect(saludDe({ ...base, prefijo: null }, ahora)).toBe('sin_app');
    expect(saludDe({ ...base, ultimo_latido_at: null, ultimo_envio_at: null }, ahora)).toBe('pendiente');
  });
});
