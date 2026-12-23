import { describe, it, expect, vi, beforeEach } from 'vitest';

/*
  CRM-ISEIE#1225 (gemela en el 360: CRM#1609) · Una líder de equipo no podía gestionar (dar de
  baja, registrar un pago, fraccionar) la venta de una gestora de su equipo:
  la ficha lo decidía por su cuenta, sin conocer el equipo.

  Ahora lo decide el servidor en `GET /api/leads/:id` con `alcanceComercial`
  (la misma regla que `conversion.acceso.js` al guardar la venta) y la ficha
  pinta `puede_gestionar_venta` / `motivo_no_gestionar_venta`.
*/

const estado = vi.hoisted(() => ({ permisos: {}, alcance: null }));

vi.mock('../src/shared/config/db.js', () => {
  const query = vi.fn(async () => ({ rows: [] }));
  return { default: { query }, query, getClient: vi.fn() };
});
vi.mock('../src/shared/middleware/permissions.js', () => ({
  tienePermiso: vi.fn(async (_req, ...claves) => claves.some((c) => estado.permisos[c] === true)),
}));
vi.mock('../src/shared/utils/roles.js', async (orig) => ({
  ...(await orig()),
  alcanceComercial: vi.fn(async () => estado.alcance),
}));

const { marcarPuedeGestionarVenta, MOTIVO_DE_OTRA, MOTIVO_SIN_PERMISO } =
  await import('../src/modules/leads/puede-gestionar-venta.js');

const LIDER = { userId: 5, role: 'lider_equipo', roles_extra: [] };
const GESTORA = { userId: 12, role: 'gestor', roles_extra: [] };
const ADMIN = { userId: 1, role: 'admin', roles_extra: [] };
const EQUIPO = [5, 12, 51];
const lead = (responsable_id) => ({ id: 900, responsable_id });
const marcar = (user, l) => marcarPuedeGestionarVenta({ user }, l);

beforeEach(() => {
  estado.permisos = { 'conversions.edit': true };
  estado.alcance = null;
});

describe('puede_gestionar_venta en la ficha del prospecto', () => {
  it('la líder, con la venta de una gestora de su equipo: sí', async () => {
    estado.alcance = EQUIPO;
    const l = await marcar(LIDER, lead(51));
    expect(l.puede_gestionar_venta).toBe(true);
    expect(l.motivo_no_gestionar_venta).toBeUndefined();
  });

  it('la líder, con la de una gestora de fuera de su equipo: no, y dice por qué', async () => {
    estado.alcance = EQUIPO;
    const l = await marcar(LIDER, lead(99));
    expect(l.puede_gestionar_venta).toBe(false);
    expect(l.motivo_no_gestionar_venta).toBe(MOTIVO_DE_OTRA);
  });

  it('una gestora: la suya sí; la de otra, no', async () => {
    estado.alcance = [12];
    expect((await marcar(GESTORA, lead(12))).puede_gestionar_venta).toBe(true);
    const ajena = await marcar(GESTORA, lead(51));
    expect(ajena.puede_gestionar_venta).toBe(false);
    expect(ajena.motivo_no_gestionar_venta).toBe(MOTIVO_DE_OTRA);
  });

  it('un admin del campus (sin límite por persona): sí, sea de quien sea', async () => {
    estado.alcance = null;
    expect((await marcar(ADMIN, lead(99))).puede_gestionar_venta).toBe(true);
    expect((await marcar(ADMIN, lead(null))).puede_gestionar_venta).toBe(true);
  });

  it('sin conversions.edit: no, ni siquiera la suya, y dice qué permiso falta', async () => {
    estado.permisos = {};
    estado.alcance = [12];
    const l = await marcar(GESTORA, lead(12));
    expect(l.puede_gestionar_venta).toBe(false);
    expect(l.motivo_no_gestionar_venta).toBe(MOTIVO_SIN_PERMISO);
    expect(MOTIVO_SIN_PERMISO).toMatch(/conversions\.edit|editar ventas/i);
  });

  it('una venta sin responsable no es de nadie de un equipo: la líder no la gestiona', async () => {
    estado.alcance = EQUIPO;
    expect((await marcar(LIDER, lead(null))).puede_gestionar_venta).toBe(false);
  });

  it('sin ficha no hace nada', async () => {
    expect(await marcar(LIDER, null)).toBeNull();
  });
});
