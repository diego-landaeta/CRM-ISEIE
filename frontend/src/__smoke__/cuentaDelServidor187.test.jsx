// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM#164 / CRM-ISEIE#187, punto 1 (luz verde de Diego, 08/12): la pantalla pinta la cuenta que
  calcula el servidor y no la rehace. Antes la cuenta estaba dos veces —en
  `LoQueFactura` y en `cuentaAFacturar` del correo— y coincidían por las
  pruebas, no porque salieran del mismo sitio.

  Para demostrar que se pinta lo que manda el servidor, las pruebas le dan una
  cuenta que el frontal NO sabría sacar por su cuenta (otros porcentajes):
  si el frontal calculase, saldrían el 21 % y el 15 %.
*/

afterEach(cleanup);
// jsdom no trae ResizeObserver (lo usa la pantalla de «Mis cursos»).
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const h = vi.hoisted(() => ({ user: null, permissions: null, tutores: {} }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user, permissions: h.permissions }) }));
const CAMPUS = vi.hoisted(() => [{ id: 1, nombre: 'Psiko' }]);
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Psiko' }, projects: CAMPUS, activeIssuer: null, activeIssuerId: null }),
}));
vi.mock('@/shared/hooks/useAmbito', () => ({ useProyectosDelAmbito: () => CAMPUS, useIdsDelAmbito: () => [1] }));
vi.mock('@/shared/api/client', () => ({
  default: { get: vi.fn(async () => ({ success: true, data: [] })), post: vi.fn(), patch: vi.fn() },
  API_BASE_URL: '/crm/api',
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/modules/tutores/api/tutores.api', () => ({
  tutoresApi: new Proxy({}, { get: (_t, k) => h.tutores[k] || (async () => ({ success: true, data: [] })) }),
}));
vi.mock('@/modules/tutores/components/Entregables', () => ({ default: () => null }));

const { resolverPermisos } = await import('../../../backend/src/modules/permissions/resolver.js');
const { default: LoQueFactura, cuentaDelMes } = await import('@/modules/tutores/components/LoQueFactura');
const { default: ComisionesTutoresPage } = await import('@/modules/tutores/pages/ComisionesTutoresPage');
const { default: MisCursosPage } = await import('@/modules/tutores/pages/MisCursosPage');

const hoy = new Date();
const MES = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;

// La cuenta del servidor, con unos porcentajes que el frontal no tiene escritos.
const DEL_SERVIDOR = { base: 17.82, iva: 1.78, retencion: 1.25, total: 18.35, iva_pct: 10, retencion_pct: 7 };
// La de verdad, para comprobar que el cuadro se ve como siempre.
const DE_SIEMPRE = { base: 17.82, iva: 3.74, retencion: 2.67, total: 18.89, iva_pct: 21, retencion_pct: 15 };

const FILA = {
  periodo: MES, tutor_id: 3, tutor: 'Tutora Prueba', lineas: 1, base: '178.20', pendiente: '17.82',
  pagada: '0', revertida: '0', ultima_liquidacion: null, tutor_email: 't@prueba.local', tutor_iban: null,
};
// La línea del mes: su importe NO es la base de la cuenta del servidor, para
// que se note si alguien vuelve a sumar las líneas en el frontal.
const LINEA = {
  id: 1, periodo: MES, estado: 'pendiente', base_calculo: '999', pct: '10', importe: '99.90',
  fecha_liquidacion: null, tutor_id: 3, tutor: 'Tutora Prueba', product_id: 9, formacion: 'Curso',
  project_id: 1, proyecto: 'Psiko', fecha_cobro: `${MES}-02`, cobro: '999', alumno: 'Alumna Prueba',
};

beforeEach(() => {
  h.user = { id: 5, role: 'admin', roles_extra: [] };
  h.permissions = resolverPermisos({ role: 'admin', roles_extra: [], excepciones: {} }).mapa;
  h.tutores = {
    resumenComisiones: async () => ({ success: true, data: [{ ...FILA, cuenta: DEL_SERVIDOR }] }),
    comisiones: async () => ({ success: true, data: [LINEA] }),
  };
});

