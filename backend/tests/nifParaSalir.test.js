import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * 09/12/2026 · Sin DNI se trabaja; sin DNI no sale (Diego).
 *
 * La regla de `nif-para-salir.js`, sin base de datos: qué cuenta como «sin
 * DNI» y qué responde. Y que el envío automático la mira antes de mandar el PDF
 * (la prueba con base, en facturaFechaDelCobro.test.js).
 *
 *   npx vitest run tests/nifParaSalir.test.js
 */

const { faltaNifCliente, exigirNifParaSalir, FALTAN_DATOS_FISCALES, AVISO_FALTAN_DATOS_FISCALES } =
  await import('../src/modules/invoices/nif-para-salir.js');
const { NIF_ESTRICTO_DESDE } = await import('../src/shared/utils/nifCliente.js');

const NUEVA = new Date(NIF_ESTRICTO_DESDE.getTime() + 3600e3).toISOString();
const VIEJA = new Date(NIF_ESTRICTO_DESDE.getTime() - 86400e3).toISOString();
const factura = (extra) => ({ id: 1, codigo: '2026/0001', tipo: 'normal', estado: 'pagada', cliente_pais: 'España', ...extra });

describe('09/12 · ¿le falta el DNI para salir?', () => {
  it('vacío o «—»: falta, nueva o vieja', () => {
    for (const created_at of [NUEVA, VIEJA]) {
      expect(faltaNifCliente(factura({ cliente_nif: '', created_at }))).toBe(true);
      expect(faltaNifCliente(factura({ cliente_nif: '—', created_at }))).toBe(true);
      expect(faltaNifCliente(factura({ cliente_nif: null, created_at }))).toBe(true);
    }
  });

  it('de relleno: falta en las nuevas (CRM#1396); en las viejas, como hasta ahora', () => {
    expect(faltaNifCliente(factura({ cliente_nif: '00000000T', created_at: NUEVA }))).toBe(true);
    expect(faltaNifCliente(factura({ cliente_nif: '0000', created_at: VIEJA }))).toBe(false);
  });

  it('válido: no falta', () => {
    expect(faltaNifCliente(factura({ cliente_nif: '48392017V', created_at: NUEVA }))).toBe(false);
  });
});

describe('09/12 · exigirNifParaSalir', () => {
  it('sin DNI: 409 FALTAN_DATOS_FISCALES con el aviso', () => {
    let err;
    try { exigirNifParaSalir(factura({ cliente_nif: '—', created_at: NUEVA })); } catch (e) { err = e; }
    expect(err).toMatchObject({ statusCode: 409, code: FALTAN_DATOS_FISCALES });
    expect(err.message).toContain(AVISO_FALTAN_DATOS_FISCALES);
    expect(AVISO_FALTAN_DATOS_FISCALES).toBe('Faltan los datos fiscales del cliente (DNI/NIF): complétalos para descargarla o enviarla.');
  });

  it('con DNI, un borrador o una proforma: pasa', () => {
    expect(() => exigirNifParaSalir(factura({ cliente_nif: '48392017V', created_at: NUEVA }))).not.toThrow();
    expect(() => exigirNifParaSalir(factura({ cliente_nif: '—', estado: 'borrador' }))).not.toThrow();
    expect(() => exigirNifParaSalir(factura({ cliente_nif: '—', tipo: 'proforma' }))).not.toThrow();
  });

  it('el envío automático la mira antes de mandar el PDF', () => {
    const src = readFileSync(new URL('../src/modules/factura-automatica/factura-automatica.service.js', import.meta.url), 'utf8');
    const antes = src.slice(0, src.indexOf('generatePDF(inv.id)'));
    expect(antes).toMatch(/faltaNifCliente\(inv\)/);
  });
});
