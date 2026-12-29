import { describe, it, expect } from 'vitest';
import { listExpensesSchema } from '../src/modules/expenses/expense.validation.js';

// Buscar en Egresos el concepto entero de una nómina con el nombre largo daba 400 (#1288).
describe('Egresos: el buscador admite cualquier concepto que se pueda guardar (#1288)', () => {
  const concepto = 'Nómina '.padEnd(255, 'a');
  it('255 letras, las del concepto', () => {
    expect(listExpensesSchema.safeParse({ q: concepto }).success).toBe(true);
  });
  it('y una más, no', () => {
    expect(listExpensesSchema.safeParse({ q: `${concepto}a` }).success).toBe(false);
  });
});
