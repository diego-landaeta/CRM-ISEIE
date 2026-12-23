import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * CRM-ISEIE#1208 · Pagos de Stripe a 375 px: «Desde / Hasta» sobresalía 27 px porque los dos
 * campos de fecha iban en una fila sin salto. En el 360 ya bajan de línea (`flex-wrap`) y
 * cada etiqueta va unida a su campo; aquí, igual.
 */
const src = readFileSync(resolve(__dirname, '..', 'modules/accounting/pages/StripePaymentsPage.tsx'), 'utf8');

describe('Pagos de Stripe: filtro de fechas en el móvil', () => {
  it('el bloque de «Desde / Hasta» baja de línea si no cabe', () => {
    const bloque = /<div className="([^"]*)">\s*<label[^>]*>Desde<\/label>/.exec(src);
    expect(bloque).not.toBeNull();
    expect(bloque[1].split(/\s+/)).toContain('flex-wrap');
  });
  it('cada etiqueta va unida a su campo', () => {
    expect(src).toMatch(/htmlFor="stripe-desde"[\s\S]*id="stripe-desde"/);
    expect(src).toMatch(/htmlFor="stripe-hasta"[\s\S]*id="stripe-hasta"/);
  });
});
