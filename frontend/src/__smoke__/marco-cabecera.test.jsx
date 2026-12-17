// @vitest-environment jsdom
// Gemela de la del CRM del 360 (frontend/src/test/marco-cabecera.test.jsx), 03/12/2026:
// la barra de arriba es la misma. Aquí sin selector de campus (ISEIE es una sola empresa).
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';

// Para pintar la barra de verdad (Topbar) sin el resto del marco.
vi.mock('@/shared/components/layout/NotificationsBell', () => ({ default: () => null }));
// El botón «Recorrido» de la barra (#1012) pide la sesión, los permisos y el campus;
// aquí solo se mira cómo se colocan el título y los botones.
vi.mock('@/shared/components/layout/BotonRecorrido', () => ({ default: () => null }));
import { render, screen, cleanup } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { CabeceraProvider, useCabecera } from '@/shared/components/layout/CabeceraContext';
import PageHeader from '@/shared/components/ui/PageHeader';

// Una barra de mentira: monta el hueco igual que lo monta Topbar.
function BarraFalsa() {
  const ctx = useCabecera();
  return <header data-testid="barra" ref={ctx?.registrarHueco} />;
}

function Marco({ children }) {
  return (
    <MemoryRouter>
      <CabeceraProvider>
        <BarraFalsa />
        <main data-testid="contenido">{children}</main>
      </CabeceraProvider>
    </MemoryRouter>
  );
}

describe('la cabecera de pantalla', () => {
  afterEach(cleanup);

  it('dentro del marco sale en la barra y NO en el contenido', () => {
    render(<Marco><PageHeader title="Prospectos" subtitle="Los tuyos" /></Marco>);

    const barra = screen.getByTestId('barra');
    const contenido = screen.getByTestId('contenido');

    expect(barra.textContent).toContain('Prospectos');
    expect(barra.textContent).toContain('Los tuyos');
    // Lo que se rompio al poner barra arriba: el titulo salia dos veces.
    expect(contenido.textContent).not.toContain('Prospectos');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('las acciones de la pantalla suben con el titulo', () => {
    render(
      <Marco>
        <PageHeader title="Ventas" actions={<button type="button">Nueva venta</button>} />
      </Marco>,
    );
    expect(screen.getByTestId('barra').textContent).toContain('Nueva venta');
  });

  it('fuera del marco se pinta donde esta', () => {
    // El acceso, poner contrasena y el formulario embebido no llevan barra.
    render(<MemoryRouter><PageHeader title="Inicia sesion" /></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Inicia sesion');
  });

  it('no entra en bucle aunque las acciones sean distintas en cada pintada', () => {
    // El fallo que tuvo la primera version: guardar "actions" —que es JSX, un
    // objeto nuevo cada vez— en el estado del provider. Publicar provocaba una
    // pintada, que creaba otro objeto, que se volvia a publicar. Sin fin.
    let pintadas = 0;
    function Pantalla({ n }) {
      pintadas += 1;
      return <PageHeader title="Prospectos" actions={<button type="button">Nuevo {n}</button>} />;
    }
    const { rerender } = render(<Marco><Pantalla n={0} /></Marco>);
    const trasLaPrimera = pintadas;
    rerender(<Marco><Pantalla n={1} /></Marco>);

    // Cada pintada trae un "actions" nuevo. Si eso disparara otra pintada, esto
    // no seria un numero pequeno: seria un desbordamiento de pila.
    expect(trasLaPrimera).toBeLessThan(5);
    expect(pintadas).toBeLessThan(10);
    expect(screen.getByTestId('barra').textContent).toContain('Nuevo 1');
  });

  // Visto en la prueba a mano de la #106: a 390 px el selector de campus se montaba
  // encima del «+» y el título quedaba en una letra. Desde el rediseño del móvil
  // (#1441) el selector vive en «Más» (barra de abajo), así que la barra vuelve a
  // ser una fila: el título a lo ancho y, si los botones no caben, bajan dentro
  // del hueco; el título no se aplasta.
  it('en el móvil, una fila: el título se queda el ancho y el selector se va a «Más»', async () => {
    const { default: Topbar } = await import('@/shared/components/layout/Topbar');
    render(
      <MemoryRouter>
        <CabeceraProvider>
          <Topbar />
          <PageHeader title="Productos" actions={<button type="button" aria-label="Nuevo producto">+</button>} />
        </CabeceraProvider>
      </MemoryRouter>,
    );
    const fila = screen.getByRole('banner').firstElementChild;
    // 56 px con su raya: 55 de fila y 1 de borde.
    expect(fila.className).toMatch(/min-h-\[55px\]/);
    expect(fila.className).not.toMatch(/(^|\s)flex-wrap/);
    const hueco = screen.getByRole('heading', { level: 1 }).closest('div.min-w-0.flex-1').parentElement;
    expect(hueco.className).toMatch(/flex-1/);
    expect(hueco.className).not.toMatch(/order-last/);
    // Si los botones no caben junto al título, bajan; el título no se aplasta
    // (Ventas, con tres botones, se quedaba en 0 px; Ingresos en «Ingr…»).
    expect(hueco.className).toMatch(/flex-wrap/);
    expect(hueco.className).toMatch(/sm:flex-nowrap/);
    const bloqueDelTitulo = screen.getByRole('heading', { level: 1 }).closest('div.min-w-0.flex-1');
    expect(bloqueDelTitulo.className).toMatch(/max-sm:min-w-40/);
    // El selector de proyecto ya no va en la cabecera (#1441): en el PC está arriba
    // del menú lateral y en el móvil, en «Más».
    expect(screen.queryByRole('button', { name: 'Fono Aprende' })).toBeNull();
  });

  it('al salir de la pantalla la barra deja de darla por ocupada', () => {
    function Sonda() {
      const ctx = useCabecera();
      return <span data-testid="ocupado">{String(ctx?.ocupado)}</span>;
    }
    function Con({ hay }) {
      return (
        <MemoryRouter>
          <CabeceraProvider>
            <BarraFalsa />
            <Sonda />
            {hay && <PageHeader title="Prospectos" />}
          </CabeceraProvider>
        </MemoryRouter>
      );
    }
    const { rerender } = render(<Con hay />);
    expect(screen.getByTestId('ocupado')).toHaveTextContent('true');
    // Si no se limpiara, la pantalla siguiente heredaria titulo y botones.
    rerender(<Con hay={false} />);
    expect(screen.getByTestId('ocupado')).toHaveTextContent('false');
  });
});
