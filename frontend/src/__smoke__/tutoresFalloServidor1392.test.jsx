// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';

/*
  Tanda 8 (#1392), QA ronda 4 (#1443): la pantalla de Tutores cuando el servidor
  falla, tarda o no devuelve nada.

  Con el servidor caído la lista decía «Sin tutores todavía» —falso— y la ficha
  de un tutor enseñaba las formaciones del que se había mirado antes. Mientras
  cargaba decía «Sin formaciones asignadas». Y buscar algo que no existe dejaba
  la lista en blanco.
*/

vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'superadmin' } }) }));
const CAMPUS = vi.hoisted(() => [{ id: 1, nombre: 'Campus' }]);
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1 }, projects: CAMPUS, activeIssuer: null, activeIssuerId: null }),
}));
vi.mock('@/shared/hooks/useAmbito', () => ({ useProyectosDelAmbito: () => CAMPUS }));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(() => Promise.resolve({ success: true, data: [] })) } }));
vi.mock('@/modules/tutores/components/Entregables', () => ({ default: () => null }));
vi.mock('@/modules/tutores/components/ConsultasDelTutor', () => ({ default: () => null }));
vi.mock('@/modules/users/api/users.api', () => ({ avisoCambioCorreo: vi.fn() }));
vi.mock('@/modules/tutores/api/tutores.api', () => ({
  tutoresApi: {
    listar: vi.fn(),
    colaboraciones: vi.fn(),
    ajustes: vi.fn().mockResolvedValue({ success: true, data: { aplica_desde: '2026-08-01', pct_por_defecto: 10 } }),
    guardarPerfil: vi.fn(),
    editarColaboracion: vi.fn(),
  },
}));

import TutoresPage from '@/modules/tutores/pages/TutoresPage';
import { tutoresApi } from '@/modules/tutores/api/tutores.api';
import { toast } from '@/shared/hooks/useToast';

const TUTORES = [
  { id: 1, nombre: 'Carmen Completa', email: 'carmen@prueba.local', iban: 'ES00', banco: 'BBVA', dni_nif: '1H', telefono: '600', active: true, es_de_este_proyecto: true, formaciones: 1 },
  { id: 2, nombre: 'Raul Sin Banco', email: 'raul@prueba.local', iban: null, banco: null, dni_nif: '2J', telefono: '601', active: true, es_de_este_proyecto: true, formaciones: 1 },
];
const colab = (id, tutorId, formacion) => ({ id, tutor_id: tutorId, product_id: id, formacion, proyecto: 'Campus Uno', pct: '10.00', vigente_desde: '2026-02-01', vigente_hasta: null, activa: true, rige_hoy: true });
const caida = () => Promise.reject(Object.assign(new Error('Error interno del servidor'), { status: 500 }));
const pendiente = () => { let soltar; const p = new Promise((ok) => { soltar = ok; }); return { p, soltar }; };

const esperar = () => act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });
const pintar = async () => { render(<TutoresPage />); await esperar(); };
const lista = () => document.querySelector('[data-recorrido="tutores-lista"]');
const formaciones = () => document.querySelector('[data-recorrido="tutor-formaciones"]');
const elegir = async (nombre) => { fireEvent.click(within(lista()).getByText(nombre).closest('button')); await esperar(); };

beforeEach(() => {
  vi.clearAllMocks();
  tutoresApi.listar.mockResolvedValue({ success: true, data: TUTORES });
  tutoresApi.colaboraciones.mockImplementation((id) => Promise.resolve({ success: true, data: [colab(70 + id, id, id === 1 ? 'Máster de Carmen' : 'Curso de Raúl')] }));
  tutoresApi.guardarPerfil.mockResolvedValue({ success: true, data: {} });
  tutoresApi.editarColaboracion.mockResolvedValue({ success: true, data: {} });
});

afterEach(cleanup);

describe('Tutores · la lista cuando el servidor falla o tarda (#1392)', () => {
  it('si no carga, lo dice y deja reintentar: no dice «Sin tutores todavía»', async () => {
    tutoresApi.listar.mockImplementationOnce(caida);
    await pintar();
    expect(within(lista()).getByRole('alert').textContent).toMatch(/No se ha podido cargar la lista de tutores/);
    expect(screen.queryByText('Sin tutores todavía')).toBeNull();
    fireEvent.click(within(lista()).getByRole('button', { name: 'Reintentar' }));
    await esperar();
    expect(within(lista()).getByText('Carmen Completa')).toBeTruthy();
    expect(within(lista()).queryByRole('alert')).toBeNull();
  });

  // QA ronda 9 (#1443): con la lista sin cargar, la cabecera decía «0 tutores».
  it('si no carga, la cabecera no dice «0 tutores»', async () => {
    tutoresApi.listar.mockImplementationOnce(caida);
    await pintar();
    expect(document.body.textContent).not.toMatch(/0 tutores/);
    expect(document.body.textContent).toMatch(/Cobran un porcentaje de lo que se cobra de sus formaciones/);
    fireEvent.click(within(lista()).getByRole('button', { name: 'Reintentar' }));
    await esperar();
    expect(document.body.textContent).toMatch(/2 tutores · cobran un porcentaje/);
  });

  it('mientras carga dice que carga, no que no hay tutores', async () => {
    const { p, soltar } = pendiente();
    tutoresApi.listar.mockReturnValueOnce(p);
    await pintar();
    expect(within(lista()).getByText('Cargando tutores…')).toBeTruthy();
    expect(screen.queryByText('Sin tutores todavía')).toBeNull();
    await act(async () => { soltar({ success: true, data: [] }); });
    expect(screen.getByText('Sin tutores todavía')).toBeTruthy();
  });

  it('una búsqueda sin resultados lo dice, con lo buscado, y deja quitarla', async () => {
    await pintar();
    fireEvent.change(screen.getByLabelText('Buscar tutor'), { target: { value: 'zzzz' } });
    expect(within(lista()).getByText('Ningún tutor coincide con «zzzz».')).toBeTruthy();
    fireEvent.click(within(lista()).getByRole('button', { name: 'Quitar la búsqueda' }));
    expect(within(lista()).getByText('Carmen Completa')).toBeTruthy();
  });
});

