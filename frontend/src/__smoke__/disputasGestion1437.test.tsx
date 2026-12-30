// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Disputas (CRM#1437, encargo de Carlos del 07/12): la pantalla.
 *   · arriba, abiertas, importe en juego y las que vencen en 3 días;
 *   · una cuenta desconectada o con error sale como error, no como «0 disputas»;
 *   · filtros de empresa, campus y fechas en la consulta;
 *   · «Gestionar»: responsable, «respondida» y notas, con su historial;
 *   · «A quién avisa»: correos de dirección, validados, y solo con permiso.
 */

let respuestas: Record<string, any>;
const llamadas: { metodo: string; url: string; body?: any }[] = [];
let puede = true;
const responder = (metodo: string) => async (url: string, body?: any) => {
  llamadas.push({ metodo, url, body });
  const clave = Object.keys(respuestas).find((k) => `${metodo} ${url}`.startsWith(k));
  const r = clave ? respuestas[clave] : undefined;
  if (r instanceof Error) throw r;
  return typeof r === 'function' ? r(body) : (r ?? { success: true, data: null });
};
vi.mock('@/shared/api/client', () => ({
  default: { get: responder('GET'), post: responder('POST'), patch: responder('PATCH'), put: responder('PUT') },
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k: string) => k !== 'stripe.avisos_disputas' || puede }) }));
// El mismo objeto siempre, como el contexto de verdad: si no, cada pintada pide la lista otra vez.
const CTX = vi.hoisted(() => ({ activeProject: { id: -1 }, activeIssuerId: null }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => CTX }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));

const { default: DisputasStripePage, consultaDeDisputas } = await import('@/modules/accounting/pages/DisputasStripePage');
const { leerCorreos } = await import('@/modules/accounting/components/DisputasAvisosDialog');
const { textoDelEvento } = await import('@/modules/accounting/components/DisputaGestionDialog');

const disputa = (extra: any = {}) => ({
  id: 7, dispute_id: 'dp_1', project_id: 2, proyecto: 'Campus Inventado', empresa_id: 1, empresa: 'Empresa Inventada',
  amount: 120, currency: 'EUR', reason: 'fraudulent', status: 'needs_response',
  evidence_due_by: new Date(Date.now() + 2 * 86400000).toISOString(), stripe_created_at: '2026-12-01T10:00:00Z',
  customer_name: 'Alumna Inventada', customer_email: 'alumna@prueba.test', stripe_payment_id: null, pago_importe: null,
  conversion_id: null, lead_id: null, formacion: null, stripe_url: 'https://dashboard.stripe.com/test/disputes/dp_1',
  responsable: null, respondida_at: null, notas: 0, ...extra,
});
const cuenta = (extra: any = {}) => ({
  project_id: 2, proyecto: 'Campus Inventado', empresa_id: 1, empresa: 'Empresa Inventada', conectada: true,
  disputes_synced_at: new Date().toISOString(), disputes_last_error: null, tiene_webhook: false, problema: null, ...extra,
});
const lista = (disputas: any[], sondeo: any[]) => ({
  success: true,
  data: {
    disputas,
    resumen: {
      dias: 3,
      total: { abiertas: disputas.length, vencenPronto: disputas.length, importes: disputas.length ? { EUR: 120 } : {} },
      porEmpresa: [], porProyecto: [], vencenPronto: [],
    },
    sondeo,
  },
});
const detalle = (extra: any = {}) => ({
  success: true,
  data: { id: 7, responsable_id: null, respondida_at: null, historial: [], candidatos: [{ id: 5, nombre: 'Admin Inventada' }], ...extra },
});

const pagina = () => render(<MemoryRouter><DisputasStripePage /></MemoryRouter>);

// En ISEIE las pruebas no limpian solas lo pintado.
afterEach(() => cleanup());

beforeEach(() => {
  llamadas.length = 0;
  puede = true;
  respuestas = {
    'GET /stripe-payments/disputas?': lista([disputa()], [cuenta(), cuenta({ project_id: 3, proyecto: 'Otro Campus', empresa_id: 2, empresa: 'Otra Empresa' })]),
    'GET /stripe-payments/disputas/7': detalle(),
    'GET /stripe-payments/disputas/ajustes': { success: true, data: { correos: [], cambiadoPor: null, cambiadoAt: null, correoActivo: false, diasDelSegundoAviso: 3 } },
  };
});

