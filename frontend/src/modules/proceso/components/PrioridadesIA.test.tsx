// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PrioridadesIA, { SinPrioridades, deCuando } from './PrioridadesIA';
import type { PasoEnCola } from '../api/agenda.api';

const fila = (n: number, x: Partial<PasoEnCola> = {}) => ({
  lead_id: n, lead_nombre: `Persona ${n}`, proyecto: 'Campus Uno', gestora: 'Laura Ejemplo',
  ia_nivel: 'alta', ia_puesto: n, ia_motivo: `Motivo ${n}`, ia_que_hacer: null, ia_fecha: '2026-12-29', ...x,
}) as PasoEnCola;
const pinta = (filas: PasoEnCola[], p = {}) => {
  const onAbrir = vi.fn();
  const r = render(<MemoryRouter><PrioridadesIA filas={filas} conCampus={false} conGestora={false} onAbrir={onAbrir} {...p} /></MemoryRouter>);
  return { ...r, onAbrir };
};
afterEach(cleanup);

describe('Prioridades según la IA', () => {
  it('destaca a la primera con lo que hay que hacer, y su botón la abre', () => {
    const { onAbrir } = pinta([fila(1, { ia_que_hacer: 'Llamar antes de las 12' }), fila(2)]);
    expect(screen.getByRole('heading', { name: 'Persona 1' })).toBeTruthy();
    expect(screen.getByText('Llamar antes de las 12')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Atender' }));
    expect(onAbrir).toHaveBeenLastCalledWith(0);
    fireEvent.click(screen.getByText('Persona 2'));
    expect(onAbrir).toHaveBeenLastCalledWith(1);
  });
  it('las que pueden esperar empiezan plegadas y abren a la persona correcta', () => {
    const { onAbrir } = pinta([fila(1), fila(2, { ia_nivel: 'media' }), fila(3, { ia_nivel: 'baja' })]);
    expect(screen.queryByText('Persona 3')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Puede esperar/ }));
    fireEvent.click(screen.getByText('Persona 3'));
    expect(onAbrir).toHaveBeenCalledWith(2);
  });
  it('gestora y campus, solo cuando la lista mezcla', () => {
    pinta([fila(1)]);
    expect(screen.queryByText(/Laura Ejemplo/)).toBeNull();
    cleanup();
    pinta([fila(1)], { conGestora: true, conCampus: true });
    expect(screen.getByText('Laura Ejemplo · Campus Uno')).toBeTruthy();
  });
  it('sin orden de la IA: nada; a quien supervisa, dónde se conecta', () => {
    expect(pinta([]).container.innerHTML).toBe('');
    render(<MemoryRouter><SinPrioridades puedeConectar /></MemoryRouter>);
    expect(screen.getByText('Conectar Claude').getAttribute('href')).toBe('/conexion/lectura-mensajes');
  });
  it('dice de cuándo es', () => {
    const hoy = new Date('2026-12-29T10:00:00Z');
    expect(deCuando('2026-12-29', hoy)).toBe('de hoy');
    expect(deCuando('2026-12-28', hoy)).toBe('de ayer');
    expect(deCuando('2026-12-26', hoy)).toBe('del 26 de diciembre');
  });
});
