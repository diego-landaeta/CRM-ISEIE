// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';

/**
 * CRM-ISEIE#879 · en «Buzones», el estado de la lectura de cada buzón: «Leyendo» o
 * «Falla desde … · motivo», con la última lectura buena y qué hacer. El aviso de
 * la campana trae aquí con el buzón señalado.
 */

vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));
vi.mock('@/shared/hooks/useDialogA11y', () => ({ useModalAccesible: () => {} }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ projects: [] }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'superadmin' } }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/modules/invoices/api/invoices.api', () => ({
  invoicesApi: { listIssuers: () => Promise.resolve({ success: true, data: [] }) },
}));

const estado = vi.hoisted(() => ({ buzones: [] }));
vi.mock('@/modules/correos/api/correos.api', () => ({
  correosApi: { buzones: () => Promise.resolve({ success: true, data: estado.buzones }) },
}));

import BuzonesDialog from '@/modules/correos/components/BuzonesDialog';

const hace = (min) => new Date(Date.now() - min * 60000).toISOString();
const base = {
  project_id: 1, project_nombre: 'CEDIA', empresa_id: null, empresa_nombre: null, empresa_sin_correo: null,
  configurada: true, recibidos: 12, ultimo_error: null, falla_desde: null, fallos_seguidos: 0,
  tipo_fallo: null, proximo_intento_at: null,
};

afterEach(cleanup);

beforeEach(() => {
  estado.buzones = [
    { ...base, id: 1, nombre: 'Soporte', direccion: 'soporte@x.com', ultimo_resultado: 'ok', ultima_lectura_at: hace(10), ultima_lectura_ok_at: hace(10) },
    {
      ...base, id: 2, nombre: 'Facturación', direccion: 'facturacion@x.com', ultimo_resultado: 'error',
      ultimo_error: 'El usuario o la contraseña no son correctos.', ultima_lectura_at: hace(30),
      ultima_lectura_ok_at: hace(3 * 60), falla_desde: hace(90), fallos_seguidos: 3, tipo_fallo: 'clave',
      proximo_intento_at: new Date(Date.now() + 60 * 60000).toISOString(),
    },
    {
      ...base, id: 3, nombre: 'Admisiones', direccion: 'admisiones@x.com', ultimo_resultado: 'error',
      ultimo_error: 'El servidor no contesta.', ultima_lectura_at: hace(5), ultima_lectura_ok_at: null,
      falla_desde: hace(35), fallos_seguidos: 2, tipo_fallo: 'conexion',
    },
  ];
});

describe('CRM-ISEIE#879 · el estado de cada buzón', () => {
  it('«Leyendo» el que va bien; «Falla desde … · motivo» el que no, con su última lectura buena', async () => {
    render(<BuzonesDialog onCerrar={() => {}} onCambio={() => {}} />);
    await screen.findByText('Facturación');
    expect(screen.getByText(/Leyendo · última lectura hace 10 min/)).toBeTruthy();
    expect(screen.getByText(/Falla desde el .* · El usuario o la contraseña no son correctos\./)).toBeTruthy();
    expect(screen.getByText(/Última lectura buena: hace 3 h · próximo intento:/)).toBeTruthy();
    expect(screen.getByText(/Falla desde el .* · El servidor no contesta\./)).toBeTruthy();
    expect(screen.getByText(/Última lectura buena: ninguna todavía/)).toBeTruthy();
  });

  it('qué hacer según el motivo: la contraseña nueva, o «Probar» y Hostinger', async () => {
    render(<BuzonesDialog onCerrar={() => {}} onCambio={() => {}} />);
    await screen.findByText('Facturación');
    expect(screen.getByRole('button', { name: 'escribe la nueva' })).toBeTruthy();
    expect(screen.getByText(/mira si Hostinger tiene una incidencia/)).toBeTruthy();
  });

  it('«escribe la nueva» abre el cambio de ese buzón, con la contraseña vacía', async () => {
    render(<BuzonesDialog onCerrar={() => {}} onCambio={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'escribe la nueva' }));
    expect(await screen.findByText('Cambiar «Facturación»')).toBeTruthy();
    expect(screen.getByPlaceholderText('Déjala en blanco para no cambiarla').value).toBe('');
  });

  it('desde el aviso, el buzón llega señalado', async () => {
    const { container } = render(<BuzonesDialog onCerrar={() => {}} onCambio={() => {}} senalado={2} />);
    await screen.findByText('Facturación');
    await waitFor(() => expect(container.querySelector('#buzon-2').className).toContain('ring-2'));
    expect(container.querySelector('#buzon-1').className).not.toContain('ring-2');
  });
});
