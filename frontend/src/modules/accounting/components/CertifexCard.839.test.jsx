// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';

/**
 * CRM-ISEIE#839 (gemela de CRM#1206) · Certifex en Integraciones, sin `.env`.
 *
 * La tarjeta de la conexión (de todo el CRM): dirección y clave comprobadas en
 * el navegador, la clave que no se vuelve a pintar, el secreto que se enseña
 * una vez al generarlo, la dirección de los avisos para copiar, «Probar» con
 * lo que deja hacer Certifex, el último aviso y «Quitar» con el diálogo del
 * CRM. Y el bloque «Diplomas» del campus: de dónde sale cada ajuste, solo lo
 * que cambia se manda, y sin `diplomas.ajustes` solo se ve.
 *
 *   npx vitest run src/modules/accounting/components/CertifexCard.839.test.jsx
 *   npx vitest run src/test/certifexPantalla1206.test.jsx      (360)
 */

afterEach(cleanup);

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: api }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/lib/certifexPanel', () => ({ useCertifexPanel: () => true }));
const permisos = vi.hoisted(() => ({ mapa: {} }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => permisos.mapa[k] === true }) }));

const { default: CertifexCard } = await import('@/modules/accounting/components/CertifexCard');
const { default: DiplomasDelCampusCard } = await import('@/modules/accounting/components/DiplomasDelCampusCard');

const CLAVE = `cfx_crm_${'A1b2C3d4'.repeat(5)}`;

const estado = (extra = {}) => ({
  falta_migracion: false,
  conectada: false,
  origen: null,
  url: null,
  publico_url: null,
  guardada: {
    hay: false, url: null, publico_url: null, tiene_clave: false, clave_cola: null,
    tiene_secreto: false, secreto_generado_at: null, puesta_por: null, actualizada_at: null,
  },
  secreto: { configurado: false, origen: null },
  servidor: { url: null, tiene_clave: false, tiene_secreto: false },
  ultima_prueba: null,
  ultimo_aviso: null,
  ruta_avisos: '/certifex/consultas',
  ...extra,
});
const conectada = (extra = {}) => estado({
  conectada: true, origen: 'pantalla', url: 'https://certifex.tech',
  guardada: {
    hay: true, url: 'https://certifex.tech', publico_url: null, tiene_clave: true, clave_cola: 'C3d4',
    tiene_secreto: true, secreto_generado_at: '2026-12-07T10:00:00Z', puesta_por: 'Carolina Ruiz', actualizada_at: '2026-12-07T10:00:00Z',
  },
  secreto: { configurado: true, origen: 'pantalla' },
  ultimo_aviso: { at: '2026-12-07T11:30:00Z', tipo: 'solicitud' },
  ...extra,
});

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  permisos.mapa = { 'integrations.view': true, 'integrations.certifex': true, 'diplomas.ajustes': true };
});

