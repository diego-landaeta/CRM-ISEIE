// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/** #1028, gemela de CRM#1439: la tarjeta de la ficha, el acuerdo y Finanzas › Impagos y suspensiones. */

const red = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const permisos = vi.hoisted(() => ({ mapa: {} as Record<string, boolean> }));
const avisos = vi.hoisted(() => ({ toast: vi.fn() }));

vi.mock('@/shared/hooks/useToast', () => ({ toast: (...a: unknown[]) => avisos.toast(...a) }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/shared/api/client', () => ({
  default: {
    get: (...a: unknown[]) => red.get(...a), post: (...a: unknown[]) => red.post(...a),
    put: (...a: unknown[]) => red.put(...a), delete: (...a: unknown[]) => red.delete(...a),
  },
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k: string) => permisos.mapa[k] === true }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 7, role: 'admin' } }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 3 } }) }));

import ImpagoFichaCard from '@/modules/impagos/components/ImpagoFichaCard';
import ImpagosPage from '@/modules/impagos/pages/ImpagosPage';
import { sumarDias } from '@/modules/impagos/api/impagos.api';

const HOY = '2026-12-08';
const CUOTA = {
  id: 41, numero: 2, importe: 120, fecha_vencimiento: '2026-12-05', acuerdo_fecha: null, acuerdo_nota: null,
  acuerdo_por: null, acuerdo_at: null, impago_omitida_motivo: null, conversion_id: 9, programa: 'Curso inventado',
  modo: 'suspender', dias_gracia: 2,
};
const FICHA = {
  hoy: HOY,
  suspensiones: [{ id: 1, estado: 'activa', suspendida_at: '2026-12-07T10:00:00Z', reactivada_at: null, cursos: 3, campus: 'Campus Inventado', numero: 2, importe: 120, nota: null }],
  cuotas: [CUOTA],
  eventos: [{ id: 5, tipo: 'suspendida', detalle: 'Cuenta suspendida en Moodle por impago.', created_at: '2026-12-07T10:00:00Z', numero: 2, por: null }],
};

beforeEach(() => {
  red.get.mockReset(); red.post.mockReset(); red.put.mockReset(); red.delete.mockReset(); avisos.toast.mockReset();
  permisos.mapa = { 'leads.view': true, 'impagos.acuerdo': true, 'impagos.view': true, 'impagos.gestionar': true, 'impagos.ajustes': true };
});

