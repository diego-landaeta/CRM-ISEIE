// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * #1329 · Las pantallas del control de horas, con el servidor simulado: la entrada
 * del menú (interruptor y permiso), «Mi tiempo», «Equipo» y «Ajustes», con su
 * carga, su vacío y su error, y sin forma de añadir ni cambiar horas.
 */

vi.mock('@/shared/lib/enPruebas', async (importOriginal) => ({ ...(await importOriginal()), SOLO_EN_PRUEBAS: false }));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: api, API_BASE_URL: '/api' }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => async () => true }));
const permisos = vi.hoisted(() => ({ mapa: {} }));
vi.mock('@/shared/hooks/usePermission', async (importOriginal) => ({
  ...(await importOriginal()),
  default: () => ({ can: (k) => permisos.mapa[k] === true }),
}));
const sesion = vi.hoisted(() => ({ user: null, permissions: null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => sesion }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({}) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({}), useOptionalTheme: () => 'dark' }));

const { NAV_SECTIONS, canSeeItem } = await import('@/shared/components/layout/Sidebar');
const { default: HorasPage } = await import('@/modules/horas/pages/HorasPage');
const { hoyEnMadrid } = await import('@/shared/lib/fechas');

const buscar = (items, ruta) => (items || []).reduce((hallado, it) => hallado || (it.to === ruta ? it : buscar(it.children, ruta)), null);
const ENTRADAS = NAV_SECTIONS.map((s) => buscar(s.items, '/horas')).filter(Boolean);

const HOY = hoyEnMadrid();
const TRAMOS = {
  user_id: 1,
  dias: [{ dia: HOY, segundos: 5400 }],
  tramos: [{
    id: 'a', inicio: `${HOY}T08:00:00Z`, fin: `${HOY}T09:30:00Z`, abierto: false, nota: '',
    tarea: 'Redactar', proyecto: 'Web', partes: [{ dia: HOY, segundos: 5400 }],
  }],
};
let respuestas;
afterEach(cleanup);
const fallar = () => Promise.reject(new Error('sin red'));

beforeEach(() => {
  vi.clearAllMocks();
  permisos.mapa = { 'horas.fichar': true };
  sesion.user = { id: 1, role: 'colaborador', funciones: { horas: true } };
  respuestas = {
    '/horas/tramos': TRAMOS,
    '/horas/instaladores': [{ sistema: 'windows', mb: 98, firma: 'exp=1&sig=w' }, { sistema: 'linux', mb: 121, firma: 'exp=1&sig=l' }],
    '/horas/tareas': [{ id: 7, nombre: 'Redactar', project_id: null }],
    '/horas/tareas/proyectos': [{ id: 3, nombre: 'Web' }],
    '/horas/equipo': [{ user_id: 2, nombre: 'Persona Dos', segundos: 3600, tareas: [{ tarea_id: 1, tarea: 'Revisar', proyecto: null, segundos: 3600 }] }],
    '/horas/ajustes': { general: { capturas: 'completas', cada_min: 1, pausa_min: 5, dias_tras_pago: 10 }, puede_generales: false },
    '/horas/ajustes/personas': [{ user_id: 2, nombre: 'Persona Dos', capturas: null, cada_min: null, pausa_min: null }],
  };
  api.get.mockImplementation((url) => {
    const r = respuestas[url.split('?')[0]];
    return typeof r === 'function' ? r() : Promise.resolve({ success: true, data: r ?? [] });
  });
  for (const m of ['post', 'put', 'patch', 'delete']) api[m].mockResolvedValue({ success: true, data: {} });
});

const pintar = (vista) => render(<MemoryRouter initialEntries={[`/horas${vista ? `?vista=${vista}` : ''}`]}><HorasPage /></MemoryRouter>);

