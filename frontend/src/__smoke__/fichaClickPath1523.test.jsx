// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

/*
  Auditoría de botones (click-path) de la ficha del prospecto, QA ronda 1 de
  CRM#1523. Cada bloque es un fallo que pasaba con los botones de verdad:

  · CLICK-PATH-002 · «Posponer» del bloque «Pendiente» creaba un recordatorio
    NUEVO y dejaba el viejo sin hacer: el bloque seguía diciendo lo mismo. Y una
    cuota vencida salía siempre primero, la pospusieras o no.
  · CLICK-PATH-005 · lo que se hacía en «Pagos» (cobrar una cuota, borrar un
    pago) no llegaba a la cabecera ni a la columna: el resumen solo se pedía al
    cambiar de ficha.
  · CLICK-PATH-006 · cada nota, llamada o recordatorio pintaba el esqueleto y
    volvía a montar la ficha: se plegaban las secciones y se volvía arriba.
  · «⋮ › Añadir programa de interés» no hacía nada la segunda vez si se había
    plegado la sección.
*/

const sesion = vi.hoisted(() => ({ user: { id: 7, role: 'gestor', roles_extra: [] }, permissions: { '*': true }, projects: [] }));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const ficha = vi.hoisted(() => ({ detalle: null, resumen: null, conversiones: null, impago: null }));

vi.mock('@/shared/api/client', () => ({ default: api, API_BASE_URL: '/api', getAccessToken: () => 't' }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => sesion }));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 4, nombre: 'Campus' }, projects: [{ id: 4, nombre: 'Campus' }], activeIssuerId: null }),
}));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({}), useOptionalTheme: () => 'light' }));
vi.mock('@/shared/hooks/useEsMovil', () => ({ default: () => false }));
vi.mock('@/modules/leads/hooks/useLeads', () => ({ useLeadDetail: () => ficha.detalle }));
vi.mock('@/modules/leads/hooks/useResumenDeLaFicha', async (orig) => ({ ...(await orig()), useResumenDeLaFicha: () => ficha.resumen }));

// La cabecera, con solo lo que se pulsa aquí: el «⋮ › Añadir programa de interés».
vi.mock('@/modules/leads/components/lead-detail/FichaCabecera', () => ({
  default: (p) => <button type="button" onClick={p.onInteres}>Añadir programa de interés</button>,
}));
vi.mock('@/modules/conversions/components/ConversionsTab', () => ({
  default: (p) => { ficha.conversiones = p; return <div>Ventas</div>; },
}));
vi.mock('@/modules/impagos/components/ImpagoFichaCard', () => ({
  default: (p) => { ficha.impago = p; return null; },
}));
const nada = vi.hoisted(() => () => ({ default: () => null }));
vi.mock('@/modules/leads/components/lead-detail/LeadInfoCard', nada);
vi.mock('@/modules/leads/components/lead-detail/LeadProductsCard', () => ({ default: () => <p>Lista de programas</p> }));
vi.mock('@/modules/proceso/components/AgendaDelProspecto', nada);
vi.mock('@/modules/convocatorias/components/ConvocatoriasDelProspecto', nada);
vi.mock('@/modules/feedback/components/FeedbackDeLaFicha', nada);
vi.mock('@/modules/leads/components/lead-detail/LeadUtmsCard', nada);
vi.mock('@/modules/leads/components/lead-detail/LeadInteractionsCard', () => ({ default: () => null, InteractionDialog: () => null }));
vi.mock('@/modules/leads/components/MergeLeadDialog', nada);
vi.mock('@/modules/leads/components/LeadEmailDialog', nada);
vi.mock('@/modules/leads/components/LeadEmailsCard', nada);
vi.mock('@/modules/links-pago/components/LinksDePagoCard', nada);
vi.mock('@/modules/leads/components/OtrosPagadoresCard', nada);
vi.mock('@/modules/clients/components/AvanceMoodle', nada);

const { default: LeadDetailPage } = await import('@/modules/leads/pages/LeadDetailPage');
const { loQuePende } = await import('@/modules/leads/components/lead-detail/FichaActividad');