describe('piezas sueltas', () => {
  it('leerCorreos: uno por línea o con comas, sin repetir; lo que no es correo, aparte', () => {
    expect(leerCorreos('Direccion@prueba.test\notra@prueba.test, direccion@prueba.test  nada'))
      .toEqual({ buenos: ['direccion@prueba.test', 'otra@prueba.test'], malos: ['nada'] });
    expect(leerCorreos('   ')).toEqual({ buenos: [], malos: [] });
  });

  it('textoDelEvento en castellano', () => {
    expect(textoDelEvento({ tipo: 'responsable', texto: 'Admin Inventada' })).toBe('La lleva Admin Inventada');
    expect(textoDelEvento({ tipo: 'responsable', texto: null })).toBe('Sin responsable');
    expect(textoDelEvento({ tipo: 'respondida', texto: null })).toMatch(/respondida/);
    expect(textoDelEvento({ tipo: 'nota', texto: 'Hola' })).toBe('Hola');
  });

  it('consultaDeDisputas: el campus manda sobre la empresa, y van las fechas', () => {
    const base = new URLSearchParams({ estado: 'abiertas', issuerId: '4' });
    expect(consultaDeDisputas(base, { empresa: '', campus: '9', desde: '2026-11-01', hasta: '' }).toString())
      .toBe('estado=abiertas&projectId=9&desde=2026-11-01');
    expect(consultaDeDisputas(new URLSearchParams({ projectId: '3' }), { empresa: '1', campus: '', desde: '', hasta: '2026-12-08' }).toString())
      .toBe('issuerId=1&hasta=2026-12-08');
  });
});

describe('la pantalla', () => {
  it('arriba: abiertas, importe en juego y las que vencen en 3 días', async () => {
    pagina();
    expect(await screen.findByText('Importe en juego')).toBeTruthy();
    expect(screen.getByText('Vencen en 3 días o menos')).toBeTruthy();
    expect(llamadas[0].url).toContain('dias=3');
  });

  it('una cuenta desconectada o con error se dice, y la lista vacía no presume de «0»', async () => {
    respuestas['GET /stripe-payments/disputas?'] = lista([], [
      cuenta({ conectada: false, problema: { tipo: 'desconectada', texto: 'Stripe desconectado: falta la clave o está apagado en Integraciones' } }),
      cuenta({ project_id: 3, proyecto: 'Otro Campus', problema: { tipo: 'error', texto: 'Stripe ha dado error al leerlas: Invalid API Key' } }),
    ]);
    pagina();
    const aviso = await screen.findByText(/2 cuentas de Stripe no se han podido leer/);
    const caja = aviso.closest('section')!;
    expect(within(caja).getByText(/Invalid API Key/)).toBeTruthy();
    expect(within(caja).getByText(/Stripe desconectado/)).toBeTruthy();
    expect(screen.getByText('Faltan 2 cuentas')).toBeTruthy();
    expect(screen.getByText(/Las de las cuentas de arriba no se saben todavía/)).toBeTruthy();
    expect(screen.queryByText(/No hay disputas abiertas en tus campus/)).toBeNull();
    // Ninguna cuenta leída: las cifras no dicen «0», dicen que no se saben.
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('Sin leer')).toBeTruthy();
  });

  it('con una cuenta leída y otra no, las cifras son las de la buena y se avisa de la otra', async () => {
    respuestas['GET /stripe-payments/disputas?'] = lista([disputa()], [
      cuenta(), cuenta({ project_id: 3, proyecto: 'Otro Campus', problema: { tipo: 'atrasada', texto: 'Sin leer desde hace 5 h' } }),
    ]);
    pagina();
    expect(await screen.findByText(/Una cuenta de Stripe no se ha podido leer/)).toBeTruthy();
    expect(screen.getByText('Falta 1 cuenta')).toBeTruthy();
    expect(screen.queryByText('Sin leer')).toBeNull();
  });

  it('filtros de empresa, campus y fechas van al servidor', async () => {
    pagina();
    await screen.findByText('Alumna Inventada');
    fireEvent.change(screen.getByLabelText('Empresa'), { target: { value: '2' } });
    await waitFor(() => expect(llamadas.at(-1)!.url).toContain('issuerId=2'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Periodo' }), { target: { value: 'fechas' } });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect(llamadas.at(-1)!.url).toContain('desde=2026-11-01'));
    fireEvent.click(screen.getByText('Quitar filtros'));
    await waitFor(() => expect(llamadas.at(-1)!.url).not.toMatch(/issuerId|desde/));
  });

  it('las fechas al revés se avisan', async () => {
    pagina();
    await screen.findByText('Alumna Inventada');
    fireEvent.change(screen.getByRole('combobox', { name: 'Periodo' }), { target: { value: 'fechas' } });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-08' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-11-01' } });
    expect(await screen.findByText(/La fecha «desde» va después de «hasta»/)).toBeTruthy();
  });

  it('si el servidor no responde, un error con «Reintentar», no una lista vacía', async () => {
    respuestas['GET /stripe-payments/disputas?'] = new Error('Network Error');
    pagina();
    expect(await screen.findByText('El servidor no ha respondido.')).toBeTruthy();
    expect(screen.getByText('Reintentar')).toBeTruthy();
  });

  it('un 500 no enseña su texto técnico; un 400 sí dice qué pasa', async () => {
    respuestas['GET /stripe-payments/disputas?'] = Object.assign(new Error('Error interno del servidor'), { status: 500, data: { error: 'Error interno del servidor' } });
    const { unmount } = pagina();
    expect(await screen.findByText('El servidor no ha respondido.')).toBeTruthy();
    unmount();
    respuestas['GET /stripe-payments/disputas?'] = Object.assign(new Error('Filtro no válido'), { status: 400, data: { error: 'Filtro no válido' } });
    pagina();
    expect(await screen.findByText('Filtro no válido')).toBeTruthy();
  });
});