describe('la ficha: pagos y acceso al campus (#1028, gemela de CRM#1439)', () => {
  it('sin cuotas, eventos ni suspensiones, no sale', async () => {
    red.get.mockResolvedValue({ success: true, data: { hoy: HOY, suspensiones: [], cuotas: [], eventos: [] } });
    const { container } = render(<ImpagoFichaCard leadId={7} />);
    await act(async () => {});
    expect(red.get).toHaveBeenCalledWith('/impagos/ficha/7');
    expect(container).toBeEmptyDOMElement();
  });

  it('suspendido: desde cuándo, la cuota y que se queda sin sus cursos; la cuota vencida y el historial', async () => {
    red.get.mockResolvedValue({ success: true, data: FICHA });
    render(<ImpagoFichaCard leadId={7} />);
    const banda = await screen.findByTestId('suspendido-impago');
    expect(banda).toHaveTextContent('Suspendido en el campus por impago');
    expect(banda).toHaveTextContent('cuota 2');
    expect(banda).toHaveTextContent('Sin acceso a sus 3 cursos');
    expect(screen.getByText('Vencida hace 3 días')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ver el historial \(1\)/ }));
    expect(screen.getByTestId('historial-impago')).toHaveTextContent('Suspendido en Moodle por impago');
  });

  it('acordar otra fecha: lo guarda y enseña quién y qué', async () => {
    red.get.mockResolvedValue({ success: true, data: { ...FICHA, suspensiones: [] } });
    red.post.mockResolvedValue({ success: true, data: { ...FICHA, suspensiones: [], cuotas: [{ ...CUOTA, acuerdo_fecha: '2026-12-15', acuerdo_nota: 'Cobra el 15', acuerdo_por: 'Gestora Inventada' }] } });
    render(<ImpagoFichaCard leadId={7} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Acordar otra fecha' }));
    const dialogo = screen.getByRole('dialog', { name: 'Acordar otra fecha de pago' });
    fireEvent.change(within(dialogo).getByLabelText('Paga el día'), { target: { value: '2026-12-15' } });
    fireEvent.change(within(dialogo).getByLabelText(/Qué se ha hablado/), { target: { value: 'Cobra el 15' } });
    await act(async () => { fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar el acuerdo' })); });
    expect(red.post).toHaveBeenCalledWith('/impagos/cuotas/41/acuerdo', { fecha: '2026-12-15', nota: 'Cobra el 15' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('acuerdo')).toHaveTextContent('Acordado para el');
    expect(screen.getByTestId('acuerdo')).toHaveTextContent('Gestora Inventada');
  });

  it('el acuerdo: fecha fuera de plazo no se puede guardar; el error del servidor sale en el diálogo', async () => {
    red.get.mockResolvedValue({ success: true, data: FICHA });
    red.post.mockRejectedValue({ status: 400, data: { error: 'Como mucho, 90 días desde hoy' } });
    render(<ImpagoFichaCard leadId={7} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Acordar otra fecha' }));
    const dialogo = screen.getByRole('dialog');
    const fecha = within(dialogo).getByLabelText('Paga el día');
    fireEvent.change(fecha, { target: { value: HOY } });
    expect(within(dialogo).getByText('De mañana a 90 días desde hoy.')).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Guardar el acuerdo' })).toBeDisabled();
    fireEvent.change(fecha, { target: { value: sumarDias(HOY, 10) } });
    await act(async () => { fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar el acuerdo' })); });
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Como mucho, 90 días desde hoy');
  });

  it('sin permiso para acordar, lo ve pero sin botones', async () => {
    permisos.mapa = { 'leads.view': true };
    red.get.mockResolvedValue({ success: true, data: FICHA });
    render(<ImpagoFichaCard leadId={7} />);
    await screen.findByTestId('suspendido-impago');
    expect(screen.queryByRole('button', { name: /Acordar/ })).not.toBeInTheDocument();
  });

  it('«Suspender ahora»: pide confirmación, lo suspende y enseña la ficha nueva', async () => {
    red.get.mockResolvedValue({ success: true, data: { ...FICHA, suspensiones: [] } });
    red.post.mockResolvedValue({ success: true, data: { estado: 'suspendida', motivo: null, ficha: FICHA } });
    render(<ImpagoFichaCard leadId={7} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Suspender ahora' }));
    expect(red.post).not.toHaveBeenCalled();
    const dialogo = screen.getByRole('dialog', { name: 'Suspender el acceso al campus' });
    await act(async () => { fireEvent.click(within(dialogo).getByRole('button', { name: 'Suspender ahora' })); });
    expect(red.post).toHaveBeenCalledWith('/impagos/cuotas/41/suspender', {});
    expect(await screen.findByTestId('suspendido-impago')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspender ahora' })).toBeNull();
  });

  it('«Suspender ahora» no sale sin permiso ni dentro de los días de margen', async () => {
    permisos.mapa['impagos.gestionar'] = false;
    red.get.mockResolvedValue({ success: true, data: { ...FICHA, suspensiones: [] } });
    const { unmount } = render(<ImpagoFichaCard leadId={7} />);
    await screen.findByRole('button', { name: 'Acordar otra fecha' });
    expect(screen.queryByRole('button', { name: 'Suspender ahora' })).toBeNull();
    unmount();
    permisos.mapa['impagos.gestionar'] = true;
    red.get.mockResolvedValue({ success: true, data: { ...FICHA, suspensiones: [], cuotas: [{ ...CUOTA, fecha_vencimiento: '2026-12-07' }] } });
    render(<ImpagoFichaCard leadId={7} />);
    await screen.findByRole('button', { name: 'Acordar otra fecha' });
    expect(screen.queryByRole('button', { name: 'Suspender ahora' })).toBeNull();
  });

  it('ficha de otra gestora (403): la tarjeta no sale, sin error rojo', async () => {
    red.get.mockRejectedValue({ status: 403, data: { error: 'Ese contacto es de otra gestora' } });
    const { container } = render(<ImpagoFichaCard leadId={7} />);
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });

  it('si el servidor no responde, lo dice y deja reintentar', async () => {
    red.get.mockRejectedValueOnce({ status: 502 });
    render(<ImpagoFichaCard leadId={7} />);
    expect(await screen.findByText('El servidor no ha respondido.')).toBeInTheDocument();
    red.get.mockResolvedValue({ success: true, data: FICHA });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })); });
    expect(await screen.findByTestId('suspendido-impago')).toBeInTheDocument();
  });
});

const AJUSTE = {
  project_id: 3, campus: 'Campus Inventado', modo: 'apagado', dias_gracia: 2, desde: null, tope_diario: 20,
  correo_facturacion: null, correo_sociedad: 'facturacion@ejemplo.test', con_moodle: true, updated_at: null, cambiado_por: null,
};
const FILA = {
  cuota_id: 41, numero: 2, importe: 120, fecha_vencimiento: HOY, acuerdo_fecha: null, acuerdo_nota: null, efectivo: HOY,
  se_suspende: sumarDias(HOY, 2), impago_omitida_motivo: null, conversion_id: 9, programa: 'Curso inventado', lead_id: 7,
  alumno: 'Alumna Inventada', project_id: 3, campus: 'Campus Inventado', modo: 'suspender', comercial: 'Gestora Inventada',
};

const CORREO = (url: string) => {
  const reactivado = url.includes('tipo=reactivado');
  return {
    tipo: reactivado ? 'reactivado' : 'suspendido',
    asunto: reactivado ? 'Tu acceso al campus vuelve a estar activo' : 'Tu acceso al campus está suspendido temporalmente',
    html: '<p>Hola, Laura:</p>', texto: 'Hola, Laura:', de: 'Campus Inventado',
    responderA: 'facturacion@ejemplo.test', sinCorreoFacturacion: false, diasGracia: 2, modo: 'apagado',
  };
};

function respuestas(resumen: Record<string, unknown>, ajustes = [AJUSTE]) {
  red.get.mockImplementation((url: string) => Promise.resolve(url.includes('/correo?')
    ? { success: true, data: CORREO(url) }
    : url.startsWith('/impagos/ajustes')
    ? { success: true, data: ajustes }
    : { success: true, data: { hoy: HOY, vencenHoy: [], mananaSuspende: [], suspendidos: [], reactivados: [], sinSuspender: [], ...resumen } }));
}

const pagina = () => render(<MemoryRouter><ImpagosPage /></MemoryRouter>);

describe('Finanzas › Impagos y suspensiones (#1028, gemela de CRM#1439)', () => {
  it('las cinco listas, del campus elegido', async () => {
    respuestas({
      vencenHoy: [FILA],
      suspendidos: [{ id: 1, lead_id: 8, alumno: 'Alumno Suspendido', campus: 'Campus Inventado', suspendida_at: '2026-12-07T10:00:00Z', cursos: 2 }],
      sinSuspender: [{ ...FILA, cuota_id: 42, impago_omitida_motivo: 'Hay un cobro de Stripe sin asociar' }],
    });
    pagina();
    expect(await screen.findByTestId('seccion-vencen-hoy')).toHaveTextContent('Alumna Inventada');
    expect(red.get).toHaveBeenCalledWith('/impagos/resumen?projectId=3');
    expect(screen.getByTestId('seccion-suspendidos')).toHaveTextContent('sin acceso a sus 2 cursos');
    expect(screen.getByTestId('seccion-manana')).toHaveTextContent('Mañana no se suspende a nadie.');
    expect(screen.getByTestId('seccion-sin-suspender')).toHaveTextContent('cobro de Stripe sin asociar');
    expect(screen.getByText('Ningún campus encendido: no se avisa ni se suspende a nadie.')).toBeInTheDocument();
  });

  it('«Volver a revisar» la quita de la lista', async () => {
    respuestas({ sinSuspender: [{ ...FILA, impago_omitida_motivo: 'Sin cuenta' }] });
    red.post.mockResolvedValue({ success: true, data: { id: 41 } });
    pagina();
    const boton = await screen.findByRole('button', { name: 'Volver a revisar' });
    await act(async () => { fireEvent.click(boton); });
    expect(red.post).toHaveBeenCalledWith('/impagos/cuotas/41/revisar', {});
    expect(screen.getByTestId('seccion-sin-suspender')).toHaveTextContent('Nada pendiente de revisar.');
  });

  it('encender «suspender» pide confirmación y guarda con lo escrito', async () => {
    respuestas({});
    red.put.mockResolvedValue({ success: true, data: { ...AJUSTE, modo: 'suspender', desde: HOY, dias_gracia: 3 } });
    pagina();
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar' }));
    fireEvent.change(screen.getByLabelText('Qué hace'), { target: { value: 'suspender' } });
    fireEvent.change(screen.getByLabelText('Días hasta suspender'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(red.put).not.toHaveBeenCalled();
    expect(screen.getByText('¿Suspender en Moodle en Campus Inventado?')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Encender' })); });
    expect(red.put).toHaveBeenCalledWith('/impagos/ajustes/3', { modo: 'suspender', diasGracia: 3, topeDiario: 20, correoFacturacion: '' });
  });

  it('valida días, tope y correo antes de guardar', async () => {
    respuestas({});
    pagina();
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar' }));
    fireEvent.change(screen.getByLabelText('Días hasta suspender'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Correo de facturación'), { target: { value: 'no-es-correo' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Los días, de 1 a 30.');
    expect(screen.getByRole('alert')).toHaveTextContent('Ese correo no es válido.');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  });

  it('sin permiso de ajustes, cada campus solo se ve', async () => {
    permisos.mapa = { 'impagos.view': true };
    respuestas({}, [{ ...AJUSTE, modo: 'avisos' }]);
    pagina();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver cada campus' }));
    expect(screen.queryByLabelText('Qué hace')).not.toBeInTheDocument();
    expect(screen.getAllByText(/Solo avisos/).length).toBeGreaterThan(0);
  });

  it('si el servidor no responde, lo dice', async () => {
    red.get.mockRejectedValue({ status: 500 });
    pagina();
    expect(await screen.findByText('El servidor no ha respondido.')).toBeInTheDocument();
  });
});
/* Diego, 09/12: «no se entiende del todo, tampoco hay tutorial». */
describe('que se entienda: cómo funciona, qué es cada cosa y su recorrido (CRM#1439)', () => {
  it('la pantalla explica los tres momentos y qué es cada lista, y trae su recorrido', async () => {
    respuestas({});
    pagina();
    const como = await screen.findByTestId('impagos-como');
    expect(como).toHaveTextContent('Vence una cuota sin pagar');
    expect(como).toHaveTextContent('Pasan los días de margen');
    expect(como).toHaveTextContent('Paga o se acuerda otra fecha');
    expect(como).toHaveTextContent('Acordar otra fecha');
    expect(screen.getByTestId('seccion-manana')).toHaveTextContent('Llama hoy');
    expect(screen.getByTestId('seccion-sin-suspender')).toHaveTextContent('Volver a revisar');
    expect(screen.getByRole('button', { name: 'Ver recorrido: Impagos y suspensiones' })).toBeInTheDocument();
  });

  it('al abrir «Cambiar», una leyenda dice qué es cada opción y cada casilla', async () => {
    respuestas({});
    pagina();
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar' }));
    const leyenda = screen.getByTestId('leyenda-ajustes');
    for (const t of ['Apagado:', 'Solo avisos:', 'Suspender en Moodle:', 'Días hasta suspender:', 'Máximo al día:', 'Correo de facturación:']) {
      expect(leyenda).toHaveTextContent(t);
    }
  });

  it('el recorrido de la pantalla se abre al pulsar y empieza por para qué sirve', async () => {
    respuestas({});
    pagina();
    const boton = await screen.findByRole('button', { name: 'Ver recorrido: Impagos y suspensiones' });
    expect(document.getElementById('recorrido-titulo')).toBeNull();
    fireEvent.click(boton);
    expect(document.getElementById('recorrido-titulo')).toHaveTextContent('Para qué sirve');
  });

  it('la tarjeta de la ficha trae su recorrido y los anclajes de sus pasos', async () => {
    red.get.mockResolvedValue({ success: true, data: { ...FICHA, suspensiones: [] } });
    render(<ImpagoFichaCard leadId={7} />);
    expect(await screen.findByRole('button', { name: 'Ver recorrido: Pagos y acceso al campus' })).toBeInTheDocument();
    for (const n of ['impago-cuota', 'impago-acordar', 'impago-historial']) {
      expect(document.querySelector(`[data-recorrido="${n}"]`), n).not.toBeNull();
    }
  });
  /* Diego, 09/12: «un aviso de mail al estudiante, como llegaría». */
  it('«Ver el correo» enseña el correo al alumno al suspender y al reactivar, con lo que se está escribiendo', async () => {
    respuestas({});
    pagina();
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar' }));
    fireEvent.change(screen.getByLabelText('Correo de facturación'), { target: { value: 'cobros@ejemplo.test' } });
    await act(async () => { fireEvent.click(screen.getByTestId('ver-correo-alumno')); });
    const d = screen.getByTestId('correo-alumno');
    expect(red.get).toHaveBeenCalledWith('/impagos/ajustes/3/correo?tipo=suspendido&correo=cobros%40ejemplo.test');
    expect(await within(d).findByText('Tu acceso al campus está suspendido temporalmente')).toBeInTheDocument();
    expect(within(d).getByTestId('correo-cabecera')).toHaveTextContent('a los 2 días de vencer');
    expect(d.querySelector('iframe')?.getAttribute('sandbox')).toBe('');
    await act(async () => { fireEvent.click(within(d).getByRole('tab', { name: 'Al reactivar' })); });
    expect(await within(d).findByText('Tu acceso al campus vuelve a estar activo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByTestId('correo-alumno')).toBeNull();
  });

  it('quien solo mira los campus también puede ver el correo', async () => {
    permisos.mapa = { 'impagos.view': true };
    respuestas({});
    pagina();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver cada campus' }));
    expect(screen.getByTestId('ver-correo-alumno')).toBeInTheDocument();
  });
});

afterEach(cleanup);

/* Pasada 1 del rediseño: las listas vacías no pesan como las que tienen gente. */
describe('Impagos: primero lo que tiene gente (pasada 1)', () => {
  it('las listas con gente van primero; las vacías, en una línea y con su explicación para el lector', async () => {
    respuestas({
      mananaSuspende: [FILA],
      reactivados: [{ id: 2, lead_id: 9, alumno: 'Alumno Reactivado', campus: 'Campus Inventado', suspendida_at: '2026-12-01T10:00:00Z', reactivada_at: '2026-12-07T10:00:00Z', cursos: 1 }],
    });
    pagina();
    await screen.findByTestId('seccion-manana');
    const orden = screen.getAllByTestId(/^seccion-/).map((s) => s.getAttribute('data-testid'));
    expect(orden.slice(0, 2)).toEqual(['seccion-manana', 'seccion-reactivados']);
    const vacia = screen.getByTestId('seccion-vencen-hoy');
    expect(vacia.querySelector('ul')).toBeNull();
    expect(vacia).toHaveTextContent('Hoy no vence ninguna cuota sin pagar.');
    expect(vacia).toHaveAttribute('title', expect.stringContaining('Su comercial ya tiene el aviso'));
    // Rojo solo «Se suspenden mañana» con alguien dentro; los demás iconos, en gris.
    expect(screen.getByTestId('seccion-manana').querySelector('svg')).toHaveClass('text-destructive');
    expect(screen.getByTestId('seccion-suspendidos').querySelector('svg')).toHaveClass('text-muted-foreground');
  });
});
