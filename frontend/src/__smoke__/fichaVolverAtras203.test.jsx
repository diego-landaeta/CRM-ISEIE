// @vitest-environment jsdom
// Traída de MultiCRM (2.6.0). ISEIE no tiene un setup común de pruebas: el entorno,
// los matchers de jest-dom y la limpieza entre pruebas se ponen aquí.
import '@testing-library/jest-dom/vitest';
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';

despuesDeCada(limpiar);
if (typeof window !== 'undefined') {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia ??= () => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } });
}

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';

/*
  La flechita de arriba a la izquierda de la ficha (prueba de Diana del 30/10,
  #203 B): al abrir un prospecto desde la lista de actividad de Reportes, la
  ficha tiene que poder devolver a Reportes, no siempre a Prospectos.
*/

vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => false }) }));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'gestor' }, permissions: {} }) }));

const { default: FichaCabecera } = await import('@/modules/leads/components/lead-detail/FichaCabecera');

const lead = { id: 179, nombre: 'Pedro Sanz', estado: 'nuevo', created_at: null, proyecto_nombre: 'Psiko Aprende' };
const nada = () => {};
const Ficha = () => (
  <FichaCabecera lead={lead} isAdmin={false} onEstadoCambiado={nada} onConvertir={nada} onNota={nada}
    onRecordatorio={nada} onCorreo={nada} onReasignar={nada} onFusionar={nada} />
);

function Reportes() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate('/leads/179')}>Pedro Sanz en la lista</button>;
}

const rutas = (
  <Routes>
    <Route path="/informes" element={<Reportes />} />
    <Route path="/leads" element={<p>Lista de prospectos</p>} />
    <Route path="/leads/:id" element={<Ficha />} />
  </Routes>
);

describe('la flechita de la ficha', () => {
  it('desde Reportes, vuelve a Reportes', () => {
    render(<MemoryRouter initialEntries={['/informes']}>{rutas}</MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Pedro Sanz en la lista' }));
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la página anterior' }));
    expect(screen.getByRole('button', { name: 'Pedro Sanz en la lista' })).toBeInTheDocument();
  });

  it('con la ficha abierta directamente (sin página anterior), va a Prospectos (/leads en ISEIE)', () => {
    render(<MemoryRouter initialEntries={['/leads/179']}>{rutas}</MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la página anterior' }));
    expect(screen.getByText('Lista de prospectos')).toBeInTheDocument();
  });
});
