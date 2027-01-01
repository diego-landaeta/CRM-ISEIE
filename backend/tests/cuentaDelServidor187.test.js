import { describe, it, expect, vi } from 'vitest';

// CRM#164 / CRM-ISEIE#187, punto 1 (luz verde de Diego, 08/12): la pantalla pinta la cuenta
// que calcula el servidor. El resumen de comisiones —lo que alimenta Comisiones
// de tutores y «Mis cursos»— trae ya, en cada fila, lo que el tutor tiene que
// facturar, hecho con `cuentaAFacturar`: la MISMA función que pone la cifra en
// el correo de «Avisar al tutor» (#165). Así no hay dos cuentas que mantener.

vi.mock('../src/modules/permissions/permissions.service.js', () => import('./helpers/permisosSinBase.js'));
vi.mock('../src/shared/config/db.js', () => ({ getClient: vi.fn(), query: vi.fn(async () => ({ rows: [] })) }));

const FILAS = [
  // Como llegan de `pg`: los NUMERIC, en texto.
  { periodo: '2026-11', tutor_id: 7, tutor: 'Tutora', lineas: 2, base: '178.20', pendiente: '17.82', pagada: '0', revertida: '0' },
  { periodo: '2026-10', tutor_id: 7, tutor: 'Tutora', lineas: 1, base: '450.30', pendiente: '45.03', pagada: '12.00', revertida: '0' },
  { periodo: '2026-09', tutor_id: 7, tutor: 'Tutora', lineas: 1, base: '100', pendiente: '0', pagada: '10.00', revertida: '0' },
];

vi.mock('../src/modules/tutores/tutor.model.js', async (original) => ({
  ...(await original()),
  resumenComisiones: vi.fn(async () => FILAS.map((f) => ({ ...f }))),
}));

const tutores = await import('../src/modules/tutores/tutor.controller.js');
const { cuentaAFacturar, cuentaDeLaFila, sumarCuentas, IVA_PCT, RETENCION_PCT } = await import('../src/modules/tutores/avisarTutor.js');

async function resumen(query = {}) {
  let salida = null;
  let error = null;
  const req = { user: { userId: 7, role: 'tutor' }, query, params: {} };
  const res = { json: (b) => { salida = b; return res; }, status: () => res };
  await tutores.resumenComisiones(req, res, (e) => { error = e; });
  if (error) throw error;
  return salida;
}

describe('El resumen de comisiones trae la cuenta del servidor (#164)', () => {
  it('cada fila lleva lo que el tutor tiene que facturar, con los porcentajes', async () => {
    const r = await resumen({ periodo: '2026-11' });
    expect(r.success).toBe(true);
    expect(r.data[0].cuenta).toEqual({
      base: 17.82, iva: 3.74, retencion: 2.67, total: 18.89,
      iva_pct: IVA_PCT, retencion_pct: RETENCION_PCT,
    });
  });

  it('es la misma función del correo, sobre lo que se le debe (no lo generado)', async () => {
    const r = await resumen();
    for (const fila of r.data) {
      const { iva_pct: _i, retencion_pct: _r, ...cuenta } = fila.cuenta;
      expect(cuenta).toEqual(cuentaAFacturar(Number(fila.pendiente)));
    }
    // 45,03 → IVA 9,46, retención 6,75, total 47,74 (redondeo por línea).
    expect(r.data[1].cuenta.total).toBe(47.74);
  });

  it('un mes sin nada pendiente lleva la cuenta a cero, y el resto de la fila no cambia', async () => {
    const r = await resumen();
    expect(r.data[2].cuenta).toMatchObject({ base: 0, iva: 0, retencion: 0, total: 0 });
    expect(r.data[2]).toMatchObject(FILAS[2]);
  });

  it('con dos empresas suma sus facturas, como el correo, y no redondea el total de una vez', () => {
    const dos = cuentaDeLaFila({ pendiente: '40.06', pendiente_por_empresa: ['20.03', '20.03'] });
    const { iva_pct: _i, retencion_pct: _r, ...cuenta } = dos;
    expect(cuenta).toEqual(sumarCuentas([cuentaAFacturar(20.03), cuentaAFacturar(20.03)]));
    expect(cuenta.total).not.toBe(cuentaAFacturar(40.06).total);
    expect(cuentaDeLaFila({ pendiente: '17.82', pendiente_por_empresa: ['17.82'] }).total).toBe(18.89);
  });
});