describe('la tarjeta de Certifex', () => {
  it('sin integrations.certifex no sale ni pregunta', async () => {
    permisos.mapa = { 'integrations.view': true };
    const { container } = render(<CertifexCard />);
    expect(container.innerHTML).toBe('');
    expect(api.get).not.toHaveBeenCalled();
  });

  it('comprueba la dirección y la clave antes de mandar, guarda y enseña lo que deja hacer', async () => {
    api.get.mockResolvedValue({ success: true, data: estado() });
    api.put.mockResolvedValue({ success: true, data: {
      prueba: { ok: true, mensaje: 'Certifex reconoce a este CRM como «CRM», con los campus ISEIH y PSIKO. Deja emitir diplomas y revertir.' },
      estado: conectada(),
    } });
    render(<CertifexCard />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/integrations/certifex'));
    const guardar = await screen.findByRole('button', { name: /Guardar/ });
    expect(guardar.disabled).toBe(true);
    // Los pasos, abiertos mientras no está conectado.
    expect(screen.getByText(/la clave de este CRM/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Dirección de Certifex/), { target: { value: 'https://certifex.tech/api/crm/v1' } });
    expect(screen.getByText(/Pon solo la dirección principal/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Dirección de Certifex/), { target: { value: 'https://certifex.tech' } });
    fireEvent.change(screen.getByLabelText(/Clave del CRM/), { target: { value: 'abc' } });
    expect(screen.getByText(/empieza por «cfx_crm_»/)).toBeTruthy();
    expect(guardar.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Clave del CRM/), { target: { value: CLAVE } });
    expect(guardar.disabled).toBe(false);

    fireEvent.click(guardar);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/integrations/certifex', { url: 'https://certifex.tech', publico_url: null, clave: CLAVE }));
    expect(await screen.findByText(/reconoce a este CRM como «CRM»/)).toBeTruthy();
    // La clave no se queda pintada: solo su cola.
    expect(screen.getByLabelText(/Clave del CRM/).value).toBe('');
    expect(document.body.innerHTML).not.toContain(CLAVE);
    expect(screen.getByText('C3d4')).toBeTruthy();
  });

  it('dice de dónde sale la conexión, el último aviso y la dirección de los avisos para copiar', async () => {
    api.get.mockResolvedValue({ success: true, data: conectada() });
    render(<CertifexCard />);
    expect((await screen.findByTestId('certifex-origen')).textContent).toMatch(/puesta en esta pantalla/);
    expect(screen.getByTestId('certifex-ultimo-aviso').textContent).toMatch(/una solicitud de diploma/);
    expect(screen.getByTestId('certifex-direccion-avisos').textContent).toMatch(/\/api\/certifex\/consultas$/);
    expect(screen.getByRole('button', { name: 'Copiar la dirección de los avisos' })).toBeTruthy();
  });

  it('con lo del .env lo dice, y que lo de aquí manda', async () => {
    api.get.mockResolvedValue({ success: true, data: estado({
      conectada: true, origen: 'servidor', url: 'https://certifex.test',
      servidor: { url: 'https://certifex.test', tiene_clave: true, tiene_secreto: true },
      secreto: { configurado: true, origen: 'servidor' },
    }) });
    render(<CertifexCard />);
    expect((await screen.findByTestId('certifex-origen')).textContent).toMatch(/del servidor \(\.env\), de reserva.*manda sobre él/);
  });

  it('«Rotar» pide confirmación con el diálogo del CRM y enseña el secreto una sola vez', async () => {
    const confirmar = vi.spyOn(window, 'confirm');
    api.get.mockResolvedValue({ success: true, data: conectada() });
    api.post.mockResolvedValue({ success: true, data: { secreto: 'a'.repeat(64), rotado: true, estado: conectada() } });
    render(<CertifexCard />);
    fireEvent.click(await screen.findByRole('button', { name: /Rotar/ }));
    expect(confirmar).not.toHaveBeenCalled();
    expect(await screen.findByText('¿Rotar el secreto de los avisos?')).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
    const botones = screen.getAllByRole('button', { name: 'Rotar' });
    fireEvent.click(botones[botones.length - 1]);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/integrations/certifex/secreto', {}));
    expect((await screen.findByTestId('certifex-secreto-nuevo')).textContent).toBe('a'.repeat(64));
    expect(screen.getByText(/no se vuelve a enseñar/)).toBeTruthy();
  });

  it('«Probar» con la clave mala lo dice en castellano', async () => {
    api.get.mockResolvedValue({ success: true, data: conectada() });
    api.post.mockResolvedValue({ success: true, data: { ok: false, mensaje: 'Certifex no acepta esta clave. Cópiala otra vez entera.', estado: conectada() } });
    render(<CertifexCard />);
    fireEvent.click(await screen.findByRole('button', { name: /Probar/ }));
    expect((await screen.findByTestId('certifex-prueba')).textContent).toMatch(/Certifex no acepta esta clave/);
    expect(api.post).toHaveBeenCalledWith('/integrations/certifex/probar', {});
  });

  it('«Quitar» con el diálogo del CRM, no con confirm()', async () => {
    const confirmar = vi.spyOn(window, 'confirm');
    api.get.mockResolvedValue({ success: true, data: conectada() });
    api.delete.mockResolvedValue({ success: true, data: estado() });
    render(<CertifexCard />);
    fireEvent.click(await screen.findByRole('button', { name: /Quitar/ }));
    expect(confirmar).not.toHaveBeenCalled();
    expect(await screen.findByText('¿Quitar la conexión con Certifex?')).toBeTruthy();
    const botones = screen.getAllByRole('button', { name: 'Quitar' });
    fireEvent.click(botones[botones.length - 1]);
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/integrations/certifex'));
  });
});

const diplomas = (extra = {}) => ({
  campus: { id: 10, nombre: 'Campus Demo' },
  modulo_encendido: true,
  ajustes: {
    confirmacion: { valor: true, origen: 'defecto', de_serie: true, variable: 'DIPLOMA_CONFIRMACION_CENTROS' },
    dias: { valor: 7, origen: 'servidor', de_serie: 7, variable: 'DIPLOMA_CONFIRMACION_DIAS' },
    intentos: { valor: 5, origen: 'defecto', de_serie: 5, variable: 'DIPLOMA_CONFIRMACION_INTENTOS' },
    enviar_correo: { valor: false, origen: 'defecto', de_serie: false, variable: 'DIPLOMA_CONFIRMACION_ENVIAR_CORREO' },
    automatica: { valor: false, origen: 'defecto', de_serie: false, variable: 'DIPLOMA_CONFIRMACION_AUTO' },
  },
  limites: { dias: [1, 60], intentos: [1, 50] },
  cambiado_por: null,
  cambiado_at: null,
  ...extra,
});

