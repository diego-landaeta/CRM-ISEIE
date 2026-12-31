// @vitest-environment jsdom
// Traída de MultiCRM (pasada 2): KpiCard pinta la cifra de Hoy.
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import KpiCard from '@/shared/components/ui/KpiCard';
import { Users } from '@phosphor-icons/react';

afterEach(cleanup);

describe('KpiCard', () => {
  it('renderiza label y value', () => {
    render(<KpiCard icon={Users} label="Total leads" value="42" />);
    expect(screen.getByText('Total leads')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
  });

  it('renderiza badge cuando se proporciona', () => {
    render(<KpiCard icon={Users} label="X" value="1" badge="+5%" />);
    expect(screen.getByText('+5%')).toBeInTheDocument();
  });

  it('no renderiza badge si es "--"', () => {
    render(<KpiCard icon={Users} label="X" value="1" badge="--" />);
    expect(screen.queryByText('--')).toBeNull();
  });

  // Pasada 2 (G1): pinta la cifra de Hoy, sin caja ni cuadrado de color.
  // `iconBg` se sigue aceptando (las pantallas lo pasan) pero ya no pinta nada.
  it('sin caja ni el cuadrado de color de iconBg', () => {
    const { container } = render(<KpiCard icon={Users} label="X" value="1" iconBg="bg-emerald-100 text-emerald-700" />);
    expect(container.querySelector('.bg-emerald-100')).toBeNull();
    expect(container.firstElementChild.className).not.toMatch(/\bborder\b|rounded/);
  });

  it('valor tiene tabular-nums (alinea numeros)', () => {
    const { container } = render(<KpiCard icon={Users} label="X" value="123" />);
    const value = container.querySelector('.tabular-nums');
    expect(value?.textContent).toBe('123');
  });
});
