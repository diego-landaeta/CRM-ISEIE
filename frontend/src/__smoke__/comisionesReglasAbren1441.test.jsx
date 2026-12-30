// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/* Gemela de CRM#1441 · «Nueva regla» y «Configurar reglas» llevaban a Roles, donde no hay reglas de comisión. */
const permisos = vi.hoisted(() => ({ v: new Set() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => permisos.v.has(k) }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'admin' } }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: null }) }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => vi.fn() }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn().mockResolvedValue({ success: true, data: [] }) } }));
vi.mock('@/modules/commissions/components/RulesDialog', () => ({ default: () => <p>ventana de reglas</p> }));
const { default: CommissionsPage } = await import('@/modules/commissions/pages/CommissionsPage');
const pinta = () => render(<MemoryRouter><CommissionsPage /></MemoryRouter>);

describe('Reglas de comisión', () => {
  beforeEach(() => { cleanup(); });
  it.each(['Nueva regla', 'Configurar reglas'])('«%s» abre su ventana', async (nombre) => {
    permisos.v = new Set(['commissions.reglas']);
    pinta();
    fireEvent.click(await screen.findByRole('button', { name: nombre }));
    expect(await screen.findByText('ventana de reglas')).toBeTruthy();
  });
  it('sin el permiso no salen los botones y se dice quién las pone', async () => {
    permisos.v = new Set();
    pinta();
    expect(await screen.findByText(/Las reglas las pone quien tiene el permiso/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nueva regla' })).toBeNull();
  });
});
