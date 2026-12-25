import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * CRM-ISEIE#1208 · Pagos de Stripe a 375 px: «Desde / Hasta» sobresalía 27 px porque los dos
 * campos de fecha iban en una fila sin salto. Ahora el periodo es un desplegable
 * (`SelectorPeriodo`) y, con «Elegir fechas», las dos casillas van en un solo campo (`EntreFechas`). En el móvil, los
 * filtros van en una tira que se desliza por dentro (`TIRA_FILTROS`), sin ensanchar la página;
 * desde 640 px, la fila baja de línea. Cada campo lleva su nombre.
 */
const leer = (f) => readFileSync(resolve(__dirname, '..', f), 'utf8');
const pagina = leer('modules/accounting/pages/StripePaymentsPage.tsx');
const src = leer('shared/components/ui/SelectorPeriodo.tsx');
const fechas = leer('shared/components/ui/EntreFechas.tsx');
const barra = leer('shared/components/ui/BarraFiltros.tsx');
const tira = leer('shared/components/ui/FilaFiltros.tsx');

describe('Pagos de Stripe: filtro de fechas en el móvil', () => {
  it('la pantalla usa el selector de periodo, y no casillas sueltas', () => {
    expect(pagina).toMatch(/<SelectorPeriodo id="stripe"/);
    expect(pagina).not.toMatch(/type="date"/);
  });
  it('el bloque de «Desde / Hasta» se encoge y, si no cabe, desliza en su tira sin ensanchar la página', () => {
    expect(src).toMatch(/<EntreFechas\b/);
    expect(fechas).toMatch(/const campo = '[^']*\bmin-w-0\b/);
    expect(fechas.match(/type="date"[\s\S]*?className=\{campo\}/g)).toHaveLength(2);
    // La fila que lo contiene: la barra pone el `extra` en la tira, que desliza en el móvil; en el PC sus controles van en la misma fila que los demás.
    const fila = /className=\{?(?:cn\()?['"]([^'"]*)['"][^>]*>\s*\{extra\}/.exec(barra);
    expect(fila).not.toBeNull();
    expect(fila[1].split(/\s+/)).toContain('sm:contents');
    expect(barra).toMatch(/className=\{cn\([^)]*TIRA_FILTROS/);
    expect(tira).toMatch(/TIRA_FILTROS = '[^']*max-sm:overflow-x-auto/);
  });
  it('cada campo de fecha lleva su nombre', () => {
    expect(src).toMatch(/idDesde=\{`\$\{id\}-desde`\} idHasta=\{`\$\{id\}-hasta`\}/);
    expect(fechas).toMatch(/id=\{idDesde\} aria-label=\{nombreDesde\}/);
    expect(fechas).toMatch(/id=\{idHasta\} aria-label=\{nombreHasta\}/);
  });
});
