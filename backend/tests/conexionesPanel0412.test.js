import { describe, it, expect } from 'vitest';
import { resultadoComoEstado, conGoogle, DE_GOOGLE } from '../src/modules/integrations/conexiones.js';

/**
 * Panel de conexiones (Diego, 04/12/2026). `GET /integrations/conexiones` junta
 * en cada campus lo de `project_integrations` y lo de Google, que vive en
 * `api_credentials`: antes el resumen de «Todos» no enseñaba Google.
 */
describe('panel de conexiones · servidor', () => {
  it('el resultado de la prueba de Google se lee como el de las demás conexiones', () => {
    expect(resultadoComoEstado('ok')).toBe('success');
    expect(resultadoComoEstado('error')).toBe('error');
    expect(resultadoComoEstado('Google ha contestado con un error')).toBe('error');
    expect(resultadoComoEstado(null)).toBeNull();
    expect(resultadoComoEstado(undefined)).toBeNull();
  });

  it('las claves de Google son las del panel', () => {
    expect(DE_GOOGLE).toEqual({ google_analytics: 'ga4', gsc: 'gsc', google_ads: 'google_ads' });
  });

  it('cada campus recibe solo sus conexiones de Google, sin perder las suyas', () => {
    const campus = [
      { id: 4, nombre: 'ICTESS', integraciones: [{ provider: 'stripe', has_secret: true }] },
      { id: 5, nombre: 'ISEF', integraciones: [] },
    ];
    const google = [
      { project_id: 4, provider: 'ga4', has_secret: true, last_test_status: 'success', last_test_at: null },
      { project_id: 6, provider: 'gsc', has_secret: true, last_test_status: null, last_test_at: null },
    ];
    const r = conGoogle(campus, google);
    expect(r[0].integraciones.map((i) => i.provider)).toEqual(['stripe', 'ga4']);
    expect(r[0].integraciones[1]).not.toHaveProperty('project_id');
    expect(r[1].integraciones).toEqual([]);
    // No toca lo que recibe.
    expect(campus[0].integraciones).toHaveLength(1);
  });
});
