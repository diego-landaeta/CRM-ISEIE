import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/*
 * El botón flotante de tickets y la barra de abajo del móvil (CRM-ISEIE#1030).
 * En el móvil la esquina de abajo a la derecha es la de «Más» (la barra mide 4rem):
 * el botón la tapaba en el Manual. En el ordenador sigue en su esquina.
 */
const leer = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

describe('el botón de tickets en el móvil', () => {
  it('queda por encima de la barra de abajo y no tapa «Más»', () => {
    expect(leer('shared/components/layout/BarraInferior.jsx')).toMatch(/fixed inset-x-0 bottom-0[^"]*lg:hidden/);
    expect(leer('modules/soporte/components/TicketsLauncher.tsx'))
      .toMatch(/fixed bottom-5 right-5[^`]*max-lg:bottom-\[calc\(5rem\+env\(safe-area-inset-bottom\)\)\]/);
  });
});
