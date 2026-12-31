// Tanda 8 (#1392): en la Cola del día el nombre de la gestora sale en CADA fila
// que tenga alguien asignado, igual que en el 360 (Diego, 24/09: «debe salir su
// nombre de la gestora claramente»). Antes solo salía a quien miraba «Todo el
// equipo», así que la gestora no veía de parte de quién llamaba en «Tu día».
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const leer = (f) => readFileSync(resolve(process.cwd(), 'src/modules/proceso', f), 'utf8');
const pagina = leer('pages/ColaDelDiaPage.tsx');
// La fila es una pieza aparte desde #1030.
const fila = leer('components/FilaDeCola.tsx');

describe('Cola del día · de quién es cada fila (#1392)', () => {
  it('el nombre de la gestora no depende de ser admin ni del filtro', () => {
    expect(pagina).toMatch(/gestora=\{p\.gestora\}/);
    expect(fila).not.toMatch(/esAdmin|gestoraId/);
  });
  it('va destacado, no en gris como el resto de la columna', () => {
    const i = fila.indexOf('{gestora && <span');
    expect(i).toBeGreaterThan(-1);
    expect(fila.slice(i, i + 200)).toMatch(/font-medium text-foreground/);
  });
});
