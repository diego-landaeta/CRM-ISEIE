// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno y la limpieza entre pruebas se ponen aquí.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

afterEach(() => cleanup());

/**
 * #869 · «Avisar al tutor»: el buzón y el nombre del remitente, desde la
 * pantalla. Al pie de Comisiones de tutores, «Remitente del aviso al tutor»:
 * por empresa, con qué sale hoy y de dónde, sus dos campos (el correo,
 * validado), Guardar, «Probar» (dice si Brevo no tiene verificado el
 * remitente) y «Volver a lo de antes». Cambiarlo pide `tutores.ajustes`.
 */

const api = vi.hoisted(() => ({
  remitentesDelAviso: vi.fn(), guardarRemitenteDelAviso: vi.fn(), probarRemitenteDelAviso: vi.fn(),
}));
const permisos = vi.hoisted(() => ({ v: {} }));
vi.mock('@/modules/tutores/api/tutores.api', () => ({ tutoresApi: api }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => !!permisos.v[k] }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: RemitenteDelAviso, deDondeSale, correoValido } = await import('@/modules/tutores/components/RemitenteDelAviso');

const empresa = (extra = {}) => ({
  id: 1, nombre: 'CEDIA', razon_social: 'CEDIA SL', campus: [5], email_empresa: 'admin@cedia.test',
  en_pantalla: null, cambiado_por: null, cambiado_at: null,
  sale_de: { email: 'admin@cedia.test', nombre: 'CEDIA · Facturación', origen_email: 'empresa', origen_nombre: 'marca' },
  ...extra,
});

async function abrir() {
  render(<RemitenteDelAviso />);
  fireEvent.click(await screen.findByRole('button', { name: /Remitente del aviso al tutor/ }));
  return screen.findByLabelText('Buzón de facturación');
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  permisos.v = { 'tutores.gestionar': true, 'tutores.ajustes': true };
  api.remitentesDelAviso.mockResolvedValue({ success: true, data: [empresa()] });
});

describe('#869 · el remitente del aviso, en Comisiones', () => {
  it('dice con qué sale hoy y de dónde, también plegado', async () => {
    render(<RemitenteDelAviso />);
    expect(await screen.findByText('CEDIA: admin@cedia.test')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Remitente del aviso al tutor/ }));
    const fila = await screen.findByText(/Sale hoy de/);
    expect(fila.textContent).toMatch(/admin@cedia\.test \(el correo de la empresa\) como CEDIA · Facturación \(el de la marca\)/);
    expect(screen.getByText(/contesta a este buzón con su factura/)).toBeTruthy();
  });

  it('guarda el buzón y el nombre de la empresa', async () => {
    api.guardarRemitenteDelAviso.mockResolvedValue({ success: true, data: empresa({
      en_pantalla: { email: 'facturas@cedia.test', nombre: 'CEDIA · Facturas' }, cambiado_por: 'Ángel', cambiado_at: '2026-12-14T10:00:00Z',
      sale_de: { email: 'facturas@cedia.test', nombre: 'CEDIA · Facturas', origen_email: 'pantalla', origen_nombre: 'pantalla' },
    }) });
    const buzon = await abrir();
    fireEvent.change(buzon, { target: { value: ' facturas@cedia.test ' } });
    fireEvent.change(screen.getByLabelText('Nombre del remitente'), { target: { value: 'CEDIA · Facturas' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.guardarRemitenteDelAviso)
      .toHaveBeenCalledWith(1, { email: 'facturas@cedia.test', nombre: 'CEDIA · Facturas' }));
    expect(await screen.findByText(/Puesto aquí por Ángel/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Volver a lo de antes/ })).toBeTruthy();
  });

  it('un buzón que no es un correo: lo dice y no deja guardar ni probar', async () => {
    const buzon = await abrir();
    fireEvent.change(buzon, { target: { value: 'facturas-cedia' } });
    expect(screen.getByRole('alert').textContent).toBe('Ese buzón no es un correo válido');
    expect(screen.getByRole('button', { name: 'Guardar' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Probar/ }).disabled).toBe(true);
  });

  it('«Probar» manda lo del formulario y enseña lo que dice el servidor si Brevo no lo tiene verificado', async () => {
    api.probarRemitenteDelAviso.mockResolvedValue({ success: true, data: {
      enviado: true, verificado: false, desde: 'nuevo@cedia.test', nombre: 'X',
      mensaje: 'Brevo no ha aceptado nuevo@cedia.test como remitente (HTTP_400). Casi siempre es que no está verificado en Brevo.',
    } });
    const buzon = await abrir();
    fireEvent.change(buzon, { target: { value: 'nuevo@cedia.test' } });
    fireEvent.click(screen.getByRole('button', { name: /Probar/ }));
    await waitFor(() => expect(api.probarRemitenteDelAviso).toHaveBeenCalledWith(1, { email: 'nuevo@cedia.test', nombre: null }));
    expect((await screen.findByRole('status')).textContent).toMatch(/no está verificado en Brevo/);
    expect(api.guardarRemitenteDelAviso).not.toHaveBeenCalled();
  });

  it('«Volver a lo de antes» manda los dos vacíos', async () => {
    api.remitentesDelAviso.mockResolvedValue({ success: true, data: [empresa({
      en_pantalla: { email: 'facturas@cedia.test', nombre: null },
      sale_de: { email: 'facturas@cedia.test', nombre: 'CEDIA · Facturación', origen_email: 'pantalla', origen_nombre: 'marca' },
    })] });
    api.guardarRemitenteDelAviso.mockResolvedValue({ success: true, data: empresa() });
    await abrir();
    fireEvent.click(screen.getByRole('button', { name: /Volver a lo de antes/ }));
    await waitFor(() => expect(api.guardarRemitenteDelAviso).toHaveBeenCalledWith(1, { email: null, nombre: null }));
  });

  it('sin `tutores.ajustes`: se ve, los campos desactivados y dice qué permiso falta', async () => {
    permisos.v = { 'tutores.gestionar': true };
    const buzon = await abrir();
    expect(buzon.disabled).toBe(true);
    expect(screen.getByLabelText('Nombre del remitente').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Probar/ })).toBeNull();
    expect(screen.getByText(/Ajustes de comisiones/)).toBeTruthy();
  });

  it('las piezas: de dónde sale, en castellano, y el correo validado como en el servidor', () => {
    expect(deDondeSale('servidor')).toBe('fijado en el servidor');
    expect(deDondeSale('pantalla')).toBe('puesto aquí');
    expect(correoValido('a@b.es')).toBe(true);
    expect(correoValido('a@b')).toBe(false);
  });
});
