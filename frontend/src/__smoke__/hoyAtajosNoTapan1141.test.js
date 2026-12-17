import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * CRM-ISEIE#1141 · QA ronda 5: en «Hoy», el botón redondo de los atajos (fijo abajo
 * a la derecha) tapaba la última línea de lo que quedaba debajo, y al bajar del todo
 * no había forma de sacarlo de ahí. «Hoy» va de borde a borde y anula el relleno del
 * contenido; su último bloque tiene que dejar abajo, en el PC, al menos el sitio que
 * ocupa el botón (su distancia al borde más su alto), y un poco de aire.
 * En el móvil el botón queda detrás de la barra inferior, que ya tiene su hueco.
 */
const leer = (r) => readFileSync(resolve(__dirname, '..', r), 'utf8');
const px = (n) => Number(n) * 4; // escala de Tailwind: 1 = 4 px

describe('Hoy: los atajos flotantes no tapan nada al final', () => {
  it('el último bloque reserva abajo el alto del botón y su margen', () => {
    const fab = leer('shared/components/ui/ShortcutsFAB.jsx');
    const abajo = px(/lg:bottom-(\d+)/.exec(fab)[1]);
    const alto = px(/<button[\s\S]*?className=\{`[^`]*\bh-(\d+)\b/.exec(fab)[1]);
    const hoy = leer('shared/pages/DashboardPage.jsx');
    const ultimo = /<div className="([^"]*)">\s*<div data-recorrido="hoy-plegados">/.exec(hoy)[1];
    const pb = /(?:^|\s)lg:pb-(\d+)(?:\s|$)/.exec(ultimo) || /(?:^|\s)lg:p-(\d+)(?:\s|$)/.exec(ultimo);
    expect(px(pb[1])).toBeGreaterThanOrEqual(abajo + alto + 16);
  });
});
