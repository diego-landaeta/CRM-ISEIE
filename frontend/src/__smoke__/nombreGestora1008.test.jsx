// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno y la limpieza entre pruebas se ponen aquí.
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';
despuesDeCada(() => limpiar());
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

/*
  CRM-ISEIE#1008/#1022 · NombreGestora: nombre normal salvo que la persona ya
  no trabaje en la empresa, caso en el que se pinta en gris con tooltip — sin
  ocultarlo ni tocar a quién pertenece la venta/prospecto.
*/

const get = vi.fn();
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => get(...a) } }));

beforeEach(() => {
  vi.resetModules();
  get.mockReset();
});

describe('NombreGestora', () => {
  it('nombre normal cuando el id no está en la lista de bajas', async () => {
    get.mockResolvedValue({ success: true, data: [99] });
    const { default: NombreGestora } = await import('@/shared/components/ui/NombreGestora');
    render(<NombreGestora id={42} nombre="Gestora Activa" />);
    const el = await screen.findByText('Gestora Activa');
    await waitFor(() => expect(get).toHaveBeenCalledWith('/users/ya-no-trabajan'));
    expect(el).not.toHaveAttribute('title');
  });

  it('en gris, con tooltip, cuando el id está en la lista', async () => {
    get.mockResolvedValue({ success: true, data: [42] });
    const { default: NombreGestora } = await import('@/shared/components/ui/NombreGestora');
    render(<NombreGestora id={42} nombre="Gestora De Baja" />);
    const el = await waitFor(() => screen.getByText('Gestora De Baja'));
    expect(el).toHaveAttribute('title', 'Ya no trabaja aquí');
    expect(el.className).toContain('text-muted-foreground');
  });

  it('sin nombre no pinta nada', async () => {
    get.mockResolvedValue({ success: true, data: [] });
    const { default: NombreGestora } = await import('@/shared/components/ui/NombreGestora');
    const { container } = render(<NombreGestora id={42} nombre={null} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('varios componentes montados a la vez piden la lista una sola vez', async () => {
    get.mockResolvedValue({ success: true, data: [1] });
    const { default: NombreGestora } = await import('@/shared/components/ui/NombreGestora');
    render(<>
      <NombreGestora id={1} nombre="Uno" />
      <NombreGestora id={2} nombre="Dos" />
      <NombreGestora id={3} nombre="Tres" />
    </>);
    await screen.findByText('Uno');
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });
});