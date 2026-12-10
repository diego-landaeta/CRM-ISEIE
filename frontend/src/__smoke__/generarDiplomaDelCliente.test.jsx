// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

/*
  «Generar diploma» desde la ficha del cliente (Diego, 10/12/2026: «que puedan generarlo
  desde sus clientes, porque ellos no tienen Moodle»). Solo en un campus sin Moodle (Academia
  IA), con el permiso de emitir; abre «Nuevo diploma» con el campus, el cliente y la
  formación de su venta ya puestos, y crea la solicitud con ellos.
*/
const h = vi.hoisted(() => ({
  permisos: ['diplomas.emit'],
  toasts: [],
  nuevo: vi.fn(async () => ({ data: { matriculaId: 9, yaExistia: false, curso: 'Curso de IA de ejemplo', nombre: 'Laura Ejemplo' } })),
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => h.permisos.includes(k) }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: (t) => h.toasts.push(t), useToast: () => ({ toasts: [], addListener: () => () => {} }) }));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContextOpcional: () => ({ projects: [
    { id: 2, nombre: 'Psiko Aprende', slug: 'psiko-aprende' },
    { id: 5, nombre: 'ACADEMIA IA', slug: 'academia-ia' },
  ] }),
  useProjectContext: () => ({ activeProject: { id: 5 }, projects: [] }),
}));
vi.mock('@/modules/certifex/api/certifex.api', () => ({
  emisionesApi: {
    centros: async () => ({ data: [
      { codigo: 'PSIKO', nombre: 'Psiko Aprende', moodleUrl: 'https://psiko.test', logo: null, activo: true, cursos: 3 },
      { codigo: 'ACADEMIAIA', nombre: 'Academia IA', moodleUrl: null, logo: null, activo: true, cursos: 1 },
    ] }),
  },
  diplomasApi: {
    formaciones: async () => ({ data: { proyecto: { id: 5, nombre: 'ACADEMIA IA' }, motivo: null, formaciones: [
      { id: 77, nombre: 'Curso de IA de ejemplo', horas: 20, modulos: [], activa: true },
      { id: 78, nombre: 'Otro curso de ejemplo', horas: 10, modulos: [], activa: true },
    ] } }),
    nuevo: h.nuevo,
  },
}));

const { default: GenerarDiplomaDelCliente } = await import('@/modules/certifex/components/GenerarDiplomaDelCliente');

const LEAD = { id: 41, nombre: 'Laura Ejemplo', email: 'laura@ejemplo.test', telefono: null, project_id: 5 };
afterEach(() => { cleanup(); h.permisos = ['diplomas.emit']; h.toasts.length = 0; h.nuevo.mockClear(); });

describe('«Generar diploma» en la ficha del cliente', () => {
  it('en un campus sin Moodle (Academia IA) sale el botón', async () => {
    render(<GenerarDiplomaDelCliente lead={LEAD} ventas={[{ producto_contratado_id: 77 }]} />);
    expect(await screen.findByRole('button', { name: /Generar diploma/ })).toBeTruthy();
  });

  it('en un campus con Moodle (Psiko) no: la solicitud llega del curso', async () => {
    render(<GenerarDiplomaDelCliente lead={{ ...LEAD, project_id: 2 }} ventas={[]} />);
    await new Promise((ok) => setTimeout(ok, 50));
    expect(screen.queryByRole('button', { name: /Generar diploma/ })).toBeNull();
  });

  it('sin el permiso de emitir diplomas, tampoco', async () => {
    h.permisos = [];
    render(<GenerarDiplomaDelCliente lead={LEAD} ventas={[{ producto_contratado_id: 77 }]} />);
    await new Promise((ok) => setTimeout(ok, 50));
    expect(screen.queryByRole('button', { name: /Generar diploma/ })).toBeNull();
  });

  it('abre «Nuevo diploma» con su campus, el cliente y la formación de su venta, y lo crea con ellos', async () => {
    render(<GenerarDiplomaDelCliente lead={LEAD} ventas={[{ producto_contratado_id: 77 }, { producto_contratado_id: 77 }]} />);
    fireEvent.click(await screen.findByRole('button', { name: /Generar diploma/ }));
    // El cliente ya está elegido: no hace falta buscarlo.
    expect(await screen.findByText('Laura Ejemplo', { exact: false })).toBeTruthy();
    expect(screen.queryByLabelText('Buscar cliente')).toBeNull();
    // Solo su campus en el desplegable.
    expect(screen.queryByText('Psiko Aprende')).toBeNull();
    fireEvent.change(await screen.findByPlaceholderText('Ej.: 12345678Z'), { target: { value: '12345678Z' } });
    const crear = await screen.findByRole('button', { name: 'Crear diploma' });
    await waitFor(() => expect(crear.disabled).toBe(false));
    fireEvent.click(crear);
    await waitFor(() => expect(h.nuevo).toHaveBeenCalledTimes(1));
    expect(h.nuevo.mock.calls[0][0]).toMatchObject({ centro: 'ACADEMIAIA', leadId: 41, productoId: 77, dni: '12345678Z' });
    await waitFor(() => expect(h.toasts.some((t) => t.title === 'Diploma creado')).toBe(true));
  });
});
