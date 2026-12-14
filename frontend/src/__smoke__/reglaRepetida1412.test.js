// QA de la #1412, ronda 2: «añadir» una regla a quien ya tiene una igual (mismo
// campus, misma gestora, mismo producto o «todas las ventas») no crea otra: le
// cambia el porcentaje. La pantalla solo decía «Regla guardada», y ahora que las
// reglas generales se ven, se veía cambiar el 9,5 % por el 12 % sin explicación.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { reglaQueYaExiste, avisoAlGuardarRegla } from '@/modules/commissions/lib/reglas';

const REGLAS = [
  { id: 1, project_id: 15, user_id: 7, product_id: null, pct: '9.50', user_nombre: 'Bea Gestora' },
  { id: 2, project_id: 15, user_id: 7, product_id: 3, pct: 15, user_nombre: 'Bea Gestora', product_nombre: 'Máster' },
];

describe('añadir una regla que ya existe (#1412)', () => {
  it('encuentra la general de la misma gestora en el mismo campus', () => {
    expect(reglaQueYaExiste(REGLAS, { project_id: '15', user_id: '7', product_id: '' })?.id).toBe(1);
    expect(reglaQueYaExiste(REGLAS, { project_id: '15', user_id: '7', product_id: '3' })?.id).toBe(2);
  });
  it('otra gestora, otro campus u otro producto no son la misma regla', () => {
    expect(reglaQueYaExiste(REGLAS, { project_id: '15', user_id: '8', product_id: '' })).toBeNull();
    expect(reglaQueYaExiste(REGLAS, { project_id: '16', user_id: '7', product_id: '' })).toBeNull();
    expect(reglaQueYaExiste(REGLAS, { project_id: '15', user_id: '7', product_id: '4' })).toBeNull();
  });
  it('si la cambia, lo dice con el porcentaje de antes y el de ahora', () => {
    expect(avisoAlGuardarRegla(REGLAS[0], 12)).toEqual({
      title: 'Regla cambiada',
      description: 'Bea Gestora ya tenía una regla para todas las ventas: pasa del 9,5 % al 12 %.',
    });
    expect(avisoAlGuardarRegla(REGLAS[1], 15).description).toBe('Bea Gestora ya tenía una regla para Máster, con el mismo 15 %.');
  });
  it('si es nueva, «Regla guardada»', () => {
    expect(avisoAlGuardarRegla(null, 12)).toEqual({ title: 'Regla guardada' });
  });
  it('el diálogo lo usa al añadir', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'modules/commissions/components/RulesDialog.tsx'), 'utf8');
    expect(src).toMatch(/toast\(avisoAlGuardarRegla\(/);
  });
});
