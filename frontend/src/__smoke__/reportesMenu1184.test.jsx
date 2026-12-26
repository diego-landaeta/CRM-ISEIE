// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';

/**
 * CRM-ISEIE#1184 · «Reportes» del menú llevaba a /activity a todo el mundo: comparaba
 * la lista de roles con un texto y nunca coincidía. Ahora lo decide el permiso:
 * quien ve informes va a /informes (como en el 360); quien no, a Actividad.
 */
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, permissions: null }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({}) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({}), useOptionalTheme: () => 'dark' }));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { NAV_SECTIONS, entradasDeSeccion, esSoloColaboraciones } = await import('@/shared/components/layout/Sidebar');
const { crearCan } = await import('@/shared/hooks/usePermission');
const { resolverPermisos } = await import('../../../backend/src/modules/permissions/resolver.js');

function destinoDeReportes(role, excepciones = {}) {
  const user = { id: 1, role, roles_extra: [], factura_manager: false, gestor_colaboraciones: false, usa_mcp: false };
  const can = crearCan(user, resolverPermisos({ role, roles_extra: [], excepciones }).mapa);
  for (const s of NAV_SECTIONS) {
    for (const it of entradasDeSeccion(s, { user, can, soloColab: esSoloColaboraciones(user) })) {
      // En el menú corto del rediseño, Reportes es una pestaña de «Más › Informes».
      for (const e of [it, ...(it.children || [])]) {
        if (e.label === 'Reportes') return e.to;
      }
    }
  }
  return null;
}

describe('«Reportes» del menú (#1184)', () => {
  it.each(['superadmin', 'admin', 'soporte', 'gestor'])('%s va a /informes', (role) => {
    expect(destinoDeReportes(role)).toBe('/informes');
  });

  it('sin ningún permiso de informes, va a Actividad', () => {
    const d = destinoDeReportes('gestor', { 'reports.mis_informes': false, 'reports.view': false });
    expect(d === null || d === '/activity').toBe(true);
  });
});
