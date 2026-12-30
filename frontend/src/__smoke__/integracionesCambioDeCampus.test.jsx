// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';

/**
 * Integraciones · cambiar de campus antes de que conteste el primero.
 *
 * El aviso «ya no acepta el token» abre la página con un campus y cambia al suyo al momento. Si la
 * respuesta del primero llegaba después, pisaba la del segundo: la tarjeta enseñaba (y ponía en el
 * formulario) la dirección y el estado de otro campus, y «Guardar» los habría escrito en este.
 */
vi.mock('@/shared/lib/enPruebas', async (importOriginal) => ({ ...(await importOriginal()), SOLO_EN_PRUEBAS: false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'superadmin' }, permissions: null }) }));
const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: { get: api.get, put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => false }) }));
const campus = vi.hoisted(() => ({ activo: null }));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: campus.activo, isAllProjects: false, activeIssuerId: null }),
}));

const { default: IntegrationsPage } = await import('@/modules/accounting/pages/IntegrationsPage');

const UNO = { id: 1, nombre: 'Campus Uno', type: 'crm' };
const DOS = { id: 2, nombre: 'Campus Dos', type: 'crm' };
const conexion = (provider, n, config) => ({
  success: true,
  data: { provider, active: true, has_secret: true, secret_preview: 'abcd…wxyz', config_public: config(n), last_test_status: 'success' },
});
const CASOS = [
  ['moodle', (n) => ({ url: `https://campus-${n}.example` }), 'https://campus-1.example', 'https://campus-2.example'],
  ['brevo', (n) => ({ from_email: `avisos@campus-${n}.example`, from_name: '' }), 'avisos@campus-1.example', 'avisos@campus-2.example'],
];

const valores = () => [...document.querySelectorAll('input')].map((i) => i.value);

describe('Integraciones: la respuesta tardía de otro campus no pisa la del elegido', () => {
  beforeEach(() => { api.get.mockReset(); campus.activo = UNO; });

  it.each(CASOS)('%s', async (provider, config, delUno, delDos) => {
    let contestarUno;
    api.get.mockImplementation((url) => {
      if (url === `/integrations/${provider}?projectId=1`) return new Promise((r) => { contestarUno = () => r(conexion(provider, 1, config)); });
      if (url === `/integrations/${provider}?projectId=2`) return Promise.resolve(conexion(provider, 2, config));
      return Promise.resolve({ success: true, data: null });
    });
    const { rerender } = render(<IntegrationsPage />);
    await waitFor(() => expect(contestarUno).toBeTruthy());
    campus.activo = DOS;
    rerender(<IntegrationsPage />);
    await waitFor(() => expect(valores()).toContain(delDos));
    await act(async () => { contestarUno(); });
    expect(valores()).toContain(delDos);
    expect(valores()).not.toContain(delUno);
  });
});
