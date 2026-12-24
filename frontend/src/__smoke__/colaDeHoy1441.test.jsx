// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Rediseño (CRM-ISEIE#1030, gemela de CRM#1441) · La cola de hoy de una gestora, en la portada.
 *
 *   · Una fila por persona: nombre, tipo, paso y cuándo le tocaba.
 *   · Todo / Llamadas / Mensajes filtran sin volver a pedir.
 *   · El botón abre la ficha de esa persona; «Ver todas» lleva a la cola entera.
 *   · «Hechas» es lo atendido hoy (su fila de la actividad).
 *   · En ISEIE los pasos del proceso solo con `PROCESO_EN_PRUEBAS`: sin ella, la
 *     cola lleva los cobros y los WhatsApp y no pide los pasos.
 */

vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1 } }),
}));

const bandera = vi.hoisted(() => ({ proceso: true }));
vi.mock('@/shared/lib/enPruebas', () => ({
  get PROCESO_EN_PRUEBAS() { return bandera.proceso; },
  SOLO_EN_PRUEBAS: true,
}));

const permisos = vi.hoisted(() => new Set(['proceso.view', 'proceso.trabajar', 'reports.mis_informes', 'accounting.por_cobrar', 'whatsapp.usar', 'links_pago.crear']));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (p) => permisos.has(p) }),
}));

const fila = (id, nombre, canal, retraso = 0) => ({
  lead_id: id, lead_nombre: nombre, lead_estado: 'nuevo', responsable_id: 7, paso_id: id * 10,
  gestora: 'Laura', clave: 'p1', orden: 1, paso_nombre: 'Primer contacto', canales: [canal],
  paso_nota: null, fecha_prevista: '2026-12-10', dias_de_retraso: retraso, contactos: 0,
  producto: 'Máster en Psicología', producto_precio: null, avisa_plazas: false, project_id: 1, proyecto: 'ISEIE',
});

vi.mock('@/shared/lib/linksPago', () => ({ useLinksPagoEncendidos: () => true }));
vi.mock('@/modules/links-pago/components/CrearLinkAsistente', () => ({
  default: ({ leadId, conversionId }) => <div role="dialog" aria-label="Crear link de pago">{leadId}-{conversionId}</div>,
}));

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: api }));

const { default: ColaDeHoy } = await import('@/shared/components/dashboard/ColaDeHoy');

afterEach(cleanup);

beforeEach(() => {
  bandera.proceso = true;
  localStorage.clear();
  api.patch.mockReset();
  api.patch.mockResolvedValue({ success: true, data: { id: 10 } });
  api.get.mockReset();
  api.get.mockImplementation(async (url) => {
    if (url.startsWith('/proceso/cola')) {
      const data = [
        fila(1, 'Jorge Pérez', 'llamada', 3),
        fila(2, 'Marta Ruiz', 'whatsapp'),
        fila(3, 'Ana López', 'llamada'),
        ...Array.from({ length: 7 }, (_, i) => fila(10 + i, `Persona ${i}`, 'llamada')),
      ];
      return { success: true, data, pagination: { total: 12, totalPages: 1 } };
    }
    if (url.startsWith('/informes/actividad-comercial')) {
      return { success: true, data: { filas: [{ user_id: 7, comercial: 'Laura', personas: 11 }], equipo: {} } };
    }
    return { success: true, data: null };
  });
});

