// QA de la #1412, ronda 5: ahora que las reglas generales se ven, en el móvil
// seguían sin poder cambiarse ni borrarse: el formulario se salía 77 px de la
// pantalla («Añadir regla» quedaba fuera) y el botón de borrar solo aparecía al
// pasar el ratón. Mismas líneas que en la #1413, para que las dos se fusionen
// sin choque.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const src = fs.readFileSync(path.join(__dirname, '..', 'modules/commissions/components/RulesDialog.tsx'), 'utf8');

describe('diálogo de Reglas en el móvil (#1412)', () => {
  it('«Base de cálculo» no pide cuatro columnas donde hay una', () => {
    expect(src).not.toMatch(/className="col-span-4"/);
  });
  it('el botón de borrar se ve sin ratón, tiene nombre y alto para el dedo', () => {
    const boton = /<button[^>]*onClick=\{\(\) => handleDelete\(r\.id\)\}[^>]*>/.exec(src)?.[0] || '';
    expect(boton).toMatch(/type="button"/);
    expect(boton).toMatch(/h-8 w-8/);
    expect(boton).not.toMatch(/(^|\s|")opacity-0/);
    expect(boton).toMatch(/sm:opacity-0/);
    expect(boton).toMatch(/focus-visible:opacity-100/);
  });
  it('la regla general se nombra «todas las ventas», no «null»', () => {
    expect(src).toMatch(/Eliminar la regla de \$\{r\.user_nombre\} en \$\{r\.product_nombre \|\| 'todas las ventas'\}/);
    expect(src).toMatch(/Porcentaje de \$\{r\.user_nombre\} en \$\{r\.product_nombre \|\| 'todas las ventas'\}/);
  });
  // Ronda 9 de QA: el «%» de la regla nueva solo tenía el marcador «%», que no es un nombre.
  it('el porcentaje de la regla nueva tiene nombre para el lector de pantalla', () => {
    const { readFileSync } = require('node:fs');
    const d = readFileSync('src/modules/commissions/components/RulesDialog.tsx', 'utf8');
    expect(d).toMatch(/placeholder="%" aria-label="Porcentaje de la regla nueva"/);
  });
});
