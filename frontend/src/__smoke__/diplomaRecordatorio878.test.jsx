// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  #878 (gemela de CRM#1260) · Recordatorios al alumno que no contesta la confirmación
  de datos del diploma: se ve cuándo salió cada uno en Diplomas › Pendientes (la casilla
  «Esperando al alumno» y la etiqueta) y en la ficha del alumno (bloque «Diploma»).
*/

const datos = vi.hoisted(() => {
  const fila = (id, nombre, extra = {}) => ({
    matriculaId: id, centro: 'ISEIE', titular: { nombre, email: `alumno${id}@prueba.test`, dni: '12345678Z' },
    curso: { ref: 12, nombre: 'Máster en Prueba' }, notaFinal: 8, umbral: 5, completado: true,
    actividades: { total: 4, calificadas: 4 }, propuesto: true, nexpediente: null,
    solicitud: { en: '2026-11-20T09:00:00Z', nombre }, decision: null, crm: null, edicion: null, firma: null,
    programaCrm: { programa: { horas: 100, modulos: [{ titulo: 'Módulo uno' }] }, formacion: null, motivo: null, editado: false, elegida: false },
    confirmacion: null,
    ...extra,
  });
  const confirmacion = (extra = {}) => ({
    estado: 'pendiente', pedidaEn: '2026-12-01T10:00:00Z', caducaEn: '2026-12-08T10:00:00Z', enviadaEn: '2026-12-01T10:00:00Z',
    simulado: false, envioError: null, respondidaEn: null, sinAplicar: false, aplicarError: null,
    recordatorioEn: null, ultimoRecordatorioEn: null, recordatorioError: null, ...extra,
  });
  return {
    confirmacion,
    pendientes: [
      fila(1, 'Ana Recordada', { confirmacion: confirmacion({ recordatorioEn: '2026-12-04T10:00:00Z' }) }),
      fila(2, 'Luis Recién Pedido', { confirmacion: confirmacion() }),
    ],
    ficha: [],
  };
});

vi.mock('@/shared/hooks/useToast', () => ({
  toast: () => {},
  useToast: () => ({ toasts: [], addListener: () => () => {} }),
}));

vi.mock('@/modules/certifex/api/certifex.api', () => ({
  emisionesApi: {
    estado: async () => ({ data: { conectado: true, nombre: 'CRM de prueba' } }),
    centros: async () => ({ data: [{ codigo: 'ISEIE', nombre: 'ISEIE' }] }),
    cursos: async () => ({ data: [] }),
  },
  diplomasApi: {
    resumen: async () => ({ data: { pendientes: 2, rechazadas: 0, vigentes: 0, revocados: 0, terminados: 0, porAvisar: 0, sinEmitir: 0, porEnviar: 0 } }),
    solicitudes: async () => ({ data: { filas: datos.pendientes, total: datos.pendientes.length, pagina: 1, tam: 50 } }),
    porAvisar: async () => ({ data: { porAvisar: [], sinEmitir: [] } }),
    diplomas: async () => ({ data: { filas: [], total: 0, pagina: 1, tam: 50 } }),
    terminados: async () => ({ data: { filas: [], total: 0, pagina: 1, tam: 50 } }),
    formaciones: async () => ({ data: { proyecto: null, motivo: null, formaciones: [] } }),
    aprobarEmitir: vi.fn(),
    firma: vi.fn(),
  },
}));

vi.mock('@/shared/api/client', async (original) => {
  const real = await original();
  return {
    ...real,
    default: { ...real.default, get: vi.fn(async (url) => (String(url).endsWith('/diploma') ? { success: true, data: datos.ficha } : { success: true, data: null })) },
  };
});

const { default: CertifexDiplomasPage } = await import('@/modules/certifex/pages/CertifexDiplomasPage');
const { default: DiplomaDelAlumno } = await import('@/modules/clients/components/DiplomaDelAlumno');
const { leerConfirmacion, textoRecordatorios } = await import('@/modules/diploma-confirmacion/components/EstadoDelDiploma');

afterEach(cleanup);

const filaDe = (nombre) => screen.getByText(nombre).closest('tr');

describe('#878 · lo que se dice de los recordatorios', () => {
  it('ninguno, uno, los dos, y si el último no salió', () => {
    const c = datos.confirmacion;
    expect(textoRecordatorios(c())).toBeNull();
    expect(textoRecordatorios(c({ recordatorioEn: '2026-12-04T10:00:00Z' }))).toBe('Recordatorio enviado el 4 dic.');
    expect(textoRecordatorios(c({ recordatorioEn: '2026-12-04T10:00:00Z', ultimoRecordatorioEn: '2026-12-07T10:00:00Z' })))
      .toBe('Recordatorios enviados el 4 dic y el 7 dic.');
    // Si a los 3 días no pasó la vuelta, solo sale el del día antes.
    expect(textoRecordatorios(c({ ultimoRecordatorioEn: '2026-12-07T10:00:00Z' }))).toBe('Recordatorio enviado el 7 dic.');
    expect(textoRecordatorios(c({ recordatorioEn: '2026-12-04T10:00:00Z', recordatorioError: 'BLOQUEADO_POR_FRENO' })))
      .toBe('Recordatorio enviado el 4 dic. El último no salió: BLOQUEADO_POR_FRENO.');
  });

  it('la frase entera de «Datos pedidos» lo lleva; sin recordatorio, como antes', () => {
    const c = datos.confirmacion;
    expect(leerConfirmacion(c({ recordatorioEn: '2026-12-04T10:00:00Z' })).detalle).toMatch(/Hasta el 8 dic.*Recordatorio enviado el 4 dic\./);
    expect(leerConfirmacion(c()).detalle).not.toMatch(/Recordatorio/);
  });
});

describe('#878 · Diplomas › Pendientes', () => {
  it('la casilla «Esperando al alumno» dice cuándo salió el recordatorio; si no salió, nada', async () => {
    render(<MemoryRouter><CertifexDiplomasPage /></MemoryRouter>);
    await screen.findByText('Ana Recordada');

    const recordada = within(filaDe('Ana Recordada')).getByRole('status');
    expect(recordada.textContent).toMatch(/Esperando al alumno.*Hasta el 8 dic\..*Recordatorio enviado el 4 dic\./);

    const recien = within(filaDe('Luis Recién Pedido')).getByRole('status');
    expect(recien.textContent).not.toMatch(/Recordatorio/);
  });
});

describe('#878 · la ficha del alumno', () => {
  it('el bloque «Diploma» dice cuándo salieron los recordatorios', async () => {
    datos.ficha = [{
      matricula_id: 1, centro: 'ISEIE', project_id: 1, campus: 'ISEIE', estado: 'pendiente', curso_nombre: 'Máster en Prueba',
      pedido_at: '2026-12-01T10:00:00Z', caduca_at: '2026-12-08T10:00:00Z', enviado_at: '2026-12-01T10:00:00Z', envio_simulado: false,
      envio_error: null, respondido_at: null, aplicado_at: null, aplicar_error: null, nexpediente: null, emitido_at: null, diploma_enviado_at: null,
      recordatorio_1_at: '2026-12-04T10:00:00Z', recordatorio_2_at: '2026-12-07T10:00:00Z', recordatorio_error: null,
    }];
    render(<DiplomaDelAlumno leadId={7} />);
    expect(await screen.findByRole('heading', { name: /Diploma/ })).toBeTruthy();
    // La frase sale a la vista y en la etiqueta (para el lector de pantalla).
    expect(screen.getAllByText(/Recordatorios enviados el 4 dic y el 7 dic\./).length).toBeGreaterThan(0);
  });
});