const dia = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function preparar({ reminders = [], cuotas = [], loading = false } = {}) {
  ficha.detalle = {
    lead: { id: 900, nombre: 'Persona de prueba', email: 'p@x.test', status: 'contactado', project_id: 4, responsable_id: 7 },
    timeline: [], interacciones: [], reminders, utms: null, loading, error: null, errorStatus: null,
    refetch: vi.fn(), updateStatus: vi.fn(), addInteraction: vi.fn(),
    addReminder: vi.fn(async () => ({ success: true })), completeReminder: vi.fn(async () => ({ success: true })),
    reassign: vi.fn(), updateLead: vi.fn(),
  };
  ficha.resumen = { cargando: false, ventas: [], cuotas, campus: null, diplomas: [], recargar: vi.fn() };
}

const pintar = () => render(
  <MemoryRouter initialEntries={['/prospectos/900']}>
    <Routes><Route path="/prospectos/:id" element={<LeadDetailPage />} /></Routes>
  </MemoryRouter>,
);

async function programarPara(fecha) {
  const fechaInput = document.querySelector('input[type="date"]');
  fireEvent.change(fechaInput, { target: { value: fecha } });
  fireEvent.click(screen.getByRole('button', { name: 'Programar' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom no lo trae; la ficha lo usa para traer a la vista la sección pedida.
  Element.prototype.scrollIntoView = vi.fn();
  api.get.mockResolvedValue({ success: true, data: [] });
  ficha.conversiones = null;
  ficha.impago = null;
});
afterEach(cleanup);

describe('CLICK-PATH-002 · «Posponer» del bloque «Pendiente»', () => {
  it('un recordatorio que ya pasó: se programa el nuevo y el viejo queda hecho', async () => {
    preparar({ reminders: [{ id: 5, lead_id: 900, fecha_recordatorio: dia(-1), nota: 'Llamar por la beca', completado: false }] });
    pintar();
    const bloque = screen.getByText(/Recordatorio ·/).closest('[role="status"]');
    fireEvent.click(bloque.querySelector('button'));
    // La nota del que se pospone ya viene escrita.
    expect(screen.getByPlaceholderText('Qué hay que recordar…')).toHaveValue('Llamar por la beca');
    await programarPara(dia(3));
    await waitFor(() => expect(ficha.detalle.completeReminder).toHaveBeenCalledWith(5));
    expect(ficha.detalle.addReminder).toHaveBeenCalledWith(dia(3), 'Llamar por la beca');
  });

  it('«Programar recordatorio» a pelo no completa nada', async () => {
    preparar({ reminders: [{ id: 5, lead_id: 900, fecha_recordatorio: dia(-1), nota: 'Llamar', completado: false }] });
    pintar();
    const bloque = screen.getByText(/Recordatorio ·/).closest('[role="status"]');
    fireEvent.click(bloque.querySelector('button'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    // Otra vez el diálogo, ahora sin venir de «Posponer»: ni nota ni recordatorio que cerrar.
    fireEvent.click(screen.getByRole('button', { name: /Recordatorios/ }));
    fireEvent.click(screen.getByRole('button', { name: /Nuevo recordatorio/ }));
    expect(screen.getByPlaceholderText('Qué hay que recordar…')).toHaveValue('');
    await programarPara(dia(2));
    await waitFor(() => expect(ficha.detalle.addReminder).toHaveBeenCalled());
    expect(ficha.detalle.completeReminder).not.toHaveBeenCalled();
  });

  it('una cuota vencida: el recordatorio lleva la cuota en la nota', async () => {
    preparar({ cuotas: [{ id: 1, numero: 2, importe_previsto: 180, fecha_vencimiento: dia(-4), fecha_cobro: null }] });
    pintar();
    fireEvent.click(screen.getByRole('button', { name: /Posponer/ }));
    expect(screen.getByPlaceholderText('Qué hay que recordar…')).toHaveValue('Cobrar la cuota 2');
    await programarPara(dia(5));
    await waitFor(() => expect(ficha.detalle.addReminder).toHaveBeenCalledWith(dia(5), 'Cobrar la cuota 2'));
  });

  it('loQuePende: la cuota pospuesta sale del bloque hasta el día del recordatorio', () => {
    const cuotas = [{ id: 1, numero: 2, importe_previsto: 180, fecha_vencimiento: dia(-4), fecha_cobro: null }];
    const resumen = { cuotas };
    expect(loQuePende(resumen, []).vencida?.numero).toBe(2);
    // Con un recordatorio futuro de ESA cuota: fuera del bloque.
    const futuro = { id: 9, fecha_recordatorio: dia(5), nota: 'Cobrar la cuota 2 · dice que cobra el viernes', completado: false };
    expect(loQuePende(resumen, [futuro]).vencida).toBeUndefined();
    // Uno futuro que no es de la cuota no la esconde.
    expect(loQuePende(resumen, [{ ...futuro, nota: 'Llamar en marzo' }]).vencida?.numero).toBe(2);
    // Llegado el día, vuelve.
    expect(loQuePende(resumen, [{ ...futuro, fecha_recordatorio: dia(0) }]).vencida?.numero).toBe(2);
  });

  it('loQuePende: un recordatorio de otro día que aún no ha llegado no está pendiente', () => {
    const r = (id, n) => ({ id, fecha_recordatorio: dia(n), nota: 'x', completado: false });
    expect(loQuePende({ cuotas: [] }, [r(1, 3)]).recordatorio).toBeUndefined();
    expect(loQuePende({ cuotas: [] }, [r(1, 3), r(2, 0)]).recordatorio?.id).toBe(2);
    expect(loQuePende({ cuotas: [] }, [r(1, -2), r(2, 0)]).recordatorio?.id).toBe(1);
  });
});

describe('CLICK-PATH-005 · lo que se hace en «Pagos» llega al resumen de la ficha', () => {
  it('ConversionsTab e ImpagoFichaCard reciben `alCambiar` y recargan el resumen', () => {
    preparar();
    pintar();
    fireEvent.click(screen.getByRole('tab', { name: /Pagos/ }));
    expect(typeof ficha.conversiones?.alCambiar).toBe('function');
    ficha.conversiones.alCambiar();
    expect(ficha.resumen.recargar).toHaveBeenCalledTimes(1);
    expect(typeof ficha.impago?.alCambiar).toBe('function');
    ficha.impago.alCambiar();
    expect(ficha.resumen.recargar).toHaveBeenCalledTimes(2);
  });
});

describe('CLICK-PATH-006 · recargar la ficha no la vuelve a montar', () => {
  it('con la persona ya pintada, `loading` no pone el esqueleto', () => {
    preparar({ loading: true });
    pintar();
    expect(screen.getByRole('tablist', { name: 'Actividad de la ficha' })).toBeInTheDocument();
  });

  it('una sección abierta sigue abierta tras recargar', () => {
    preparar({ reminders: [{ id: 5, lead_id: 900, fecha_recordatorio: dia(4), nota: 'Llamar', completado: false }] });
    const { rerender } = pintar();
    fireEvent.click(screen.getByRole('button', { name: /Recordatorios/ }));
    expect(screen.getByRole('button', { name: /Recordatorios/ })).toHaveAttribute('aria-expanded', 'true');
    // Lo que hace `fetchLead` tras apuntar algo: `loading` a true y, luego, a false.
    ficha.detalle = { ...ficha.detalle, loading: true };
    rerender(<MemoryRouter initialEntries={['/prospectos/900']}><Routes><Route path="/prospectos/:id" element={<LeadDetailPage />} /></Routes></MemoryRouter>);
    ficha.detalle = { ...ficha.detalle, loading: false };
    rerender(<MemoryRouter initialEntries={['/prospectos/900']}><Routes><Route path="/prospectos/:id" element={<LeadDetailPage />} /></Routes></MemoryRouter>);
    expect(screen.getByRole('button', { name: /Recordatorios/ })).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('«⋮ › Añadir programa de interés», más de una vez', () => {
  it('si se plegó la sección, la vuelve a abrir', () => {
    preparar();
    pintar();
    const opcion = screen.getByRole('button', { name: 'Añadir programa de interés' });
    fireEvent.click(opcion);
    expect(screen.getByText('Lista de programas')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Interés y becas' }));
    expect(screen.queryByText('Lista de programas')).toBeNull();
    fireEvent.click(opcion);
    expect(screen.getByText('Lista de programas')).toBeInTheDocument();
  });
});