describe('Gestionar una disputa', () => {
  it('responsable, respondida y nota, cada cosa al servidor; al cerrar, la lista se refresca', async () => {
    respuestas['PATCH /stripe-payments/disputas/7'] = (body: any) => detalle({
      responsable_id: body.responsableId ?? 5,
      respondida_at: body.respondida ? '2026-12-08T10:00:00Z' : null,
      historial: [{ id: 1, tipo: 'responsable', texto: 'Admin Inventada', created_at: '2026-12-08T10:00:00Z', quien: 'Admin Inventada' }],
    });
    respuestas['POST /stripe-payments/disputas/7/notas'] = detalle({
      historial: [{ id: 2, tipo: 'nota', texto: 'Pedida la prueba', created_at: '2026-12-08T11:00:00Z', quien: 'Admin Inventada' }],
    });
    pagina();
    fireEvent.click(await screen.findByLabelText('Llevar la disputa de Alumna Inventada'));
    const ventana = await screen.findByRole('dialog');
    const sel = await within(ventana).findByLabelText('La lleva');
    fireEvent.change(sel, { target: { value: '5' } });
    await waitFor(() => expect(llamadas.find((l) => l.metodo === 'PATCH')?.body).toEqual({ responsableId: 5 }));
    expect(await within(ventana).findByText('La lleva Admin Inventada')).toBeTruthy();

    fireEvent.click(within(ventana).getByLabelText(/Ya respondida en Stripe/));
    await waitFor(() => expect(llamadas.filter((l) => l.metodo === 'PATCH').at(-1)?.body).toEqual({ respondida: true }));

    const boton = within(ventana).getByText('Añadir nota') as HTMLButtonElement;
    expect(boton.disabled).toBe(true);
    fireEvent.change(within(ventana).getByLabelText('Nota interna'), { target: { value: '  Pedida la prueba ' } });
    fireEvent.click(boton);
    await waitFor(() => expect(llamadas.find((l) => l.metodo === 'POST')?.body).toEqual({ texto: 'Pedida la prueba' }));
    expect(await within(ventana).findByText('Pedida la prueba')).toBeTruthy();

    const antes = llamadas.filter((l) => l.url.startsWith('/stripe-payments/disputas?')).length;
    fireEvent.click(within(ventana).getByLabelText('Cerrar'));
    await waitFor(() => expect(llamadas.filter((l) => l.url.startsWith('/stripe-payments/disputas?')).length).toBe(antes + 1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('la ventana guarda el foco y Escape la cierra', async () => {
    pagina();
    fireEvent.click(await screen.findByLabelText('Llevar la disputa de Alumna Inventada'));
    const ventana = await screen.findByRole('dialog');
    expect(ventana.getAttribute('aria-modal')).toBe('true');
    await within(ventana).findByLabelText('La lleva');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('A quién avisa', () => {
  it('con permiso: guarda los correos buenos y no deja guardar uno mal escrito', async () => {
    respuestas['PUT /stripe-payments/disputas/ajustes'] = (body: any) => ({ success: true, data: { correos: body.correos, cambiadoPor: 'Dirección', cambiadoAt: '2026-12-08', correoActivo: false, diasDelSegundoAviso: 3 } });
    pagina();
    fireEvent.click(await screen.findByText('A quién avisa'));
    const ventana = await screen.findByRole('dialog');
    expect(await within(ventana).findByText(/está apagado/)).toBeTruthy();
    const campo = within(ventana).getByLabelText(/Dirección: correos/);
    fireEvent.change(campo, { target: { value: 'direccion@prueba.test\nmal' } });
    expect(within(ventana).getByText(/No parece un correo: mal/)).toBeTruthy();
    expect((within(ventana).getByText('Guardar') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(campo, { target: { value: 'Direccion@prueba.test' } });
    fireEvent.click(within(ventana).getByText('Guardar'));
    await waitFor(() => expect(llamadas.find((l) => l.metodo === 'PUT')?.body).toEqual({ correos: ['direccion@prueba.test'] }));
  });

  it('sin permiso: se ven, no se cambian', async () => {
    puede = false;
    respuestas['GET /stripe-payments/disputas/ajustes'] = { success: true, data: { correos: ['direccion@prueba.test'], cambiadoPor: null, cambiadoAt: null, correoActivo: true, diasDelSegundoAviso: 3 } };
    pagina();
    fireEvent.click(await screen.findByText('A quién avisa'));
    const ventana = await screen.findByRole('dialog');
    const campo = await within(ventana).findByLabelText(/Dirección: correos/) as HTMLTextAreaElement;
    expect(campo.readOnly).toBe(true);
    expect(campo.value).toBe('direccion@prueba.test');
    expect(within(ventana).queryByText('Guardar')).toBeNull();
    expect(within(ventana).getByText('Solo dirección puede cambiarlos.')).toBeTruthy();
  });
});
