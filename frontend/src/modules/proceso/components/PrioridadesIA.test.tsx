// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PrioridadesIA, { A_LA_VISTA, deCuando } from './PrioridadesIA';
import type { PasoEnCola } from '../api/agenda.api';

const fila = (n: number, x: Partial<PasoEnCola> = {}) => ({
  lead_id: n, lead_nombre: `Persona ${n}`, proyecto: 'Campus Uno', gestora: 'Laura Ejemplo',
  ia_nivel: 'alta', ia_puesto: n, ia_motivo: `Motivo ${n}`, ia_que_hacer: null, ia_fecha: '2026-12-29', ...x,
}) as PasoEnCola;
const pinta = (filas: PasoEnCola[], p = {}) => {
  const onAbrir = vi.fn();
  const r = render(<MemoryRouter><PrioridadesIA filas={filas} conCampus={false} conGestora={false} supervisa={false} puedeConectar={false} onAbrir={onAbrir} {...p} /></MemoryRouter>);
  return { ...r, onAbrir };
};

describe('Prioridades según la IA', () => {
  it('enseña el orden con su porqué y abre a la persona', () => {
    const { onAbrir } = pinta([fila(1), fila(2, { ia_que_hacer: 'Llamar antes de las 12' })]);
    expect(screen.getByText('Motivo 1')).toBeTruthy();
    expect(screen.getByText('Llamar antes de las 12')).toBeTruthy();
    expect(screen.queryByText('Campus Uno')).toBeNull();
    fireEvent.click(screen.getByText('Persona 2'));
    expect(onAbrir).toHaveBeenCalledWith(1);
  });
  it('de entrada las primeras, y el resto a un clic', () => {
    pinta(Array.from({ length: A_LA_VISTA + 3 }, (_, i) => fila(i + 1)));
    expect(screen.queryByText(`Persona ${A_LA_VISTA + 1}`)).toBeNull();
    fireEvent.click(screen.getByText(`Ver las ${A_LA_VISTA + 3}`));
    expect(screen.getByText(`Persona ${A_LA_VISTA + 3}`)).toBeTruthy();
  });
  it('sin orden de la IA: nada a la gestora; a quien supervisa, el porqué', () => {
    expect(pinta([]).container.innerHTML).toBe('');
    pinta([], { supervisa: true, puedeConectar: true });
    expect(screen.getByText('Conectar Claude').getAttribute('href')).toBe('/conexion/lectura-mensajes');
  });
  it('dice de cuándo es', () => {
    const hoy = new Date('2026-12-29T10:00:00Z');
    expect(deCuando('2026-12-29', hoy)).toBe('de hoy');
    expect(deCuando('2026-12-28', hoy)).toBe('de ayer');
    expect(deCuando('2026-12-26', hoy)).toBe('del 26 de diciembre');
  });
});
