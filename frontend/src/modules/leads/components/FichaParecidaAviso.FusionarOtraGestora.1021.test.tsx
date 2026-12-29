// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  #1021/#1430 (revisión de molinangel, 28/12) · «Fusionar antes» solo tiene
  sentido si quien vende puede abrir esa ficha: con una de otra gestora no
  hay nada que fusionar desde aquí, y tampoco se ve su contacto.
*/

vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));

const { default: FichaParecidaAviso } = await import('./FichaParecidaAviso');

afterEach(cleanup);

const FICHAS = [
  { id: 60, nombre: 'Marta N.', email: 'marta@test.com', telefono: '600111222', tiene_venta: true, tiene_cobro: false, motivo: 'correo' as const },
  { id: 61, nombre: 'Otra Gestora', tiene_venta: false, tiene_cobro: true, motivo: 'telefono' as const, de_otra_gestora: true },
];

function renderAviso() {
  return render(
    <MemoryRouter>
      <FichaParecidaAviso fichas={FICHAS} onCancelar={vi.fn()} onCrearIgualmente={vi.fn()} onFusionar={vi.fn()} />
    </MemoryRouter>,
  );
}

describe('#1021/#1430 · FichaParecidaAviso: «Fusionar antes» no sale en fichas de otra gestora', () => {
  it('con onFusionar dado, solo ofrece fusionar la ficha propia, no la de otra gestora', () => {
    renderAviso();
    const botones = screen.getAllByRole('button', { name: 'Fusionar antes' });
    expect(botones).toHaveLength(1);
  });

  it('la ficha de otra gestora tampoco enseña «Ver ficha» ni su contacto', () => {
    renderAviso();
    expect(screen.getByText('De otra gestora')).toBeTruthy();
    expect(screen.getByText((_, el) => el?.textContent === 'marta@test.com · 600111222')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Ver ficha' })).toHaveLength(1);
  });
});
