// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  #1584, tanda Manual-1: el Manual de /manual explica lo que le faltaba entero
  (WhatsApp, Links de pago, Impagos, Apostillas, Conciliación y Disputas) y
  tiene un buscador.

  Se comprueba que cada sección nueva sale, con su título y en el índice, y que
  el buscador la encuentra por lo que buscaría alguien que no sabe cómo se
  llama la pantalla («suspensión», «contracargo»…), con tildes o sin ellas.
  Que el recorrido del Manual encuentra el buscador lo comprueba
  `recorridosGestora941k.test.jsx`.
*/

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, role: 'admin' }, permissions: { '*': true }, refreshUser: vi.fn() }),
}));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: () => true, tieneRol: () => true }),
}));

// ISEIE no trae IntersectionObserver en el entorno de pruebas (el 360 lo pone en su setup).
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const { default: ManualPage } = await import('@/modules/manual/pages/ManualPage');

const NUEVAS = [
  { id: 'whatsapp', titulo: 'WhatsApp' },
  { id: 'apostillas', titulo: 'Apostillas' },
  { id: 'links-pago', titulo: 'Links de pago' },
  { id: 'impagos', titulo: 'Impagos y suspensiones' },
  { id: 'conciliacion', titulo: 'Conciliación' },
  { id: 'disputas', titulo: 'Disputas de Stripe' },
];

const pintar = () => render(<MemoryRouter initialEntries={['/manual']}><ManualPage /></MemoryRouter>);
const buscador = () => screen.getByRole('searchbox', { name: 'Buscar en el manual' });
const resultados = () => screen.queryByRole('list', { name: 'Resultados del manual' });
const nombres = () => within(resultados()).getAllByRole('button').map((b) => b.textContent.replace(/^\d+/, ''));

beforeAll(() => {
  // jsdom no desplaza: basta con saber a qué sección se pidió ir.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe('las secciones nuevas del Manual (#1584)', () => {
  it.each(NUEVAS)('$titulo sale con su título, como sección', ({ id, titulo }) => {
    const { container } = pintar();
    const cabecera = container.querySelector(`header#${id}`);
    expect(cabecera).not.toBeNull();
    expect(within(cabecera).getByRole('heading', { level: 2 })).toHaveTextContent(titulo);
  });

  it('el índice las agrupa: Operación y un grupo nuevo, Cobros', () => {
    const { container } = pintar();
    const indice = container.querySelector('aside[data-recorrido="manual-indice"]');
    const grupos = within(indice).getAllByText(/^(Empezar|Operación|Cobros|Análisis|Sistema)$/).map((n) => n.textContent);
    expect(grupos).toEqual(['Empezar', 'Operación', 'Cobros', 'Análisis', 'Sistema']);
    for (const { titulo } of NUEVAS) expect(within(indice).getByRole('button', { name: new RegExp(titulo) })).toBeInTheDocument();
    // Las dos que estaban en la página y no en el índice.
    expect(within(indice).getByRole('button', { name: /Integraciones \(Make\)/ })).toBeInTheDocument();
    expect(within(indice).getByRole('button', { name: /Disponibilidad/ })).toBeInTheDocument();
  });

  it('explica lo que hace el CRM solo: el aviso del vencimiento, la suspensión y la vuelta', () => {
    const { container } = pintar();
    const texto = container.textContent;
    expect(texto).toContain('Vence la cuota y no está pagada');
    expect(texto).toContain('Se suspende su cuenta del campus');
    expect(texto).toContain('Vuelve a entrar al campus sola');
    expect(texto).toContain('Cobrar automáticamente con Stripe en las fechas de las cuotas');
    expect(texto).toContain('Cargos de Stripe');
  });

  it('«lo más buscado» lleva a Facturación, a Links de pago y a WhatsApp', () => {
    pintar();
    const accesos = within(document.querySelector('[data-recorrido="manual-accesos"]'));
    fireEvent.click(accesos.getByRole('button', { name: /Emitir factura/ }));
    expect(Element.prototype.scrollIntoView.mock.contexts.at(-1).id).toBe('facturacion');
    fireEvent.click(accesos.getByRole('button', { name: /Crear un link de pago/ }));
    expect(Element.prototype.scrollIntoView.mock.contexts.at(-1).id).toBe('links-pago');
    fireEvent.click(accesos.getByRole('button', { name: /Enlazar WhatsApp/ }));
    expect(Element.prototype.scrollIntoView.mock.contexts.at(-1).id).toBe('whatsapp');
  });
});

describe('el buscador del Manual (#1584)', () => {
  it('con menos de dos letras no enseña nada', () => {
    pintar();
    fireEvent.change(buscador(), { target: { value: 'a' } });
    expect(resultados()).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each([
    ['whatsapp', 'WhatsApp'],
    ['plantillas', 'WhatsApp'],
    ['apostilla', 'Apostillas'],
    ['link de pago', 'Links de pago'],
    ['cobro automático', 'Links de pago'],
    ['suspensión', 'Impagos y suspensiones'],
    ['suspension moodle', 'Impagos y suspensiones'],
    ['conciliacion', 'Conciliación'],
    ['cargos de stripe', 'Conciliación'],
    ['sin asociar', 'Conciliación'],
    ['contracargo', 'Disputas de Stripe'],
    ['DISPUTA', 'Disputas de Stripe'],
  ])('«%s» encuentra %s', (busca, seccion) => {
    pintar();
    fireEvent.change(buscador(), { target: { value: busca } });
    expect(nombres()).toContain(seccion);
  });

  it('pulsar un resultado baja hasta su sección', () => {
    pintar();
    fireEvent.change(buscador(), { target: { value: 'disputa' } });
    fireEvent.click(within(resultados()).getByRole('button', { name: /Disputas de Stripe/ }));
    expect(Element.prototype.scrollIntoView.mock.contexts.at(-1).id).toBe('disputas');
  });

  it('todas las palabras cuentan: «link» y «disputa» juntas no son ninguna', () => {
    pintar();
    fireEvent.change(buscador(), { target: { value: 'link disputa' } });
    expect(resultados()).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Nada con «link disputa». Prueba con otra palabra.');
  });

  it('sigue encontrando las de antes', () => {
    pintar();
    fireEvent.change(buscador(), { target: { value: 'factura' } });
    expect(nombres()).toEqual(expect.arrayContaining(['Facturación', 'Conciliación']));
  });
});