describe('LoQueFactura pinta la cuenta que manda el servidor (#164)', () => {
  it('cada cifra y cada porcentaje, tal cual', () => {
    render(<LoQueFactura cuenta={DEL_SERVIDOR} />);
    expect(screen.getByText('17,82 €')).toBeTruthy();
    expect(screen.getByText('+ IVA (10 %)')).toBeTruthy();
    expect(screen.getByText('1,78 €')).toBeTruthy();
    expect(screen.getByText('− retención IRPF (7 %)')).toBeTruthy();
    expect(screen.getByText('−1,25 €')).toBeTruthy();
    expect(screen.getByText('18,35 €')).toBeTruthy();
  });

  it('con la cuenta de siempre se ve como siempre: mismas líneas y mismos textos', () => {
    render(<LoQueFactura cuenta={DE_SIEMPRE} />);
    expect(screen.getByText('Lo que tiene que facturar')).toBeTruthy();
    expect(screen.getByText('Comisión')).toBeTruthy();
    expect(screen.getByText('+ IVA (21 %)')).toBeTruthy();
    expect(screen.getByText('3,74 €')).toBeTruthy();
    expect(screen.getByText('− retención IRPF (15 %)')).toBeTruthy();
    expect(screen.getByText('−2,67 €')).toBeTruthy();
    expect(screen.getByText('Total a facturar')).toBeTruthy();
    expect(screen.getByText('18,89 €')).toBeTruthy();
    expect(screen.getByText('— Comisión sujeta a IVA (21 %).')).toBeTruthy();
    expect(screen.getByText('— Retención de IRPF orientativa: cada profesional aplica la suya; el 15 % es la más común.')).toBeTruthy();
  });

  it('sin nada pendiente sigue diciendo «Todo pagado» con las comisiones del mes', () => {
    render(<LoQueFactura cuenta={{ ...DE_SIEMPRE, base: 0, iva: 0, retencion: 0, total: 0 }}
      comisiones={[{ estado: 'pagada', importe: '10', fecha_liquidacion: '2026-11-05' }]} />);
    expect(screen.getByRole('status').textContent).toMatch(/Todo pagado este mes: 10,00 €/);
  });

  it('la cuenta del mes es la de su única fila; con varias, ninguna es «la suya»', () => {
    const a = { ...FILA, cuenta: DEL_SERVIDOR };
    expect(cuentaDelMes([a, { ...FILA, periodo: '2001-01', cuenta: DE_SIEMPRE }], MES)).toBe(DEL_SERVIDOR);
    expect(cuentaDelMes([a, { ...a, tutor_id: 4, cuenta: DE_SIEMPRE }], MES)).toBeNull();
    expect(cuentaDelMes([], MES)).toBeNull();
  });

  it('sin cuenta ni comisiones no pinta nada', () => {
    const { container } = render(<LoQueFactura cuenta={null} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('Las dos pantallas le pasan la cuenta del servidor (#164)', () => {
  it('Comisiones de tutores: la de la fila del tutor, no la suma de sus líneas', async () => {
    render(<MemoryRouter><ComisionesTutoresPage /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Tutora Prueba'));
    const cuadro = (await screen.findByText('Lo que tiene que facturar')).parentElement;
    expect(within(cuadro).getByText('+ IVA (10 %)')).toBeTruthy();
    expect(within(cuadro).getByText('18,35 €')).toBeTruthy();
  });

  it('«Mis cursos»: la del mes elegido', async () => {
    h.user = { id: 3, role: 'tutor', roles_extra: [] };
    h.tutores.resumenComisiones = async () => ({
      success: true,
      data: [
        { ...FILA, cuenta: DEL_SERVIDOR },
        // Otro mes, con otra cuenta: no es la que toca.
        { ...FILA, periodo: '2001-01', pendiente: '5', cuenta: { ...DE_SIEMPRE, total: 1234.56 } },
      ],
    });
    render(<MemoryRouter><MisCursosPage /></MemoryRouter>);
    const cuadro = (await screen.findByText('Lo que tienes que facturar')).parentElement;
    expect(within(cuadro).getByText('+ IVA (10 %)')).toBeTruthy();
    expect(within(cuadro).getByText('18,35 €')).toBeTruthy();
    expect(screen.queryByText('1234,56 €')).toBeNull();
  });
});
