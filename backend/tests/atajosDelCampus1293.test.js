import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * CRM-ISEIE#1293: en Configuración › Atajos rápidos, «Guardar» daba siempre error: la
 * pantalla llamaba a PUT /api/projects/:id/shortcuts y esa ruta no existía. Lo que se fija:
 *   · guarda los elegidos, en el orden del catálogo;
 *   · el nombre, el icono y la dirección salen del catálogo, no de lo que llega;
 *   · cada uno, solo en sus campus: el de otro es un 404;
 *   · la ruta pide su permiso, y la sesión trae los atajos de cada campus.
 */
const estado = vi.hoisted(() => ({ campus: {}, consultas: [] }));

vi.mock('../src/shared/config/db.js', () => ({
  getClient: vi.fn(),
  query: vi.fn(async (sql, params) => {
    if (/^SELECT project_id FROM user_projects/.test(sql)) {
      return { rows: (estado.campus[params[0]] || []).map((project_id) => ({ project_id })) };
    }
    estado.consultas.push({ sql, params });
    if (/UPDATE projects SET shortcuts/.test(sql)) {
      return { rows: params[1] === 99 ? [] : [{ id: params[1], shortcuts: JSON.parse(params[0]) }] };
    }
    return { rows: [] };
  }),
}));

const ctrl = await import('../src/modules/projects/shortcuts.controller.js');

function guardar(user, id, body) {
  return new Promise((resolve) => {
    const res = { status(c) { this.c = c; return this; }, json(b) { resolve({ status: this.c || 200, body: b }); } };
    ctrl.saveShortcuts({ user, params: { id: String(id) }, body }, res,
      (err) => resolve({ status: err.statusCode || 500, body: { code: err.code } }));
  });
}
const SUPER = { userId: 1, role: 'superadmin' };

beforeEach(() => { estado.campus = { 11: [1, 3] }; estado.consultas = []; });

describe('PUT /api/projects/:id/shortcuts', () => {
  it('guarda los elegidos, en el orden del catálogo y con sus roles', async () => {
    const r = await guardar(SUPER, 1, { shortcuts: [{ id: 'reports', roles: ['admin'] }, { id: 'new_lead' }] });
    expect(r.status).toBe(200);
    expect(r.body.data.shortcuts.map((s) => s.id)).toEqual(['new_lead', 'reports']);
    expect(r.body.data.shortcuts[0].roles).toBeUndefined();
    expect(r.body.data.shortcuts[1].roles).toEqual(['admin']);
  });

  it('el nombre y la dirección salen del catálogo, no de lo que llega', async () => {
    const r = await guardar(SUPER, 1, {
      shortcuts: [{ id: 'new_sale', label: 'Otra cosa', route: 'https://ejemplo.test' }, { id: 'inventado', route: '/x' }],
    });
    expect(r.body.data.shortcuts).toEqual([ctrl.SHORTCUTS_CATALOG.find((s) => s.id === 'new_sale')]);
  });

  it('sin ninguno, se queda vacío', async () => {
    expect((await guardar(SUPER, 1, { shortcuts: [] })).body.data.shortcuts).toEqual([]);
  });

  it('un admin, en sus campus sí; en el de otra empresa, un 404 y no escribe', async () => {
    const admin = { userId: 11, role: 'admin' };
    expect((await guardar(admin, 3, { shortcuts: [{ id: 'reports' }] })).status).toBe(200);
    estado.consultas = [];
    expect((await guardar(admin, 2, { shortcuts: [{ id: 'reports' }] })).status).toBe(404);
    expect(estado.consultas).toEqual([]);
  });

  it('lo que no vale no se guarda', async () => {
    expect((await guardar(SUPER, 'x', { shortcuts: [] })).status).toBe(400);
    expect((await guardar(SUPER, 1, {})).status).toBe(400);
    expect((await guardar(SUPER, 1, { shortcuts: [{ id: 'reports', roles: ['tutor'] }] })).status).toBe(400);
    expect((await guardar(SUPER, 99, { shortcuts: [] })).status).toBe(404);
  });
});

describe('el catálogo', () => {
  it('solo ofrece lo que hace algo: lleva a una pantalla o abre el buscador', () => {
    for (const s of ctrl.SHORTCUTS_CATALOG) expect(Boolean(s.route) || s.action === 'buscar', s.id).toBe(true);
    expect(new Set(ctrl.SHORTCUTS_CATALOG.map((s) => s.id)).size).toBe(ctrl.SHORTCUTS_CATALOG.length);
  });
});

describe('la sesión', () => {
  it('trae los atajos de cada campus, al superadmin y a los demás', async () => {
    const auth = await import('../src/modules/auth/auth.model.js');
    for (const rol of ['superadmin', 'gestor']) {
      estado.consultas = [];
      await auth.getUserProjects(5, rol);
      expect(estado.consultas.at(-1).sql, rol).toMatch(/p\.shortcuts/);
    }
  });
});
