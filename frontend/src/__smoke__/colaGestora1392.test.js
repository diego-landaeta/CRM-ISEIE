// Tanda 8 (#1392): en la Cola del día el nombre de la gestora sale en CADA fila
// que tenga alguien asignado, igual que en el 360 (Diego, 24/09: «debe salir su
// nombre de la gestora claramente»). Antes solo salía a quien miraba «Todo el
// equipo», así que la gestora no veía de parte de quién llamaba en «Tu día».
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const fuente = readFileSync(resolve(process.cwd(), 'src/modules/proceso/pages/ColaDelDiaPage.tsx'), 'utf8');

describe('Cola del día · de quién es cada fila (#1392)', () => {
  it('el nombre de la gestora no depende de ser admin ni del filtro', () => {
    const lineas = fuente.split(/\r?\n/).filter((l) => /\bp\.gestora\b/.test(l) && l.includes('&&'));
    expect(lineas.length).toBeGreaterThan(0);
    for (const l of lineas) expect(l).not.toMatch(/esAdmin|gestoraId/);
  });
  it('va destacado, no en gris como el resto de la columna', () => {
    const i = fuente.indexOf('{p.gestora && (');
    expect(i).toBeGreaterThan(-1);
    expect(fuente.slice(i, i + 200)).toMatch(/font-medium text-foreground/);
  });
});
