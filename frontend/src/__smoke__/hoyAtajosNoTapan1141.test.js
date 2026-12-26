import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * CRM-ISEIE#1141 · QA ronda 5: en «Hoy», el botón redondo de los atajos (fijo abajo
 * a la derecha) tapaba la última línea de lo que quedaba debajo. Primero se le
 * reservó sitio al final de Hoy (96 px en el PC); era un remedio a medias, porque
 * seguía tapando la esquina de todas las pantallas y en el móvil quedaba detrás de la
 * barra inferior. Ahora el rayo no flota: va en el pie del menú lateral y en el «Más»
 * (lo prueba atajosEnElPie1141.test.jsx). Hoy ya no necesita el relleno de más.
 */
const leer = (r) => readFileSync(resolve(__dirname, '..', r), 'utf8');

describe('Hoy: los atajos no tapan nada al final', () => {
  it('ningún botón de atajos flota en la esquina', () => {
    expect(leer('shared/components/layout/AppLayout.jsx')).not.toMatch(/<ShortcutsFAB|<BotonAtajos/);
    expect(leer('shared/components/layout/BotonAtajos.jsx')).not.toMatch(/\bfixed bottom-/);
  });

  it('el último bloque de Hoy ya no reserva el sitio del botón', () => {
    const hoy = leer('shared/pages/DashboardPage.jsx');
    // Desde la pasada 3 (gemela de CRM#1441) el bloque es plano (BLOQUES_PLANOS): cada
    // hijo lleva su propio relleno y el contenedor no reserva nada abajo.
    // Entre el contenedor y el primer bloque puede ir un comentario y la condición del
    // permiso de «Productos vendidos» (QA ronda 7).
    const ultimo = /<div className=\{`([^`]*)`\}>(?:\s|\{\/\*[\s\S]*?\*\/\}|\{can\('ventas\.view'\) && \()*<div data-recorrido="hoy-plegados">/.exec(hoy)[1];
    expect(ultimo).toContain('${BLOQUES_PLANOS}');
    expect(ultimo).not.toMatch(/(?:^|\s)(?:lg:)?pb-\d+(?:\s|$)/);
  });
});
