import { describe, it, expect } from 'vitest';

/*
  La tutora redactora que crea cursos (Diego, 15/12/2026: «tiene que poder crear
  cursos y todo eso»). Su rol tiene lista cerrada de rutas; Productos › Formaciones
  se abre en esa lista, pero cada ruta de /api/products sigue pidiendo su permiso y
  el rol no trae ninguno: solo entra la redactora a quien se le da a ella.
*/
const { rutaDeRolCerrado } = await import('../src/shared/utils/roles.js');
const { POR_CLAVE } = await import('../src/modules/permissions/catalogo.js');

const redactora = { role: 'tutor_redactor', roles_extra: [] };

describe('la redactora y Productos › Formaciones', () => {
  it('las rutas de formaciones y de llevar a Moodle están en su lista', () => {
    expect(rutaDeRolCerrado(redactora, '/api/products?projectId=10')).toBe(true);
    expect(rutaDeRolCerrado(redactora, '/api/products/formacion')).toBe(true);
    expect(rutaDeRolCerrado(redactora, '/api/products/55/formacion/moodle')).toBe(true);
  });

  it('el rol NO trae ningún permiso de productos ni de crear cursos: hay que dárselo a ella', () => {
    for (const clave of ['products.view', 'products.create', 'products.edit', 'products.delete', 'moodle.crear_cursos']) {
      expect(POR_CLAVE[clave]?.roles).not.toContain('tutor_redactor');
    }
  });

  it('lo demás sigue cerrado: prospectos, ventas e integraciones', () => {
    expect(rutaDeRolCerrado(redactora, '/api/leads')).toBe(false);
    expect(rutaDeRolCerrado(redactora, '/api/conversions')).toBe(false);
    expect(rutaDeRolCerrado(redactora, '/api/integrations/moodle/categorias')).toBe(false);
    expect(rutaDeRolCerrado(redactora, '/api/productsx')).toBe(false);
  });

  it('el tutor normal no la tiene', () => {
    expect(rutaDeRolCerrado({ role: 'tutor', roles_extra: [] }, '/api/products/formacion')).toBe(false);
  });
});
