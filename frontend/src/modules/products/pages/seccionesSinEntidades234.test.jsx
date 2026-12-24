// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
};
vi.mock('@/shared/hooks/useProject', () => ({ useProject: () => ({ activeProject: { id: 15, nombre: 'Campus Capturas' } }) }));
vi.mock('@/contexts/ProjectContext', async (orig) => ({ ...(await orig()), useProjectContext: () => ({ activeProject: { id: 15, nombre: 'Campus Capturas' } }) }));
vi.mock('@/modules/products/api/products.api', async (orig) => ({ ...(await orig()), getProduct: async () => PRODUCTO }));
vi.mock('@/modules/products/components/DossierPanel', () => ({ default: () => null }));

const { default: ProductDetailPage } = await import('@/modules/products/pages/ProductDetailPage');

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
});

describe('textoDeSeccion', () => {
  it('deja igual el texto que ya está bien, con sus saltos y sus signos', () => {
    const t = 'Módulo 1: si a < b y c > d\n\nMódulo 2: I+D & más';
    expect(textoDeSeccion(t)).toBe(t);
  });

  it('no convierte en etiqueta lo que venía escrito como texto', () => {
    expect(textoDeSeccion('Usar &lt;b&gt; en la web')).toBe('Usar <b> en la web');
  });
});
