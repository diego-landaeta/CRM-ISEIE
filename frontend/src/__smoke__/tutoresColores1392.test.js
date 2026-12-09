// Tanda 8 (#1392): las pantallas de tutores usan los colores del tema, como en
// el 360, y no tonos sueltos de la paleta (amber-100, emerald-600…), que no
// siguen al tema ni al modo oscuro.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PANTALLAS = [
  'modules/tutores/pages/TutoresPage.tsx',
  'modules/tutores/pages/MisCursosPage.tsx',
  'modules/tutores/pages/FormacionesSinTutorPage.tsx',
  'modules/tutores/pages/ComisionesTutoresPage.tsx',
];
const SUELTO = /\b(?:bg|text|border|ring)-(?:amber|emerald|red|sky|violet|blue|green|yellow|orange|rose|purple)-\d{2,3}\b/g;

describe('Tutores · colores del tema (#1392)', () => {
  it.each(PANTALLAS)('%s no tiene colores sueltos', (ruta) => {
    const fuente = readFileSync(resolve(process.cwd(), 'src', ruta), 'utf8');
    expect(fuente.match(SUELTO) || []).toEqual([]);
  });
});