describe('la cola de hoy (gemela de CRM#1441)', () => {
  it('una fila por persona, con su tipo, su paso y cuándo le tocaba', async () => {
    const onResumen = vi.fn();
    render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} onResumen={onResumen} /></MemoryRouter>);
    expect(await screen.findByText('Jorge Pérez')).toBeInTheDocument();
    expect(screen.getAllByText('Primer contacto · Máster en Psicología').length).toBeGreaterThan(0);
    expect(screen.getByText('Hace 3 d')).toBeInTheDocument();
    // Se ven 7; el resto, en la cola entera.
    expect(screen.getByRole('link', { name: 'Ver todas' })).toHaveAttribute('href', '/leads/cola');
    expect(screen.getByText(/5 más/)).toBeInTheDocument();
    await waitFor(() => expect(onResumen).toHaveBeenLastCalledWith({ pendientes: 12, hechas: 11 }));
  });

  it('«Mensajes» deja solo los que empiezan por escrito', async () => {
    render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} /></MemoryRouter>);
    await screen.findByText('Jorge Pérez');
    const [pestana] = screen.getAllByRole('tab', { name: /Mensajes/ });
    fireEvent.click(pestana);
    expect(screen.queryByText('Jorge Pérez')).toBeNull();
    expect(screen.getByText('Marta Ruiz')).toBeInTheDocument();
  });

  it('«Posponer» pasa el paso a mañana y «Hecho» lo cierra; los dos lo quitan de hoy', async () => {
    render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} /></MemoryRouter>);
    await screen.findByText('Jorge Pérez');
    // En el PC solo la fila elegida (la primera); en el móvil, las dos primeras.
    expect(screen.getAllByRole('button', { name: /^Posponer a mañana/ }).map((b) => b.getAttribute('aria-label')))
      .toEqual(['Posponer a mañana: Jorge Pérez', 'Posponer a mañana: Jorge Pérez', 'Posponer a mañana: Marta Ruiz']);
    fireEvent.click(screen.getAllByRole('button', { name: 'Posponer a mañana: Jorge Pérez' })[0]);
    await waitFor(() => expect(screen.queryByText('Jorge Pérez')).toBeNull());
    const [url, datos] = api.patch.mock.calls[0];
    expect(url).toBe('/proceso/paso-lead/10');
    expect(datos.fecha_prevista).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.getByText('Pospuestas').parentElement).toHaveTextContent('Pospuestas 1');
    fireEvent.click(screen.getAllByRole('button', { name: 'Hecho: Marta Ruiz' })[0]);
    await waitFor(() => expect(screen.queryByText('Marta Ruiz')).toBeNull());
    expect(api.patch).toHaveBeenLastCalledWith('/proceso/paso-lead/20', { estado: 'hecho' });
  });

  it('sin permiso para trabajar la cola, ni «Posponer» ni «Hecho» en sus pasos', async () => {
    permisos.delete('proceso.trabajar');
    render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} /></MemoryRouter>);
    await screen.findByText('Jorge Pérez');
    expect(screen.queryByRole('button', { name: /^Posponer a mañana/ })).toBeNull();
    permisos.add('proceso.trabajar');
  });

  it('el botón de la fila abre la ficha de esa persona', async () => {
    const onAbrir = vi.fn();
    render(<MemoryRouter><ColaDeHoy onAbrir={onAbrir} /></MemoryRouter>);
    await screen.findByText('Jorge Pérez');
    fireEvent.click(screen.getAllByRole('button', { name: 'Escribir' })[0]);
    expect(onAbrir).toHaveBeenCalledWith(2);
  });

  it('junta los cobros vencidos y los WhatsApp sin leer, con su botón', async () => {
    const antes = api.get.getMockImplementation();
    api.get.mockImplementation(async (url) => {
      if (url.startsWith('/accounting/receivable')) {
        return { success: true, data: { items: [
          { tipo: 'cuota', ref_id: 91, conversion_id: 40, lead_id: 30, cliente: 'Jorge Pérez Lara', cuota_numero: 3, cuotas_total: 10, importe: 180, vence: '2026-11-15', vencido: true },
          // La siguiente de la misma persona no sale: una fila por persona.
          { tipo: 'cuota', ref_id: 92, conversion_id: 40, lead_id: 30, cliente: 'Jorge Pérez Lara', cuota_numero: 4, cuotas_total: 10, importe: 180, vence: '2026-11-20', vencido: true },
          // Lo que aún no vence tampoco.
          { tipo: 'cuota', ref_id: 93, conversion_id: 41, lead_id: 31, cliente: 'Otra', cuota_numero: 1, cuotas_total: 2, importe: 90, vence: '2099-01-01', vencido: false },
        ] } };
      }
      if (url.startsWith('/whatsapp/chats')) {
        return { success: true, data: [
          { id: 7, lead_id: 32, lead_nombre: 'Ana López Sanz', telefono: '34600', nombre_push: null, no_leidos: 2, ultimo_texto: '¿cuándo empieza?', ultimo_at: new Date().toISOString(), ultimo_direccion: 'entrante' },
          { id: 8, lead_id: 33, lead_nombre: 'Leída', telefono: '34601', nombre_push: null, no_leidos: 0, ultimo_texto: 'ok', ultimo_at: null, ultimo_direccion: 'entrante' },
        ] };
      }
      return antes(url);
    });
    const onResumen = vi.fn();
    render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} onResumen={onResumen} /></MemoryRouter>);
    expect(await screen.findByText('Jorge Pérez Lara')).toBeInTheDocument();
    expect(screen.getByText(/^180.*· cuota 3 de 10 vencida hace \d+ días$/)).toBeInTheDocument();
    expect(await screen.findByText('Escribió por WhatsApp: «¿cuándo empieza?»')).toBeInTheDocument();
    expect(screen.queryByText('Otra')).toBeNull();
    expect(screen.queryByText('Leída')).toBeNull();
    await waitFor(() => expect(onResumen).toHaveBeenLastCalledWith({ pendientes: 14, hechas: 11 }));
    // «Cobros» deja solo el cobro; su botón abre el link de pago de esa venta.
    fireEvent.click(screen.getAllByRole('tab', { name: /Cobros/ })[0]);
    expect(screen.queryByText('Ana López Sanz')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Enviar link de pago' })[0]);
    expect(screen.getByRole('dialog', { name: 'Crear link de pago' })).toHaveTextContent('30-40');
  });

  it('sin el proceso aprobado (PROCESO_EN_PRUEBAS apagada), los pasos no se piden; cobros y WhatsApp, sí', async () => {
    bandera.proceso = false;
    const antes = api.get.getMockImplementation();
    api.get.mockImplementation(async (url) => {
      if (url.startsWith('/whatsapp/chats')) {
        return { success: true, data: [
          { id: 7, lead_id: 32, lead_nombre: 'Ana López Sanz', telefono: '34600', nombre_push: null, no_leidos: 1, ultimo_texto: 'hola', ultimo_at: new Date().toISOString(), ultimo_direccion: 'entrante' },
        ] };
      }
      return antes(url);
    });
    render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} /></MemoryRouter>);
    expect(await screen.findByText('Ana López Sanz')).toBeInTheDocument();
    expect(screen.queryByText('Jorge Pérez')).toBeNull();
    expect(api.get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/proceso\/cola/));
  });

  it('sin permiso para la cola, no sale ni se pide', async () => {
    permisos.delete('proceso.view');
    const { container } = render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} /></MemoryRouter>);
    expect(container.textContent).toBe('');
    expect(api.get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/proceso\/cola/));
    permisos.add('proceso.view');
  });
});