describe('el programa para el ordenador', () => {
  it('cada botón baja el suyo con su enlace firmado', async () => {
    const pulsados = [];
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function abrir() { pulsados.push(this.href); });
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar para Linux (121 MB)' }));
    await waitFor(() => expect(pulsados).toHaveLength(1));
    expect(pulsados[0]).toMatch(/\/horas\/instalador\/linux\?exp=1&sig=l$/);
    expect(screen.getByRole('button', { name: 'Descargar para Windows (98 MB)' })).toBeTruthy();
    clic.mockRestore();
  });

  it('si no está subido o falla, lo dice', async () => {
    respuestas['/horas/instaladores'] = [];
    pintar();
    expect(await screen.findByText(/La descarga no está disponible/)).toBeTruthy();
    cleanup();
    respuestas['/horas/instaladores'] = fallar;
    pintar();
    expect(await screen.findByText(/La descarga no está disponible/)).toBeTruthy();
  });
});

describe('#1329 · la entrada del menú', () => {
  const ve = (role, mapa, encendido = true) => canSeeItem(ENTRADAS[0], role, false,
    { funciones: { horas: encendido } }, (k) => mapa[k] === true);

  it('es una sola y sale con el interruptor y un permiso; la gestora no la tiene', () => {
    expect(ENTRADAS).toHaveLength(1);
    expect(ve('colaborador', { 'horas.fichar': true })).toBe(true);
    expect(ve('tutor_redactor', { 'horas.fichar': true })).toBe(true);
    expect(ve('admin', { 'horas.view': true })).toBe(true);
    expect(ve('gestor', {})).toBe(false);
    expect(ve('tutor', {})).toBe(false);
    expect(ve('admin', { 'horas.view': true }, false)).toBe(false);
  });

  it('con el interruptor apagado la pantalla lo dice y no pide nada', () => {
    sesion.user = { funciones: { horas: false } };
    pintar();
    expect(screen.getByText(/no está encendido/)).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe('#1329 · Mi tiempo', () => {
  it('enseña los tramos y totales, solo su pestaña y nada para añadir horas', async () => {
    pintar();
    expect(await screen.findByText(/\d\d:\d\d – \d\d:\d\d/)).toBeTruthy();
    expect(screen.getAllByText('1 h 30 min').length).toBeGreaterThan(1);
    expect(screen.queryByRole('tab', { name: 'Equipo' })).toBeNull();
    expect(screen.queryByRole('button', { name: /añadir|editar hora/i })).toBeNull();
    expect(document.querySelector('input[type="time"], input[type="datetime-local"], input[type="number"]')).toBeNull();
  });

  it('carga, vacío y error', async () => {
    respuestas['/horas/tramos'] = { user_id: 1, dias: [], tramos: [] };
    const { unmount } = pintar();
    expect(screen.getByText('Cargando tus horas…')).toBeTruthy();
    expect(await screen.findByText('Sin horas esta semana')).toBeTruthy();
    unmount();
    respuestas['/horas/tramos'] = fallar;
    pintar();
    expect(await screen.findByText(/No se han podido leer tus horas/)).toBeTruthy();
    respuestas['/horas/tramos'] = TRAMOS;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('button', { name: 'Ver capturas' })).toBeTruthy();
  });

  it('crea, renombra y archiva sus tareas; las capturas se piden al abrirlas', async () => {
    pintar();
    await screen.findByRole('button', { name: 'Renombrar Redactar' });
    fireEvent.change(screen.getByLabelText('Nombre de la tarea nueva'), { target: { value: ' Nueva ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/horas/tareas', { nombre: 'Nueva', project_id: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Renombrar Redactar' }));
    fireEvent.change(screen.getByLabelText('Nombre de la tarea'), { target: { value: 'Revisar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/horas/tareas/7', { nombre: 'Revisar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Archivar Redactar' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/horas/tareas/7'));
    expect(api.get.mock.calls.some(([u]) => u.startsWith('/horas/capturas'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Ver capturas' }));
    expect(await screen.findByText('No hay capturas de ese día.')).toBeTruthy();
  });
});

describe('#1329 · Equipo y Ajustes', () => {
  it('Equipo: horas por persona y tarea; las capturas, solo con su permiso', async () => {
    permisos.mapa = { 'horas.view': true };
    const { unmount } = pintar('equipo');
    fireEvent.click(await screen.findByRole('button', { name: 'Persona Dos' }));
    expect(screen.getByText('Revisar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ver capturas de/ })).toBeNull();
    unmount();
    permisos.mapa['horas.capturas'] = true;
    pintar('equipo');
    fireEvent.click(await screen.findByRole('button', { name: 'Persona Dos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver capturas de Persona Dos' }));
    await waitFor(() => expect(api.get.mock.calls.some(([u]) => /^\/horas\/capturas\?dia=.*user_id=2/.test(u))).toBe(true));
  });

  it('Equipo: quién trabaja ahora y descargar el Excel del periodo', async () => {
    permisos.mapa = { 'horas.view': true };
    respuestas['/horas/ahora'] = [{ user_id: 2, nombre: 'Persona Tres', inicio: `${HOY}T08:00:00Z`, tarea: 'Maquetar', proyecto: null }];
    pintar('equipo');
    expect(await screen.findByText('Trabajando ahora: 1')).toBeTruthy();
    expect(screen.getByText(/desde las \d\d:\d\d · Maquetar/)).toBeTruthy();
    respuestas['/horas/equipo/excel'] = fallar;
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(api.get.mock.calls.some(([u, o]) => /^\/horas\/equipo\/excel\?desde=.*hasta=/.test(u) && o.responseType === 'blob')).toBe(true));
    expect((await screen.findByRole('button', { name: 'Descargar Excel' })).disabled).toBe(false);
  });

  it('Equipo: vacío y error', async () => {
    permisos.mapa = { 'horas.view': true };
    respuestas['/horas/equipo'] = [];
    const { unmount } = pintar('equipo');
    expect(await screen.findByText('Nadie tiene horas en este periodo')).toBeTruthy();
    unmount();
    respuestas['/horas/equipo'] = fallar;
    pintar('equipo');
    expect(await screen.findByText(/las horas del equipo/, { selector: 'p[class*="flex-1"]' })).toBeTruthy();
  });

  it('Ajustes: los generales solo se leen si no puede, y los de una persona se guardan', async () => {
    permisos.mapa = { 'horas.configurar': true };
    pintar('ajustes');
    expect(await screen.findByText(/solo los cambia un superadmin/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Guardar generales' })).toBeNull();
    fireEvent.change(await screen.findByLabelText('Persona'), { target: { value: '2' } });
    const form = screen.getByRole('button', { name: 'Guardar para Persona Dos' }).closest('form');
    fireEvent.change(within(form).getByLabelText('Capturas'), { target: { value: 'sin' } });
    fireEvent.submit(form);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/horas/ajustes/personas/2', { capturas: 'sin', cada_min: null, pausa_min: null, conservar: false }));
    fireEvent.click(within(form).getByLabelText(/No borrar sus capturas/));
    fireEvent.submit(form);
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/horas/ajustes/personas/2', expect.objectContaining({ conservar: true })));
  });

  it('Ajustes: el ensayo del borrado dice qué caería, sin borrar nada', async () => {
    permisos.mapa = { 'horas.configurar': true };
    respuestas['/horas/ajustes'] = { general: {}, puede_generales: true };
    respuestas['/horas/borrado/ensayo'] = { activo: false, capturas: 3, meses: [{ user_id: 2, persona: 'Persona Dos', mes: '2026-05', capturas: 3 }] };
    pintar('ajustes');
    fireEvent.click(await screen.findByRole('button', { name: 'Ver qué capturas se borrarían' }));
    expect(await screen.findByText(/Se borrarían 3 capturas.*apagado/)).toBeTruthy();
    expect(screen.getByText('Persona Dos · 2026-05 · 3')).toBeTruthy();
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('Ajustes: error al leer', async () => {
    permisos.mapa = { 'horas.configurar': true };
    respuestas['/horas/ajustes'] = fallar;
    pintar('ajustes');
    expect(await screen.findByText(/No se han podido leer los ajustes/)).toBeTruthy();
  });
});
