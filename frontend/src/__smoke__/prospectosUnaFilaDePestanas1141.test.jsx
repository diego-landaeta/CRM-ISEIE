// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useContext } from 'react';
import { createPortal } from 'react-dom';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Rediseño (CRM-ISEIE#1141, QA ronda 5) · Prospectos salía con dos filas de
 * pestañas: arriba «Lista · Proceso comercial · Convocatorias · Pipeline» (las de
 * la entrada del menú) y debajo otra «Lista · Equipo» (las de la propia lista).
 * Como en el 360: una sola fila, «Lista · Equipo · Proceso comercial ·
 * Convocatorias · Pipeline», sin perder ninguna.
 */

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 }, permissions: {} }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/components/layout/Sidebar', () => ({
  esSoloColaboraciones: () => false,
  construirNavSections: () => [],
  rutaPermitida: () => true,
  RUTA_HOY: '/dashboard',
  pestanasDeLaRuta: () => ({
    entrada: { label: 'Prospectos' },
    esGrupo: true,
    pestanas: [
      { label: 'Lista', to: '/leads', end: true },
      { label: 'Proceso comercial', to: '/leads/proceso' },
      { label: 'Convocatorias', to: '/leads/convocatorias' },
      { label: 'Pipeline', to: '/leads/pipeline' },
    ],
  }),
}));

const { ProveedorPestanasDelMenu, BarraDePestanasDelMenu } = await import('@/shared/components/layout/PestanasDelMenu');
const { HuecoPestanas } = await import('@/modules/leads/lib/huecoPestanas');
const { default: ProspectosLayout } = await import('@/modules/leads/pages/ProspectosLayout');

/** Lo que hace la lista con sus pestañas (LeadsPage): al hueco si lo hay; si no, debajo. */
function ListaDePrueba() {
  const hueco = useContext(HuecoPestanas);
  const pestanas = (
    <div role="tablist" aria-label="Vista de prospectos">
      <button type="button" role="tab">Lista</button>
      <button type="button" role="tab">Equipo</button>
    </div>
  );
  return hueco ? createPortal(pestanas, hueco) : pestanas;
}

afterEach(cleanup);

describe('Prospectos: una sola fila de pestañas (CRM-ISEIE#1141)', () => {
  it('Lista y Equipo entran en la fila de la entrada, sin repetir «Lista»', () => {
    // Como en AppLayout: la barra de la entrada encima del contenido, y la pantalla debajo.
    render(
      <MemoryRouter initialEntries={['/leads']}>
        <ProveedorPestanasDelMenu>
          <BarraDePestanasDelMenu />
          <ProspectosLayout><ListaDePrueba /></ProspectosLayout>
        </ProveedorPestanasDelMenu>
      </MemoryRouter>,
    );
    const filas = document.querySelectorAll('nav');
    expect(filas).toHaveLength(1);
    const fila = within(filas[0]);
    expect(fila.getAllByText('Lista')).toHaveLength(1);
    expect(screen.getAllByText('Lista')).toHaveLength(1);
    // Ninguna se pierde, y en el orden del 360.
    const textos = Array.from(filas[0].querySelectorAll('a, button')).map((n) => n.textContent.trim());
    expect(textos).toEqual(['Lista', 'Equipo', 'Proceso comercial', 'Convocatorias', 'Pipeline']);
  });

  it('la ruta /leads pinta la lista dentro de ProspectosLayout', () => {
    const app = fs.readFileSync(path.resolve(__dirname, '..', 'App.jsx'), 'utf8');
    expect(app).toMatch(/<Route path="\/leads" element=\{<ProspectosLayout><LeadsPage \/><\/ProspectosLayout>\} \/>/);
  });
});
