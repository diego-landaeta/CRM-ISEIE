// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import Entregables from '@/modules/tutores/components/Entregables';

/*
  Tanda 8 (#1392), QA ronda 5 (#1443): las casillas de lo entregado en la ficha
  del tutor se tocan —marcan que llegó la foto, el vídeo o los módulos— y
  medían 21 px de alto. Donde solo se leen (Comisiones) siguen igual de bajas.
*/
const VALOR = { entrego_foto: true, entrego_video: false, modulos_pct: 0 };

afterEach(cleanup);

describe('Entregables · alto para el dedo', () => {
  it('las casillas que se pueden tocar tienen alto para el dedo', () => {
    const onCambiar = vi.fn();
    render(<Entregables valor={VALOR} onCambiar={onCambiar} />);
    const casillas = screen.getAllByRole('button');
    expect(casillas.length).toBe(6);
    for (const c of casillas) expect(c.className).toMatch(/min-h-7/);
    fireEvent.click(screen.getByRole('button', { name: 'Vídeo' }));
    expect(onCambiar).toHaveBeenCalled();
  });

  it('donde solo se lee no hay botones ni se hacen más altas', () => {
    const { container } = render(<Entregables valor={VALOR} soloLectura />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(container.innerHTML).not.toMatch(/min-h-7/);
  });
});
