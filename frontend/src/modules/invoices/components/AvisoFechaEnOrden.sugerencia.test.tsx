// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import AvisoFechaEnOrden, { sugerenciaDeFecha } from './AvisoFechaEnOrden';
afterEach(() => cleanup());

// CRM-ISEIE#1168: alguien tecleó 13/02/2026 queriendo poner 13/12/2026 (margen 12/12–14/12)
// y el CRM solo decía «no se puede guardar», sin ayudar a ver la errata de mes.
const margen = { desde: { codigo: '2026/0360', fecha: '2026-12-12' }, hasta: { codigo: '2026/0361', fecha: '2026-12-14' } };

describe('fecha fuera de margen por una errata de mes: sugerir la buena', () => {
  it('con el mismo día cabiendo en el margen en otro mes, sugiere esa fecha', () => {
    expect(sugerenciaDeFecha(margen, '2026-02-13')).toBe('2026-12-13');
  });

  it('sin ninguna fecha con ese día dentro del margen, no sugiere nada', () => {
    expect(sugerenciaDeFecha(margen, '2026-02-25')).toBeNull();
  });

  it('la fecha tecleada ya cabe: no hay nada que sugerir', () => {
    expect(sugerenciaDeFecha(margen, '2026-12-13')).toBeNull();
  });

  it('margen de un solo lado (desde, sin hasta): también busca en ese mes', () => {
    const soloDesde = { desde: { codigo: '2026/0360', fecha: '2026-12-12' }, hasta: null };
    expect(sugerenciaDeFecha(soloDesde, '2026-02-13', '2026-12-15')).toBe('2026-12-13');
    expect(sugerenciaDeFecha(soloDesde, '2026-02-05', '2026-12-15')).toBeNull();
  });

  // Probado en /testeo el 15/12: la última de la serie (sin siguiente), la anterior del
  // 24/11 y hoy 15/12. Antes solo se buscaba en noviembre y el 13/02 no sugería el 13/12.
  it('la última de la serie (sin siguiente): busca hasta hoy', () => {
    const ultima = { desde: { codigo: '2026/0039', fecha: '2026-11-24' }, hasta: null };
    expect(sugerenciaDeFecha(ultima, '2026-02-13', '2026-12-15')).toBe('2026-12-13');
    expect(sugerenciaDeFecha(ultima, '2026-02-02', '2026-12-15')).toBe('2026-12-02');
    // 25/11 cabe y 25/12 sería futuro: solo una candidata.
    expect(sugerenciaDeFecha(ultima, '2026-02-25', '2026-12-15')).toBe('2026-11-25');
    // 28/11 y 28/12: la de diciembre aún no ha llegado, solo noviembre.
    expect(sugerenciaDeFecha(ultima, '2026-02-28', '2026-12-15')).toBe('2026-11-28');
  });

  it('la última de la serie, de hace meses: con varias candidatas no adivina', () => {
    const vieja = { desde: { codigo: '2026/0010', fecha: '2026-06-03' }, hasta: null };
    expect(sugerenciaDeFecha(vieja, '2026-02-13', '2026-12-15')).toBeNull();
  });

  it('con la siguiente en la serie, hoy no cuenta', () => {
    expect(sugerenciaDeFecha(margen, '2026-02-13', '2027-03-01')).toBe('2026-12-13');
  });

  it('ofrece un botón «Usar esa fecha» que aplica la sugerencia', () => {
    const usar = vi.fn();
    render(<AvisoFechaEnOrden margen={margen} fecha="2026-02-13" original="2026-12-13" onUsarFecha={usar} />);
    expect(screen.getByRole('alert').textContent).toContain('¿Querías poner el 13/12/2026?');
    fireEvent.click(screen.getByTestId('usar-sugerencia'));
    expect(usar).toHaveBeenCalledWith('2026-12-13');
  });

  it('sin sugerencia posible, el aviso de siempre (sin botón)', () => {
    const usar = vi.fn();
    render(<AvisoFechaEnOrden margen={margen} fecha="2026-02-25" original="2026-12-13" onUsarFecha={usar} />);
    expect(screen.getByRole('alert').textContent).toContain('Esta fecha no se puede guardar');
    expect(screen.queryByTestId('usar-sugerencia')).toBeNull();
  });

  it('sin onUsarFecha (p. ej. la pantalla no lo soporta), no se calcula ni se ofrece', () => {
    render(<AvisoFechaEnOrden margen={margen} fecha="2026-02-13" original="2026-12-13" />);
    expect(screen.getByRole('alert').textContent).not.toContain('¿Querías poner el');
  });
});