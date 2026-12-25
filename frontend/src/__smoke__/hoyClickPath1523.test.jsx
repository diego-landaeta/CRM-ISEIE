// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  Auditoría de botones (click-path) de Hoy, QA ronda 1 de CRM#1523
  (gemela en ISEIE):

  · CLICK-PATH-007 · llamar desde «La persona» apuntaba la llamada, pero la cola
    no se volvía a pedir: la persona seguía ahí aunque su paso ya estuviera cerrado.
  · CLICK-PATH-008 · «Hecho»/«Posponer» en un WhatsApp lo apartaba por su chat
    (`wa-<id>`) todo el día: si volvía a escribir, no salía.
  · CLICK-PATH-010 · dos «Hecho»/«Posponer» seguidos: el segundo guardaba con las
    apartadas de antes del primero y el primero volvía a salir.
*/

vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1 } }),
}));
// En ISEIE los pasos de la cola solo entran con el proceso en pruebas.
vi.mock('@/shared/lib/enPruebas', () => ({ PROCESO_EN_PRUEBAS: true, SOLO_EN_PRUEBAS: true }));
const permisos = vi.hoisted(() => new Set(['proceso.view', 'proceso.trabajar', 'reports.mis_informes', 'whatsapp.usar']));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (p) => permisos.has(p) }) }));
vi.mock('@/shared/lib/linksPago', () => ({ useLinksPagoEncendidos: () => false }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: api }));

// «La persona»: el detalle y el resumen, sin servidor.
const persona = vi.hoisted(() => ({ addInteraction: null }));
vi.mock('@/modules/leads/hooks/useLeads', () => ({
  useLeadDetail: (id) => ({
    lead: id ? { id, nombre: 'Jorge Pérez', telefono: '+34600111222', email: null } : null,
    timeline: [], interacciones: [], addInteraction: persona.addInteraction,
  }),
}));
vi.mock('@/modules/leads/hooks/useResumenDeLaFicha', async (orig) => ({
  ...(await orig()),
  useResumenDeLaFicha: () => ({ cargando: false, ventas: [], cuotas: [], campus: null, diplomas: [], recargar: () => {} }),
}));

const { default: ColaDeHoy } = await import('@/shared/components/dashboard/ColaDeHoy');
const { default: PersonaDeHoy } = await import('@/shared/components/dashboard/PersonaDeHoy');

const fila = (id, nombre, canal) => ({
  lead_id: id, lead_nombre: nombre, lead_estado: 'nuevo', responsable_id: 7, paso_id: id * 10,
  gestora: 'Gestora', clave: 'p1', orden: 1, paso_nombre: 'Primer contacto', canales: [canal],
  paso_nota: null, fecha_prevista: '2026-12-10', dias_de_retraso: 0, contactos: 0,
  producto: 'Máster', producto_precio: null, avisa_plazas: false, project_id: 1, proyecto: 'Campus',
});

let cola;
let chats;
beforeEach(() => {
  localStorage.clear();
  cola = [fila(1, 'Jorge Pérez', 'llamada'), fila(2, 'Marta Ruiz', 'whatsapp'), fila(3, 'Ana López', 'llamada')];
  chats = [];
  api.patch.mockReset();
  api.patch.mockResolvedValue({ success: true, data: {} });
  api.get.mockReset();
  api.get.mockImplementation(async (url) => {
    if (url.startsWith('/proceso/cola')) return { success: true, data: cola, pagination: { total: cola.length, totalPages: 1 } };
    if (url.startsWith('/informes/actividad-comercial')) return { success: true, data: { filas: [{ user_id: 7, personas: 2 }], equipo: {} } };
    if (url.startsWith('/whatsapp/chats')) return { success: true, data: chats };
    return { success: true, data: null };
  });
});

afterEach(cleanup);

const llamadasA = (prefijo) => api.get.mock.calls.filter(([u]) => String(u).startsWith(prefijo)).length;

