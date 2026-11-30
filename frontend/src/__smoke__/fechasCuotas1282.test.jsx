import { describe, it, expect, vi } from 'vitest';

/**
 * Las fechas de las cuotas al ampliar su número (CRM#1282; gemela en ISEIE).
 *
 * Desde el 29/11 fallaban dos pruebas de los links de pago según el día en que se
 * ejecutaban, y con razón: al pasar de 3 a 6 cuotas, las nuevas se contaban un mes
 * después de la ÚLTIMA. Si esa caía el 28 de febrero, todas las siguientes se
 * quedaban en el 28 (en vez de volver al 30), y con ellas los cobros automáticos.
 * Aquí con fechas fijas, para que no dependa del día.
 */
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 2, funciones: { links_pago: true } }, permissions: null }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 1 }, activeIssuerId: null, projects: [] }) }));
vi.mock('@/shared/components/layout/CabeceraContext', () => ({ useCabecera: () => null }));

const { ajustarFechas, fechasMensuales } = await import('@/modules/links-pago/components/CrearLinkAsistente');

describe('ajustarFechas (CRM#1282; gemela en ISEIE)', () => {
  it('de 3 a 6 cuotas un día 30: tras el 28 de febrero vuelven al 30', () => {
    const tres = ajustarFechas([], 3, '2026-11-30');
    expect(tres).toEqual(['2026-12-30', '2027-01-30', '2027-02-28']);
    expect(ajustarFechas(tres, 6, '2026-11-30')).toEqual(['2026-12-30', '2027-01-30', '2027-02-28', '2027-03-30', '2027-04-30', '2027-05-30']);
  });

  it('da lo mismo que contarlas de golpe desde hoy, también los días 29 y 31', () => {
    for (const hoy of ['2026-11-29', '2026-12-31', '2027-01-31', '2026-11-15']) {
      const deGolpe = fechasMensuales(hoy, 9).slice(1);
      const aPasos = ajustarFechas(ajustarFechas(ajustarFechas([], 2, hoy), 5, hoy), 8, hoy);
      expect(aPasos).toEqual(deGolpe);
    }
  });

  it('si la gestora movió la primera cuota a otro día, las nuevas siguen ese día', () => {
    expect(ajustarFechas(['2026-12-15', '2027-01-15'], 4, '2026-11-30')).toEqual(['2026-12-15', '2027-01-15', '2027-02-15', '2027-03-15']);
  });

  it('con menos cuotas se quitan las últimas y no se tocan las demás', () => {
    expect(ajustarFechas(['2026-12-30', '2027-01-30', '2027-02-28'], 2, '2026-11-30')).toEqual(['2026-12-30', '2027-01-30']);
  });
});