describe('el bloque «Diplomas» del campus', () => {
  it('«volver al de serie» no borra lo escrito sin guardar en otro campo', async () => {
    const puesto = diplomas();
    puesto.ajustes.confirmacion = { ...puesto.ajustes.confirmacion, valor: false, origen: 'pantalla' };
    api.get.mockResolvedValue({ success: true, data: puesto });
    api.put.mockResolvedValue({ success: true, data: diplomas() });
    render(<DiplomasDelCampusCard projectId={10} />);
    fireEvent.change(await screen.findByLabelText('Días para contestar'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: /volver al de serie/ }));
    await waitFor(() => expect(screen.queryByText('puesto aquí')).toBeNull());
    expect(screen.getByLabelText('Días para contestar').value).toBe('12');
  });

  it('al cambiar de campus, la respuesta tardía del anterior no pisa la del nuevo', async () => {
    const conDias = (valor) => {
      const d = diplomas();
      d.ajustes.dias = { ...d.ajustes.dias, valor };
      return { success: true, data: d };
    };
    let llegaElDiez;
    api.get.mockImplementation((url) => (url.endsWith('projectId=10')
      ? new Promise((r) => { llegaElDiez = () => r(conDias(3)); })
      : Promise.resolve(conDias(20))));
    const { rerender } = render(<DiplomasDelCampusCard projectId={10} />);
    rerender(<DiplomasDelCampusCard projectId={11} />);
    expect((await screen.findByLabelText('Días para contestar')).value).toBe('20');
    await act(async () => { llegaElDiez(); });
    expect(screen.getByLabelText('Días para contestar').value).toBe('20');
  });

  it('dice de dónde sale cada ajuste y manda solo lo que cambia', async () => {
    api.get.mockResolvedValue({ success: true, data: diplomas() });
    const despues = diplomas();
    despues.ajustes.confirmacion = { ...despues.ajustes.confirmacion, valor: false, origen: 'pantalla' };
    despues.ajustes.dias = { ...despues.ajustes.dias, valor: 10, origen: 'pantalla' };
    api.put.mockResolvedValue({ success: true, data: despues });
    render(<DiplomasDelCampusCard projectId={10} />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/integrations/certifex/diplomas?projectId=10'));
    expect(await screen.findByText('del servidor')).toBeTruthy();
    expect(screen.getAllByText('de serie').length).toBe(4);

    fireEvent.click(screen.getByRole('radio', { name: 'No, se emite directo' }));
    fireEvent.change(screen.getByLabelText('Días para contestar'), { target: { value: '0' } });
    expect(screen.getByText(/Días para contestar: de 1 a 60/)).toBeTruthy();
    const guardar = screen.getByRole('button', { name: /Guardar/ });
    expect(guardar.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Días para contestar'), { target: { value: '10' } });
    expect(screen.getByText('2 cambios sin guardar')).toBeTruthy();
    fireEvent.click(guardar);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/integrations/certifex/diplomas', { projectId: 10, confirmacion: false, dias: 10 }));
    expect((await screen.findAllByText('puesto aquí')).length).toBe(2);

    // «volver al de serie» manda null solo en ese ajuste.
    api.put.mockResolvedValue({ success: true, data: diplomas() });
    fireEvent.click(screen.getAllByRole('button', { name: /volver al de serie/ })[0]);
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/integrations/certifex/diplomas', { projectId: 10, confirmacion: null }));
  });

  it('con el módulo apagado para todo el CRM, lo avisa', async () => {
    api.get.mockResolvedValue({ success: true, data: diplomas({ modulo_encendido: false }) });
    render(<DiplomasDelCampusCard projectId={10} />);
    expect((await screen.findByTestId('diplomas-modulo-apagado')).textContent).toMatch(/Configuración › Módulos/);
  });

  it('sin diplomas.ajustes, solo se ve', async () => {
    permisos.mapa = { 'integrations.view': true };
    api.get.mockResolvedValue({ success: true, data: diplomas() });
    render(<DiplomasDelCampusCard projectId={10} />);
    expect(await screen.findByText(/Solo para ver/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Guardar/ })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Sí, se pide' }).disabled).toBe(true);
    expect(screen.getByLabelText('Días para contestar').disabled).toBe(true);
  });

  it('si no carga, lo dice', async () => {
    api.get.mockRejectedValue({ data: { error: 'Sin acceso a ese campus' } });
    render(<DiplomasDelCampusCard projectId={10} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Sin acceso a ese campus/);
  });
});
