// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { textoDeSeccion } from '@/shared/lib/entidadesHtml';

/**
 * Las secciones de la ficha de un producto se pintan como TEXTO (#234): si el
 * valor guardado trae la entidad o las etiquetas de la web, se veía el código.
 */
const PRODUCTO = {
  id: 7, nombre: 'Curso de prueba', precio: 100, moneda: 'EUR',
  profesores_texto: 'Luc&iacute;a Mu&ntilde;oz &#8211; Psic&oacute;loga',
  modulos_texto: '<div class="temario"><h3 class="t">M&oacute;dulo 1</h3><ul><li>Introducci&oacute;n</li><li>Casos</li></ul></div>',
  objetivos_texto: '<p></p>', otras_secciones: { Vacía: '<div>&nbsp;</div>', Salidas: 'Clínica' },
};
vi.mock('@/shared/hooks/useProject', () => ({ useProject: () => ({ activeProject: { id: 15, nombre: 'Campus Capturas' } }) }));
vi.mock('@/contexts/ProjectContext', async (orig) => ({ ...(await orig()), useProjectContext: () => ({ activeProject: { id: 15, nombre: 'Campus Capturas' } }) }));
vi.mock('@/modules/products/api/products.api', async (orig) => ({ ...(await orig()), getProduct: async () => PRODUCTO }));
vi.mock('@/modules/products/components/DossierPanel', () => ({ default: () => null }));

const { default: ProductDetailPage } = await import('@/modules/products/pages/ProductDetailPage');

afterEach(cleanup);

describe('la ficha del producto', () => {
  it('enseña el Profesorado y los Módulos sin entidades ni etiquetas', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/productos/7']}>
        <Routes><Route path="/productos/:id" element={<ProductDetailPage />} /></Routes>
      </MemoryRouter>);
    expect(await screen.findByText('Lucía Muñoz – Psicóloga')).toBeTruthy();
    expect(container.textContent).toContain('Módulo 1\n• Introducción\n• Casos');
    expect(container.textContent).not.toMatch(/&\w+;|class=|<h3/);
  });

  it('una sección con solo etiquetas vacías no deja una tarjeta en blanco', async () => {
    render(
      <MemoryRouter initialEntries={['/productos/7']}>
        <Routes><Route path="/productos/:id" element={<ProductDetailPage />} /></Routes>
      </MemoryRouter>);
    expect(await screen.findByText('Profesorado')).toBeTruthy();
    expect(screen.getByText('Otra sección: Salidas')).toBeTruthy();
    expect(screen.queryByText('Objetivos')).toBeNull();
    expect(screen.queryByText('Otra sección: Vacía')).toBeNull();
  });
});

describe('textoDeSeccion', () => {
  it('deja igual el texto que ya está bien, con sus saltos y sus signos', () => {
    const t = 'Módulo 1: si a < b y c > d\n\nMódulo 2: I+D & más';
    expect(textoDeSeccion(t)).toBe(t);
  });

  it('solo quita etiquetas HTML de verdad: lo demás entre < y > es texto', () => {
    expect(textoDeSeccion('Nivel <B2 y >A1')).toBe('Nivel <B2 y >A1');
    expect(textoDeSeccion('<p>Nivel <B2 y >A1</p>')).toBe('Nivel <B2 y >A1');
    expect(textoDeSeccion('<p>Si a <b y c> d</p>')).toBe('Si a <b y c> d');
    expect(textoDeSeccion('<p>Escribe a <ana@correo.test> o a <p@correo.test></p>')).toBe('Escribe a <ana@correo.test> o a <p@correo.test>');
    expect(textoDeSeccion('Escribe a <ana@correo.test>')).toBe('Escribe a <ana@correo.test>');
  });

  it('quita las que sí lo son, con atributos, en mayúsculas o sin cerrar', () => {
    expect(textoDeSeccion('<P CLASS="x">Uno<br/>Dos <STRONG>tres</STRONG><a href="https://web.test/a">cuatro</a></P><img src="a.png">')).toBe('Uno\nDos tres cuatro');
    expect(textoDeSeccion('<p></p>')).toBe('');
  });

  it('no convierte en etiqueta lo que venía escrito como texto', () => {
    expect(textoDeSeccion('Usar &lt;b&gt; en la web')).toBe('Usar <b> en la web');
  });
});
