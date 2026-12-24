// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1228 (gemela de CRM#1611) · «Enviar al alumno» no reenvía un diploma ya enviado.

  Lo que se fija, con la página de verdad y la API doblada (ningún correo sale de aquí):
   · «Enviar al alumno» de la fila pide el envío SIN `reenviar` (el servidor manda entonces
     `soloSinEnviar` a Certifex); «Reenviar» lo pide con `reenviar: true`;
   · si Certifex no lo vuelve a mandar porque el alumno ya lo tenía (`omitido`), la pantalla dice
     «ya se le había enviado» (o «ya se le entregó desde Certifex»), aparte y no como fallo;
   · en el lote, lo que ya tenían se cuenta aparte en el resumen, no con lo que no salió.
*/

const datos = vi.hoisted(() => {
  const diploma = (n, extra = {}) => {
    const nexpediente = `ISEIE-2026-${String(n).padStart(6, '0')}-AAAA`;
    return {
      nexpediente, centro: 'ISEIE', alumno: `Alumna ${n}`, titulacion: 'Diplomado en Prueba', cursoRef: 12, emitidoEn: '2026-11-20T10:00:00Z',
      emitidaPor: 'u9@prueba.test (CRM ISEIE)', revocada: false, revocacion: null, verificarUrl: `https://certifex.test/c/${nexpediente}`,
      diplomaUrl: null, aviso: null, emitidoEnCrm: true, titularEmail: `alumna${n}@prueba.test`, sinCorreo: false, ...extra,
    };
  };
  const enviado = { resultado: 'enviado', en: '2026-11-21T10:00:00Z', por: 'u9@prueba.test (CRM ISEIE)' };
  return { diploma, enviado, diplomas: [], toasts: [] };
});
const { diploma, enviado } = datos;
const exp = (n) => `ISEIE-2026-${String(n).padStart(6, '0')}-AAAA`;

vi.mock('@/shared/hooks/useToast', () => ({
  toast: (t) => { datos.toasts.push(t); },
  useToast: () => ({ toasts: [], addListener: () => () => {} }),
}));

vi.mock('@/modules/certifex/api/certifex.api', () => ({
  emisionesApi: {
    estado: async () => ({ data: { conectado: true, nombre: 'CRM de prueba' } }),
    centros: async () => ({ data: [{ codigo: 'ISEIE', nombre: 'ISEIE', moodleUrl: null, logo: null, activo: true, cursos: 1, matriculados: 3, porDecidir: 0, aprobadasSinEmitir: 0, rechazadas: 0, emitidas: 3 }] }),
    cursos: async () => ({ data: [] }),
    diploma: async () => new Blob(['%PDF'], { type: 'application/pdf' }),
  },
  diplomasApi: {
    resumen: async () => ({ data: { pendientes: 0, rechazadas: 0, vigentes: datos.diplomas.length, revocados: 0, terminados: 0, porAvisar: 0, sinEmitir: 0, porEnviar: 0 } }),
    solicitudes: async () => ({ data: { filas: [], total: 0, pagina: 1, tam: 50 } }),
    porAvisar: async () => ({ data: { porAvisar: [], sinEmitir: [] } }),
    diplomas: vi.fn(async () => ({ data: { filas: datos.diplomas, total: datos.diplomas.length, pagina: 1, tam: 50 } })),
    terminados: async () => ({ data: { filas: [], total: 0, pagina: 1, tam: 50 } }),
    formaciones: async () => ({ data: { proyecto: null, motivo: null, formaciones: [] } }),
    avisos: vi.fn(),
    avisosLote: vi.fn(),
  },
}));

const { default: CertifexDiplomasPage } = await import('@/modules/certifex/pages/CertifexDiplomasPage');
const { diplomasApi } = await import('@/modules/certifex/api/certifex.api');

afterEach(cleanup);
beforeEach(() => {
  datos.toasts = [];
  diplomasApi.avisos.mockReset();
  diplomasApi.avisosLote.mockReset();
  diplomasApi.avisos.mockImplementation(async (exps) => ({
    data: { correoActivo: true, resultados: exps.map((n) => ({ nexpediente: n, ok: true, resultado: 'enviado' })) },
  }));
});

async function abrirEmitidos() {
  render(<MemoryRouter initialEntries={['/?pestana=enviados']}><CertifexDiplomasPage soloEmitir /></MemoryRouter>);
  await screen.findByText(datos.diplomas[0].alumno);
}
const fila = (n) => screen.getByText(`Alumna ${n}`).closest('tr');
async function confirmar(boton) {
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: boton }));
}
const panelYa = () => document.querySelector('[data-envio="ya-lo-tenian"]');

