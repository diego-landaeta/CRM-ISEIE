// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import AvisoFechaEnOrden, { motivoFueraDeOrden, textoDelMargen } from '@/modules/invoices/components/AvisoFechaEnOrden';

/*
  Diego, 01/12/2026: «debe tener un disclaimer para que sepa que no deja editarla».
  Una admin quiso poner a 01/12 la 2026/1061 con la 1062 ya del 30/11 y el CRM se lo
  negó sin decir por qué. El aviso dice el margen antes de guardar.
*/
const margen = { desde: { codigo: '2026/1060', fecha: '2026-11-30' }, hasta: { codigo: '2026/1062', fecha: '2026-11-30' } };

describe('el margen de la fecha de emisión', () => {
  it('fuera del margen dice qué vecina lo impide', () => {
    expect(motivoFueraDeOrden(margen, '2026-12-01')).toContain('la 2026/1062, posterior en la serie, es del 30/11/2026');
    expect(motivoFueraDeOrden(margen, '2026-11-29')).toContain('la 2026/1060, anterior en la serie, es del 30/11/2026');
    expect(motivoFueraDeOrden(margen, '2026-11-30')).toBeNull();
  });

  it('sin vecinas no dice nada', () => {
    expect(textoDelMargen({ desde: null, hasta: null })).toBeNull();
    expect(motivoFueraDeOrden(null, '2026-12-01')).toBeNull();
  });

  it('con las dos vecinas del mismo día: «solo puede llevar el …»', () => {
    expect(textoDelMargen(margen)).toMatch(/^Solo puede llevar el 30\/11\/2026/);
  });

  it('la última de la serie solo tiene suelo', () => {
    const ultima = { desde: { codigo: '2026/1064', fecha: '2026-11-30' }, hasta: null };
    expect(textoDelMargen(ultima)).toBe('No puede ir antes del 30/11/2026 (la 2026/1064, la anterior de la serie).');
    expect(motivoFueraDeOrden(ultima, '2026-12-01')).toBeNull();
  });

  it('en pantalla: aviso informativo con la fecha de siempre y en rojo con una que no cabe', () => {
    const { rerender } = render(<AvisoFechaEnOrden margen={margen} fecha="2026-11-30" original="2026-11-30" />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/Solo puede llevar el 30\/11\/2026/)).toBeTruthy();
    rerender(<AvisoFechaEnOrden margen={margen} fecha="2026-12-01" original="2026-11-30" />);
    expect(screen.getByRole('alert').textContent).toContain('Esta fecha no se puede guardar');
    expect(screen.getByRole('alert').textContent).toContain('anular la factura (sale su abono)');
  });
});
