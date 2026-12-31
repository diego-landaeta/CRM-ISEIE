// @vitest-environment jsdom
// «Emitir factura» en Conciliación lleva a la cola de facturación. En ISEIE
// fallaba («switchProject is not a function»): aquí el campus es único y el
// contexto no lo daba. Se prueba con el ProjectProvider de verdad.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const get = vi.fn();
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => get(...a), post: vi.fn() }, APP_BASE_URL: '/' }));
vi.mock('@/contexts/AuthContext', () => {
  const campus = { id: 10, nombre: 'Campus de prueba' };
  const valor = { activeProject: campus, projects: [campus], user: { id: 1, role: 'admin' }, tienePermiso: () => true };
  return { useAuth: () => valor };
});
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));

import { ProjectProvider, useProjectContext } from '@/contexts/ProjectContext';
import ConciliacionFacturasPage from '@/modules/accounting/pages/ConciliacionFacturasPage';

const cobro = { id: 5, project_id: 10, campus: 'Campus de prueba', cliente: 'Persona Ejemplo', conversion_id: 7, producto: null, importe: 100, fecha: '2026-12-01', candidatas: [], en_cola: true };

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue({ success: true, data: {
    resumen: { facturas: 0, cobros: 1, importe_facturas: 0, importe_cobros: 100, seguras: 0, importe_seguras: 0, facturas_sin_cobro: 0, cobros_sin_factura: 1 },
    facturas: [], cobros: [cobro], facturas_sin_cobro: [], cobros_sin_factura: [cobro],
  } });
});

describe('Conciliación con un solo campus', () => {
  it('«Emitir factura» lleva a la cola de facturación', async () => {
    render(
      <MemoryRouter initialEntries={['/accounting/conciliacion']}>
        <ProjectProvider>
          <Routes>
            <Route path="/accounting/conciliacion" element={<ConciliacionFacturasPage />} />
            <Route path="/accounting/facturas" element={<p>Cola de facturación</p>} />
          </Routes>
        </ProjectProvider>
      </MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /^Emitir factura/ }));
    expect(await screen.findByText('Cola de facturación')).toBeTruthy();
  });

  it('el contexto da siempre «cambiar de campus», aunque no haga nada', () => {
    let ctx;
    function Lee() { ctx = useProjectContext(); return null; }
    render(<ProjectProvider><Lee /></ProjectProvider>);
    expect(() => ctx.switchProject(10)).not.toThrow();
    expect(ctx.activeProject.id).toBe(10);
  });
});
