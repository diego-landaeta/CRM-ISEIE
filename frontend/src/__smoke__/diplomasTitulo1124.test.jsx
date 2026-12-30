// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  El título del diploma, cambiado antes de emitir (#1124; Diego, 10/12: «que en el título del
  diploma se pueda cambiar el nombre»).

  Lo que se fija, con la API simulada:
   · si el Certifex conectado aún no imprime el título (no lo anuncia en /yo), el campo no sale;
   · si lo imprime, sale con el nombre del curso; cambiarlo manda `titulo` y se marca «Cambiado a mano»;
   · «Volver al nombre del curso» lo quita (manda `titulo: null`);
   · un título de menos de 3 caracteres no deja guardar;
   · en la lista, la fila con el título cambiado lo dice.
*/

const datos = vi.hoisted(() => {
  const fila = (id, nombre, extra = {}) => ({
    matriculaId: id, centro: 'ISEIE', titular: { nombre, email: `alumno${id}@prueba.test`, dni: '12345678Z' },
    curso: { ref: 12, nombre: 'Máster en Prueba' }, notaFinal: 8, umbral: 5, completado: true,
    actividades: { total: 4, calificadas: 4 }, propuesto: true, nexpediente: null,
    solicitud: { en: '2026-12-10T09:00:00Z', nombre }, decision: null, crm: null, edicion: null, firma: null,
    programaCrm: { programa: { horas: 100, modulos: [{ titulo: 'Módulo uno' }] }, formacion: null, motivo: null, editado: false, elegida: false },
    ...extra,
  });
  return {
    fila,
    tituloAlEmitir: true,
    pendientes: [
      fila(1, 'Ana Sin Cambiar'),
      fila(2, 'Luis Con Titulo', { edicion: { tituloEditado: 'Máster en Psicología Clínica' } }),
    ],
  };
});

const api = vi.hoisted(() => ({ editar: vi.fn() }));

vi.mock('@/shared/hooks/useToast', () => ({
  toast: () => {},
  useToast: () => ({ toasts: [], addListener: () => () => {} }),
}));

vi.mock('@/modules/certifex/api/certifex.api', () => ({
  emisionesApi: {
    estado: async () => ({ data: { conectado: true, nombre: 'CRM de prueba' } }),
    centros: async () => ({ data: [] }),
    cursos: async () => ({ data: [] }),
  },
  diplomasApi: {
    resumen: async () => ({ data: { pendientes: 2, rechazadas: 0, vigentes: 0, revocados: 0, terminados: 0, porAvisar: 0, sinEmitir: 0, porEnviar: 0 } }),
    solicitudes: async () => ({ data: { filas: datos.pendientes, total: datos.pendientes.length, pagina: 1, tam: 50 } }),
    porAvisar: async () => ({ data: { porAvisar: [], sinEmitir: [] } }),
    formaciones: async () => ({ data: { proyecto: { id: 1, nombre: 'ISEIE' }, motivo: null, formaciones: [], tituloAlEmitir: datos.tituloAlEmitir } }),
    editar: (...a) => api.editar(...a),
    aprobarEmitir: vi.fn(),
    emitir: vi.fn(),
    firma: vi.fn(),
    subirFirma: vi.fn(),
  },
}));

const { default: CertifexDiplomasPage, DialogoEditar } = await import('@/modules/certifex/pages/CertifexDiplomasPage');

beforeEach(() => {
  datos.tituloAlEmitir = true;
  api.editar.mockReset().mockImplementation(async (cambios) => ({ data: datos.fila(cambios.matriculaId, 'x') }));
});
afterEach(cleanup);

function abrirDialogo(c) {
  const alGuardar = vi.fn();
  render(<MemoryRouter><DialogoEditar c={c} alCerrar={() => {}} alGuardar={alGuardar} /></MemoryRouter>);
  return alGuardar;
}
const campoTitulo = () => screen.getByText('Título del diploma').closest('label').querySelector('input');
const guardar = () => screen.getByRole('button', { name: 'Guardar' });

describe('el título del diploma, antes de emitir (#1124)', () => {
  it('si el Certifex conectado no imprime el título, el campo no sale', async () => {
    datos.tituloAlEmitir = false;
    abrirDialogo(datos.fila(1, 'Ana Sin Cambiar'));
    await screen.findByText('Formación vendida');
    await waitFor(() => expect(screen.queryByText('Cargando el catálogo…')).toBeNull());
    expect(screen.queryByText('Título del diploma')).toBeNull();
  });

  it('si lo imprime, sale con el nombre del curso; cambiarlo manda el título y lo marca', async () => {
    const alGuardar = abrirDialogo(datos.fila(1, 'Ana Sin Cambiar'));
    await screen.findByText('Título del diploma');
    expect(campoTitulo().value).toBe('Máster en Prueba');
    expect(screen.queryByText('Cambiado a mano')).toBeNull();
    fireEvent.change(campoTitulo(), { target: { value: '  Máster en   Psicología Clínica ' } });
    expect(screen.getByText('Cambiado a mano')).toBeTruthy();
    fireEvent.click(guardar());
    await waitFor(() => expect(api.editar).toHaveBeenCalledTimes(1));
    expect(api.editar).toHaveBeenCalledWith({ matriculaId: 1, titulo: 'Máster en Psicología Clínica' });
    await waitFor(() => expect(alGuardar).toHaveBeenCalled());
  });

  it('«Volver al nombre del curso» lo quita: manda titulo null', async () => {
    abrirDialogo(datos.fila(2, 'Luis Con Titulo', { edicion: { tituloEditado: 'Máster en Psicología Clínica' } }));
    await screen.findByText('Título del diploma');
    expect(campoTitulo().value).toBe('Máster en Psicología Clínica');
    fireEvent.click(screen.getByRole('button', { name: 'Volver al nombre del curso' }));
    expect(campoTitulo().value).toBe('Máster en Prueba');
    fireEvent.click(guardar());
    await waitFor(() => expect(api.editar).toHaveBeenCalledWith({ matriculaId: 2, titulo: null }));
  });

  it('un título de menos de 3 caracteres no deja guardar', async () => {
    abrirDialogo(datos.fila(1, 'Ana Sin Cambiar'));
    await screen.findByText('Título del diploma');
    fireEvent.change(campoTitulo(), { target: { value: 'Ma' } });
    expect(screen.getByText('El título del diploma tiene de 3 a 300 caracteres.')).toBeTruthy();
    expect(guardar().disabled).toBe(true);
  });

  it('en la lista, la fila con el título cambiado lo dice', async () => {
    render(<MemoryRouter><CertifexDiplomasPage /></MemoryRouter>);
    await screen.findByText('Luis Con Titulo');
    const conTitulo = within(screen.getByText('Luis Con Titulo').closest('tr'));
    expect(conTitulo.getByText('Título cambiado a mano')).toBeTruthy();
    expect(conTitulo.getByText('El diploma dirá: Máster en Psicología Clínica')).toBeTruthy();
    expect(within(screen.getByText('Ana Sin Cambiar').closest('tr')).queryByText('Título cambiado a mano')).toBeNull();
  });
});
