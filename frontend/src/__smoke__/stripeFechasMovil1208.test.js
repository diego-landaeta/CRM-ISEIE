import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * CRM-ISEIE#1208 · Pagos de Stripe a 375 px: «Desde / Hasta» sobresalía 27 px porque los dos
 * campos de fecha iban en una fila sin salto. Ahora el periodo es un desplegable
 * (`SelectorPeriodo`) y, con «Elegir fechas», las dos casillas se encogen y van dentro de una
 * fila que baja de línea (la de `BarraFiltros`); cada etiqueta va unida a su campo.
 */
const leer = (f) => readFileSync(resolve(__dirname, '..', f), 'utf8');
const pagina = leer('modules/accounting/pages/StripePaymentsPage.tsx');
const src = leer('shared/components/ui/SelectorPeriodo.tsx');
const barra = leer('shared/components/ui/BarraFiltros.tsx');

describe('Pagos de Stripe: filtro de fechas en el móvil', () => {
  it('la pantalla usa el selector de periodo, y no casillas sueltas', () => {
    expect(pagina).toMatch(/<SelectorPeriodo id="stripe"/);
    expect(pagina).not.toMatch(/type="date"/);
  });
  it('el bloque de «Desde / Hasta» se encoge y baja de línea si no cabe', () => {
    const bloque = /<div className="([^"]*)">\s*<label[^>]*>Desde<\/label>/.exec(src);
    expect(bloque).not.toBeNull();
    expect(bloque[1].split(/\s+/)).toContain('min-w-0');
    expect(src).toMatch(/const CAMPO = '[^']*\bmin-w-0\b/);
    expect(src.match(/type="date"[^>]*?=>[^>]*?className=\{CAMPO\}/g)).toHaveLength(2);
    // La fila que lo contiene: la barra pone el `extra` en un bloque con salto de línea.
    const fila = /className=\{?(?:cn\()?['"]([^'"]*)['"][^>]*>\s*\{extra\}/.exec(barra);
    expect(fila).not.toBeNull();
    expect(fila[1].split(/\s+/)).toContain('flex-wrap');
  });
  it('cada etiqueta va unida a su campo', () => {
    expect(src).toMatch(/htmlFor=\{`\$\{id\}-desde`\}[\s\S]*id=\{`\$\{id\}-desde`\}/);
    expect(src).toMatch(/htmlFor=\{`\$\{id\}-hasta`\}[\s\S]*id=\{`\$\{id\}-hasta`\}/);
  });
});
