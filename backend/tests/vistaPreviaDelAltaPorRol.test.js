import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * La vista previa del alta de Usuarios, con cada rol que se puede dar.
 *
 * Al crear un «Tutor redactor» el recuadro de permisos enseñaba «Invalid enum
 * value…»: el controlador llevaba su propia lista de roles y ese no estaba.
 */
const previa = vi.hoisted(() => vi.fn(async () => ({ mapa: {}, origenes: {} })));
vi.mock('../src/modules/permissions/permissions.editar.js', async (original) => ({
  ...(await original()), vistaPreviaDeAlta: previa,
}));
const { vistaPreviaDeAlta } = await import('../src/modules/permissions/permisos.pantalla.controller.js');
const { ROLES_FIJOS } = await import('../src/modules/permissions/catalogo.js');

const pedir = async (body) => {
  let error = null; let cuerpo = null;
  await vistaPreviaDeAlta({ body, user: { userId: 1, role: 'superadmin' } },
    { json: (b) => { cuerpo = b; } }, (e) => { error = e; });
  return { error, cuerpo };
};
const ROLES = ROLES_FIJOS.map((r) => r.clave).filter((r) => r !== 'superadmin');

beforeEach(() => previa.mockClear());

describe('vista previa de permisos al crear un usuario', () => {
  it.each(ROLES)('responde con el rol %s', async (role) => {
    const { error, cuerpo } = await pedir({ role });
    expect(error).toBeNull();
    expect(cuerpo.success).toBe(true);
    expect(previa.mock.calls[0][0].role).toBe(role);
  });

  it('también como rol de más', async () => {
    const { error } = await pedir({ role: 'tutor', roles_extra: ['tutor_redactor'] });
    expect(error).toBeNull();
  });

  it('un superadmin o un rol que no existe se rechazan', async () => {
    for (const role of ['superadmin', 'inventado']) {
      const { error } = await pedir({ role });
      expect(error?.statusCode).toBe(400);
    }
    expect(previa).not.toHaveBeenCalled();
  });
});