describe('#1228 · en la fila', () => {
  it('«Enviar al alumno» no pide reenviar; si Certifex ya se lo había mandado, lo dice y no es un fallo', async () => {
    datos.diplomas = [diploma(1)];
    diplomasApi.avisos.mockImplementation(async (exps) => ({
      data: { correoActivo: true, resultados: exps.map((n) => ({ nexpediente: n, ok: false, omitido: 'ya_enviado', error: 'Ya se le envió: no se vuelve a mandar.' })) },
    }));
    await abrirEmitidos();
    fireEvent.click(within(fila(1)).getByRole('button', { name: /^Enviar al alumno$/ }));
    await confirmar('Enviar');
    await waitFor(() => expect(diplomasApi.avisos).toHaveBeenCalledTimes(1));
    expect(diplomasApi.avisos).toHaveBeenCalledWith([exp(1)], { reenviar: false });
    await waitFor(() => expect(datos.toasts.at(-1)).toMatchObject({ title: 'Ya se le había enviado', description: 'No se le ha vuelto a mandar. Para mandarlo otra vez, «Reenviar».' }));
    expect(datos.toasts.at(-1).variant).toBeUndefined();
    await waitFor(() => expect(panelYa()).toBeTruthy());
    expect(within(panelYa()).getByText('1 ya lo tenía: no se le ha vuelto a mandar')).toBeTruthy();
    expect(within(panelYa()).getByText(/^Ya se le había enviado: no se le ha vuelto a mandar/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/el correo está apagado en el servidor de Certifex/)).toBeNull();
  });

  it('entregado desde el panel de Certifex: «ya se le entregó desde Certifex»', async () => {
    datos.diplomas = [diploma(1)];
    diplomasApi.avisos.mockImplementation(async (exps) => ({
      // Certifex dice correoActivo false, pero no se aprobó nada: no hay correo apagado que avisar.
      data: { correoActivo: false, resultados: exps.map((n) => ({ nexpediente: n, ok: false, omitido: 'entregado', error: 'Ya se le entregó.' })) },
    }));
    await abrirEmitidos();
    fireEvent.click(within(fila(1)).getByRole('button', { name: /^Enviar al alumno$/ }));
    await confirmar('Enviar');
    await waitFor(() => expect(datos.toasts.at(-1)?.title).toBe('Ya se le entregó desde Certifex'));
    await waitFor(() => expect(panelYa()).toBeTruthy());
    expect(within(panelYa()).getByText(/^Ya se le entregó desde Certifex: no se le ha vuelto a mandar/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/el correo está apagado en el servidor de Certifex/)).toBeNull();
  });

  it('«Reenviar» pide reenviar: sale aunque ya lo tuviera', async () => {
    datos.diplomas = [diploma(1, { aviso: enviado })];
    await abrirEmitidos();
    fireEvent.click(within(fila(1)).getByRole('button', { name: /^Reenviar$/ }));
    await confirmar('Reenviar');
    await waitFor(() => expect(diplomasApi.avisos).toHaveBeenCalledWith([exp(1)], { reenviar: true }));
    await waitFor(() => expect(datos.toasts.at(-1)?.title).toBe('1 diploma enviado al alumno'));
    expect(panelYa()).toBeNull();
  });
});

describe('#1228 · en el lote', () => {
  it('lo que ya tenían se cuenta aparte en el resumen, no con lo que no salió', async () => {
    datos.diplomas = [diploma(1), diploma(2), diploma(3), diploma(4)];
    diplomasApi.avisosLote.mockImplementation(async () => ({
      data: {
        correoActivo: true,
        resultados: [
          { nexpediente: exp(1), ok: true, resultado: 'enviado' },
          { nexpediente: exp(4), ok: false, resultado: 'error' },
        ],
        omitidos: [
          { nexpediente: exp(2), motivo: 'ya_enviado', error: 'Ya se le envió.' },
          { nexpediente: exp(3), motivo: 'entregado', error: 'Certifex ya se lo entregó.' },
        ],
      },
    }));
    await abrirEmitidos();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Elegir toda la página' }));
    fireEvent.click(screen.getByRole('button', { name: /^Enviar al alumno \(4\)$/ }));
    await confirmar('Enviar');
    await waitFor(() => expect(datos.toasts.at(-1)).toMatchObject({
      title: '1 diploma enviado al alumno',
      description: '2 ya lo tenían: no se les ha vuelto a mandar. 1 sin enviar: el motivo, en pantalla.',
    }));
    expect(within(panelYa()).getByText('2 ya lo tenían: no se les ha vuelto a mandar')).toBeTruthy();
    expect(within(panelYa()).getByText(/^Ya se le había enviado/)).toBeTruthy();
    expect(within(panelYa()).getByText(/^Ya se le entregó desde Certifex/)).toBeTruthy();
    const aviso = screen.getByRole('alert');
    expect(within(aviso).getByText('1 no se ha podido completar')).toBeTruthy();
    expect(within(aviso).queryByText(/Ya se le/)).toBeNull();
  });

  it('si todos lo tenían ya: ni fallo ni correo apagado', async () => {
    datos.diplomas = [diploma(1), diploma(2)];
    diplomasApi.avisosLote.mockImplementation(async (exps) => ({
      data: { correoActivo: null, resultados: [], omitidos: exps.map((n) => ({ nexpediente: n, motivo: 'ya_enviado', error: 'Ya se le envió.' })) },
    }));
    await abrirEmitidos();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Elegir toda la página' }));
    fireEvent.click(screen.getByRole('button', { name: /^Enviar al alumno \(2\)$/ }));
    await confirmar('Enviar');
    await waitFor(() => expect(datos.toasts.at(-1)?.title).toBe('Ya lo tenían: ninguno de los 2 se ha vuelto a mandar'));
    expect(datos.toasts.at(-1).variant).toBeUndefined();
    expect(within(panelYa()).getByText('2 ya lo tenían: no se les ha vuelto a mandar')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/el correo está apagado en el servidor de Certifex/)).toBeNull();
  });
});