describe('CLICK-PATH-007 · contactar desde «La persona» mueve la cola', () => {
  it('«Llamar» apunta la llamada y avisa a Hoy', async () => {
    persona.addInteraction = vi.fn(async () => ({ success: true }));
    const onContactado = vi.fn();
    render(<MemoryRouter><PersonaDeHoy tarea={{ clave: 'cola-1-10', leadId: 1, nombre: 'Jorge Pérez', tipo: 'llamada' }} onContactado={onContactado} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /Llamar/ }));
    await waitFor(() => expect(onContactado).toHaveBeenCalledTimes(1));
    expect(persona.addInteraction).toHaveBeenCalledWith('llamada', expect.any(String));
  });

  it('la cola y lo hecho hoy se vuelven a pedir con la señal `recargar`', async () => {
    const { rerender } = render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} recargar={0} /></MemoryRouter>);
    await screen.findByText('Jorge Pérez');
    expect(llamadasA('/proceso/cola')).toBe(1);
    const actividadAntes = llamadasA('/informes/actividad-comercial');
    // El servidor ya cierra su paso con la llamada: la cola viene sin ella.
    cola = cola.slice(1);
    rerender(<MemoryRouter><ColaDeHoy onAbrir={() => {}} recargar={1} /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByText('Jorge Pérez')).toBeNull());
    expect(llamadasA('/proceso/cola')).toBe(2);
    expect(llamadasA('/informes/actividad-comercial')).toBe(actividadAntes + 1);
  });
});

describe('CLICK-PATH-008 · un WhatsApp apartado vuelve si escribe otra vez', () => {
  it('«Hecho» lo aparta; un mensaje nuevo del mismo chat lo trae de vuelta', async () => {
    cola = [];
    const antes = new Date(Date.now() - 3600e3).toISOString();
    chats = [{ id: 7, lead_id: 32, lead_nombre: 'Lucía Sanz', telefono: '34600', no_leidos: 1, ultimo_texto: 'hola', ultimo_at: antes, ultimo_direccion: 'entrante' }];
    const { unmount } = render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} /></MemoryRouter>);
    await screen.findByText('Lucía Sanz');
    fireEvent.click(screen.getAllByRole('button', { name: 'Hecho: Lucía Sanz' })[0]);
    await waitFor(() => expect(screen.queryByText('Lucía Sanz')).toBeNull());
    unmount();
    // Vuelve a escribir: el mismo chat, con un mensaje más nuevo.
    chats = [{ ...chats[0], no_leidos: 2, ultimo_texto: '¿me llamas?', ultimo_at: new Date().toISOString() }];
    render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} /></MemoryRouter>);
    expect(await screen.findByText('Lucía Sanz')).toBeInTheDocument();
  });
});

describe('CLICK-PATH-010 · dos «Hecho»/«Posponer» seguidos', () => {
  it('los dos quedan apartados aunque el primero tarde en guardarse', async () => {
    const pendientes = [];
    api.patch.mockImplementation(() => new Promise((ok) => pendientes.push(ok)));
    render(<MemoryRouter><ColaDeHoy onAbrir={() => {}} /></MemoryRouter>);
    await screen.findByText('Jorge Pérez');
    // En el móvil, las dos primeras filas llevan sus botones.
    fireEvent.click(screen.getAllByRole('button', { name: 'Hecho: Jorge Pérez' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Posponer a mañana: Marta Ruiz' })[0]);
    expect(pendientes).toHaveLength(2);
    await act(async () => { pendientes[0]({ success: true, data: { id: 10 } }); });
    await act(async () => { pendientes[1]({ success: true, data: { id: 20 } }); });
    await waitFor(() => expect(screen.queryByText('Marta Ruiz')).toBeNull());
    expect(screen.queryByText('Jorge Pérez')).toBeNull();
    const guardadas = JSON.parse(localStorage.getItem('crm_hoy_apartadas'));
    expect(guardadas.hechas).toEqual(['cola-1-10']);
    expect(guardadas.pospuestas).toEqual(['cola-2-20']);
  });
});
