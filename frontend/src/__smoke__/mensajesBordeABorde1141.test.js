import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * CRM-ISEIE#1141 · QA ronda 1 (gemela de CRM#1523): Mensajes era 8 px más ancha que la
 * pantalla a 1280. Va de borde a borde anulando el relleno del contenido con márgenes
 * negativos, y el rediseño quitó el `xl:p-8` del <main> pero Mensajes seguía con `xl:-m-8`.
 * Los dos tienen que ir a la par.
 */
const leer = (r) => readFileSync(resolve(__dirname, '..', r), 'utf8');

describe('Mensajes de borde a borde', () => {
  it('anula exactamente el relleno del contenido, en cada tamaño', () => {
    const main = /<main[\s\S]*?className="([^"]+)"/.exec(leer('shared/components/layout/AppLayout.jsx'))[1];
    const msg = /className="(-m-4[^"]*)"/.exec(leer('modules/messages/pages/MessagesPage.tsx'))[1];
    const rellenos = (c, re) => [...c.matchAll(re)].map((m) => (m[1] || '') + m[2]).sort();
    expect(rellenos(msg, /(?:^|\s)((?:sm|md|lg|xl):)?-m-(\d+)/g))
      .toEqual(rellenos(main, /(?:^|\s)((?:sm|md|lg|xl):)?p-(\d+)/g));
  });
});
