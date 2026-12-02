import { describe, it, expect } from 'vitest';
import { problemaDelForm, formDesde, moduloVacio } from '@/modules/products/lib/formacionForm';

/**
 * CRM-ISEIE#886 (gemela de CRM#1269) · Formación › «Añadir módulo»: «El módulo N no tiene título.» salía en
 * rojo antes de escribir nada. Un módulo recién añadido y sin tocar no es un error
 * a la vista, pero sigue impidiendo guardar.
 */
describe('problemaDelForm con módulos sin tocar (#886)', () => {
  const conNombre = () => ({ ...formDesde(null), nombre: 'Máster de prueba' });

  it('sin la opción, un módulo sin título impide guardar', () => {
    const nuevo = moduloVacio();
    expect(problemaDelForm({ ...conNombre(), modulos: [nuevo] })).toBe('El módulo 1 no tiene título.');
  });

  it('el recién añadido y sin tocar no se da por error', () => {
    const nuevo = moduloVacio();
    expect(problemaDelForm({ ...conNombre(), modulos: [nuevo] }, { sinTocar: new Set([nuevo.clave]) })).toBeNull();
  });

  it('uno tocado y vacío sí, aunque haya otro nuevo sin tocar después', () => {
    const tocado = moduloVacio();
    const nuevo = moduloVacio();
    const form = { ...conNombre(), modulos: [tocado, nuevo] };
    expect(problemaDelForm(form, { sinTocar: new Set([nuevo.clave]) })).toBe('El módulo 1 no tiene título.');
  });

  it('los demás problemas se siguen viendo con módulos sin tocar', () => {
    const nuevo = moduloVacio();
    expect(problemaDelForm({ ...formDesde(null), modulos: [nuevo] }, { sinTocar: new Set([nuevo.clave]) }))
      .toBe('Falta el nombre de la formación.');
  });
});