describe('Tutores · las formaciones cuando el servidor falla o tarda (#1392)', () => {
  it('mientras cargan dice que cargan, no «Sin formaciones asignadas»', async () => {
    await pintar();
    const { p, soltar } = pendiente();
    tutoresApi.colaboraciones.mockReturnValueOnce(p);
    await elegir('Carmen Completa');
    expect(within(formaciones()).getByText('Cargando sus formaciones…')).toBeTruthy();
    expect(screen.queryByText('Sin formaciones asignadas')).toBeNull();
    await act(async () => { soltar({ success: true, data: [] }); });
    expect(screen.getByText('Sin formaciones asignadas')).toBeTruthy();
  });

  it('si fallan las de un tutor, no se quedan a la vista las del anterior', async () => {
    await pintar();
    await elegir('Carmen Completa');
    expect(within(formaciones()).getByText('Máster de Carmen')).toBeTruthy();
    tutoresApi.colaboraciones.mockImplementationOnce(caida);
    await elegir('Raul Sin Banco');
    expect(within(formaciones()).queryByText('Máster de Carmen')).toBeNull();
    expect(within(formaciones()).getByRole('alert').textContent).toMatch(/No se han podido cargar sus formaciones/);
    expect(screen.queryByText('Sin formaciones asignadas')).toBeNull();
    fireEvent.click(within(formaciones()).getByRole('button', { name: 'Reintentar' }));
    await esperar();
    expect(within(formaciones()).getByText('Curso de Raúl')).toBeTruthy();
  });

  it('si la respuesta de un tutor llega después de elegir otro, no pisa las del otro', async () => {
    await pintar();
    const lenta = pendiente();
    tutoresApi.colaboraciones.mockReturnValueOnce(lenta.p);
    await elegir('Carmen Completa');
    await elegir('Raul Sin Banco');
    expect(within(formaciones()).getByText('Curso de Raúl')).toBeTruthy();
    await act(async () => { lenta.soltar({ success: true, data: [colab(71, 1, 'Máster de Carmen')] }); });
    expect(within(formaciones()).getByText('Curso de Raúl')).toBeTruthy();
    expect(within(formaciones()).queryByText('Máster de Carmen')).toBeNull();
  });
});

describe('Tutores · guardar con el servidor caído (#1392)', () => {
  const sinJerga = () => {
    const aviso = toast.mock.calls.at(-1)[0];
    expect(aviso.variant).toBe('destructive');
    expect(aviso.description).not.toMatch(/Error interno/);
    expect(aviso.description).toBe('Ha fallado el servidor. Prueba otra vez en un momento.');
  };

  it('«Editar tutor» no enseña «Error interno del servidor», y la ventana sigue abierta con lo escrito', async () => {
    tutoresApi.guardarPerfil.mockImplementationOnce(caida);
    await pintar();
    await elegir('Carmen Completa');
    fireEvent.click(screen.getByRole('button', { name: /Editar tutor/ }));
    await esperar();
    fireEvent.change(screen.getByLabelText('Banco'), { target: { value: 'ING' } });
    fireEvent.submit(screen.getByRole('dialog', { name: 'Editar tutor' }));
    await esperar();
    sinJerga();
    expect(screen.getByLabelText('Banco').value).toBe('ING');
  });

  it('«Editar formación» tampoco', async () => {
    tutoresApi.editarColaboracion.mockImplementationOnce(caida);
    await pintar();
    await elegir('Carmen Completa');
    fireEvent.click(within(formaciones()).getByRole('button', { name: 'Editar' }));
    await esperar();
    fireEvent.submit(screen.getByRole('dialog', { name: 'Editar formación' }));
    await esperar();
    sinJerga();
  });

  it('«Desactivar» tampoco, y la formación sigue como estaba', async () => {
    tutoresApi.editarColaboracion.mockImplementationOnce(caida);
    await pintar();
    await elegir('Carmen Completa');
    fireEvent.click(within(formaciones()).getByRole('button', { name: 'Desactivar' }));
    await esperar();
    sinJerga();
    expect(within(formaciones()).getByRole('button', { name: 'Desactivar' })).toBeTruthy();
  });

  it('un motivo del servidor (un IBAN que no vale) sí se enseña', async () => {
    tutoresApi.guardarPerfil.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('Ese IBAN no es correcto'), { status: 400 })));
    await pintar();
    await elegir('Carmen Completa');
    fireEvent.click(screen.getByRole('button', { name: /Editar tutor/ }));
    await esperar();
    fireEvent.submit(screen.getByRole('dialog', { name: 'Editar tutor' }));
    await esperar();
    expect(toast.mock.calls.at(-1)[0].description).toBe('Ese IBAN no es correcto');
  });
});
