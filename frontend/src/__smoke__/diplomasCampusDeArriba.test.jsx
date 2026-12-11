// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  Diego, 10/12/2026: en Academia IA el panel de Diplomas enseñaba «todo Psiko Aprende»,
  y en «Nuevo diploma» «salen todos los campus». Con un campus elegido arriba, el panel
  abre filtrado por ese campus y «Nuevo diploma» solo ofrece ese. Con «Todos», como antes.
*/
const ctx = vi.hoisted(() => ({ valor: null }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContextOpcional: () => ctx.valor, useProjectContext: () => ctx.valor }));
const datos = vi.hoisted(() => {
  const fila = (id, nombre, dni, extra = {}) => ({
    matriculaId: id, centro: 'PSIKO', titular: { nombre, email: `alumno${id}@prueba.test`, dni },
    curso: { ref: 12, nombre: 'Diplomado en Prueba' }, notaFinal: 8, umbral: 5, completado: true,
    actividades: { total: 4, calificadas: 4 }, propuesto: true, nexpediente: null,
    solicitud: { en: '2026-10-20T09:00:00Z', nombre }, decision: null, crm: null, edicion: null, firma: null,
    programaCrm: { programa: { horas: 100, modulos: [{ titulo: 'Módulo uno' }] }, formacion: null, motivo: null, editado: false, elegida: false },
    ...extra,
  });
  const aprobada = { decision: { decision: 'aprobada', motivo: null, decididoPor: 'x', decididoEn: '2026-10-20T10:00:00Z', refExterna: null } };
  const rechazada = { decision: { decision: 'rechazada', motivo: 'No pagó', decididoPor: 'x', decididoEn: '2026-10-20T10:00:00Z', refExterna: null } };
  const diploma = (nexpediente, alumno, extra = {}) => ({
    nexpediente, centro: 'PSIKO', alumno, titulacion: 'Diplomado en Prueba', cursoRef: 12, emitidoEn: '2026-10-20T10:00:00Z',
    emitidaPor: 'Dayana (CRM ISEIH)', revocada: false, revocacion: null, verificarUrl: `https://certifex.test/c/${nexpediente}`,
    diplomaUrl: null, aviso: null, emitidoEnCrm: true, imprenta: true, ...extra,
  });
  return {
    pendientes: [fila(1, 'Ana Con Documento', '12345678Z'), fila(2, 'Luis Sin Documento', null)],
    rechazadas: [fila(3, 'Pepa Rechazada', '12345678Z', rechazada)],
    sinEmitir: [fila(4, 'Olga Aprobada', 'X1234567L', aprobada)],
    porAvisar: [fila(5, 'Eva Por Avisar', 'Y1234567L', { ...aprobada, nexpediente: 'PSIKO-2026-000005-AAAA', diploma: diploma('PSIKO-2026-000005-AAAA', 'Eva Por Avisar') })],
    diplomas: [diploma('PSIKO-2026-000009-BBBB', 'Rosa Emitida')],
    terminados: [fila(7, 'Marta Terminó Sinpedir', null, { solicitud: null, curso: { ref: 34, nombre: 'Diplomado en Danzaterapia' } })],
    toasts: [],
  };
});

vi.mock('@/shared/hooks/useToast', () => ({
  toast: (t) => { datos.toasts.push(t); },
  useToast: () => ({ toasts: [], addListener: () => () => {} }),
}));

