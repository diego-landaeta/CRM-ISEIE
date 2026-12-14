// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
afterEach(() => cleanup());
import AvisoFechaEnOrden, { huecoQueCabe, type HuecoSerie } from './AvisoFechaEnOrden';

// Diego, 09/12/2026: «tuve que cambiar primero a la 348 y luego la fecha a la del 8,
// dos operaciones diferentes cuando se puede hacer en una».
const margen = { desde: { codigo: '2026/0350', fecha: '2026-12-09' }, hasta: null };
const huecos: HuecoSerie[] = [
  { numero: 349, codigo: '2026/0349', desde: '2026-12-08', hasta: '2026-12-09' },
  { numero: 348, codigo: '2026/0348', desde: '2026-12-08', hasta: '2026-12-09' },
  { numero: 120, codigo: '2026/0120', desde: '2026-05-02', hasta: '2026-05-03' },
];

describe('fecha que no cabe en su número: el hueco donde sí cabe', () => {
  it('elige el hueco más alto donde cabe la fecha', () => {
    expect(huecoQueCabe(huecos, '2026-12-08')?.numero).toBe(349);
    expect(huecoQueCabe(huecos, '2026-05-02')?.numero).toBe(120);
    expect(huecoQueCabe(huecos, '2026-07-01')).toBeNull();
    expect(huecoQueCabe(huecos, '2026-12-08', 349)?.numero).toBe(348);
  });

  it('ofrece usar el hueco con un botón, y no el «anula y emite otra»', () => {
    const usar = vi.fn();
    render(<AvisoFechaEnOrden margen={margen} fecha="2026-12-08" original="2026-12-09" huecos={huecos} numeroActual={351} onUsarHueco={usar} />);
    expect(screen.getByRole('alert').textContent).toContain('en el hueco 2026/0349 sí');
    fireEvent.click(screen.getByTestId('usar-hueco'));
    expect(usar).toHaveBeenCalledWith(349);
  });

  it('sin hueco que sirva, el aviso de siempre', () => {
    render(<AvisoFechaEnOrden margen={margen} fecha="2026-07-01" original="2026-12-09" huecos={huecos} numeroActual={351} onUsarHueco={() => {}} />);
    expect(screen.getByRole('alert').textContent).toContain('Esta fecha no se puede guardar');
    expect(screen.queryByTestId('usar-hueco')).toBeNull();
  });
});