vi.mock('@/modules/certifex/api/certifex.api', () => ({
  emisionesApi: {
    estado: async () => ({ data: { conectado: true, nombre: 'CRM de prueba' } }),
    centros: async () => ({ data: [{ codigo: 'ACADEMIAIA', nombre: 'Academia IA', moodleUrl: null, logo: null, activo: true, cursos: 1, matriculados: 1, porDecidir: 0, aprobadasSinEmitir: 0, rechazadas: 0, emitidas: 1 }, { codigo: 'PSIKO', nombre: 'Psiko Aprende', moodleUrl: null, logo: null, activo: true, cursos: 1, matriculados: 3, porDecidir: 1, aprobadasSinEmitir: 0, rechazadas: 0, emitidas: 1 }] }),
    cursos: async () => ({ data: [] }),
    diploma: async () => new Blob(['%PDF'], { type: 'application/pdf' }),
    // Emisiones: una sin pedir («Propuesto»), una ya pedida y una con diploma.
    listar: vi.fn(async () => ({ data: { filas: [
      { ...datos.terminados[0], matriculaId: 8, titular: { nombre: 'Nuria Propuesta Sinpedir', email: 'n@prueba.test', dni: null }, propuesto: true },
      { ...datos.pendientes[0], matriculaId: 9, titular: { nombre: 'Pablo Ya Pedido', email: 'p@prueba.test', dni: null } },
      { ...datos.terminados[0], matriculaId: 10, titular: { nombre: 'Quique Con Diploma', email: 'q@prueba.test', dni: null }, nexpediente: 'PSIKO-2026-000010-EEEE' },
    ], total: 3, pagina: 1, tam: 50 } })),
  },
  diplomasApi: {
    resumen: async () => ({ data: { pendientes: 2, rechazadas: 1, vigentes: 1, revocados: 0, terminados: 0, porAvisar: 1, sinEmitir: 1, porEnviar: 1 } }),
    solicitudes: vi.fn(async (f) => ({ data: f?.estado === 'rechazada'
      ? { filas: datos.rechazadas, total: datos.rechazadas.length, pagina: 1, tam: 50 }
      : { filas: datos.pendientes, total: datos.pendientes.length, pagina: 1, tam: 50 } })),
    porAvisar: async () => ({ data: { porAvisar: datos.porAvisar, sinEmitir: datos.sinEmitir } }),
    diplomas: async () => ({ data: { filas: datos.diplomas, total: datos.diplomas.length, pagina: 1, tam: 50 } }),
    terminados: vi.fn(async () => ({ data: { filas: datos.terminados, total: datos.terminados.length, pagina: 1, tam: 50 } })),
    pedir: vi.fn(async (d) => ({ data: { matriculaId: d.matriculaId, centro: d.centro, curso: 'Diplomado en Danzaterapia', nombre: 'Marta Terminó Sinpedir', yaPedido: false } })),
    formaciones: async () => ({ data: { proyecto: null, motivo: null, formaciones: [] } }),
    firma: vi.fn(),
    corregirNombre: vi.fn(async () => ({ data: { ok: true } })),
    corregirTitulo: vi.fn(async () => ({ data: { ok: true } })),
  },
}));

const { default: CertifexDiplomasPage } = await import('@/modules/certifex/pages/CertifexDiplomasPage');
const { diplomasApi } = await import('@/modules/certifex/api/certifex.api');

const PROYECTOS = [{ id: 2, nombre: 'Psiko Aprende', slug: 'psiko-aprende' }, { id: 5, nombre: 'ACADEMIA IA', slug: 'academia-ia' }];
afterEach(() => { cleanup(); ctx.valor = null; diplomasApi.solicitudes.mockClear(); });

async function abrir() {
  render(<MemoryRouter><CertifexDiplomasPage /></MemoryRouter>);
  await waitFor(() => expect(diplomasApi.solicitudes).toHaveBeenCalled());
}
const centrosPedidos = () => diplomasApi.solicitudes.mock.calls.map((c) => c[0]?.centro ?? '');

describe('Diplomas con un campus elegido arriba', () => {
  it('en Academia IA abre con Academia IA, no con todos los campus', async () => {
    ctx.valor = { activeProject: { id: 5 }, projects: PROYECTOS, isAllProjects: false };
    await abrir();
    await waitFor(() => expect(centrosPedidos()).toContain('ACADEMIAIA'));
  });

  it('«Nuevo diploma» solo ofrece el campus de arriba', async () => {
    ctx.valor = { activeProject: { id: 5 }, projects: PROYECTOS, isAllProjects: false };
    await abrir();
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo diploma/ }));
    const dialogo = await screen.findByRole('dialog', { name: /Nuevo diploma/ });
    expect(dialogo.textContent).toContain('Academia IA');
    expect(dialogo.textContent).not.toContain('Psiko Aprende');
  });

  it('con «Todos» sigue con todos los campus', async () => {
    ctx.valor = { activeProject: { id: null }, projects: PROYECTOS, isAllProjects: true };
    await abrir();
    await new Promise((ok) => setTimeout(ok, 100));
    expect(centrosPedidos().every((c) => c === '')).toBe(true);
  });
});
