import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import crypto from 'crypto';

/**
 * #1216 (gemela de CRM#1602) · La sesión ya no se cierra sola al renovar.
 *
 * La renovación revocaba el token viejo en el acto. Si la respuesta con el nuevo no llegaba
 * al navegador (otra pestaña renovando a la vez, F5 dos veces, un corte de red), la siguiente
 * renovación daba REFRESH_INVALID y la persona acababa en el acceso. Ahora el viejo caduca a
 * los 30 s (`retireRefreshToken`, con LEAST: nunca se alarga); cerrar sesión sigue revocando.
 *
 * Sin base: el modelo es de mentira y se mira qué se le pide.
 *   npx vitest run tests/sesionMargenRotacion1216.test.js
 */

const query = vi.fn(async () => ({ rows: [] }));
vi.mock('../src/shared/config/db.js', () => ({ default: { query }, query, getClient: vi.fn() }));

const ahoraMas = (dias) => new Date(Date.now() + dias * 86400000).toISOString();
const almacen = new Map();

vi.mock('../src/modules/auth/auth.model.js', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    findRefreshToken: vi.fn(async (hash) => almacen.get(hash) || null),
    findUserById: vi.fn(async () => ({ id: 7, nombre: 'Prueba', email: 'prueba@crm.test', role: 'admin', active: true, roles_extra: [] })),
    getUserProjects: vi.fn(async () => []),
    saveRefreshToken: vi.fn(async (userId, hash, expiresAt) => { almacen.set(hash, { user_id: userId, revoked: false, expires_at: expiresAt }); }),
    revokeRefreshToken: vi.fn(async (hash) => { const t = almacen.get(hash); if (t) t.revoked = true; }),
    revokeSession: vi.fn(async (hash, segundos) => {
      const t = almacen.get(hash); if (!t) return;
      for (const [h, x] of almacen) if (h === hash || (x.user_id === t.user_id && new Date(x.expires_at) <= new Date(Date.now() + segundos * 1000))) x.revoked = true;
    }),
    retireRefreshToken: vi.fn(async (hash, segundos) => {
      const t = almacen.get(hash);
      if (t) t.expires_at = new Date(Math.min(new Date(t.expires_at).getTime(), Date.now() + segundos * 1000)).toISOString();
    }),
    logActivity: vi.fn(async () => {}),
  };
});
vi.mock('../src/modules/permissions/permissions.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  buildPermissionsMap: vi.fn(async () => ({})),
}));

const authModel = await import('../src/modules/auth/auth.model.js');
const { refresh, logout, MARGEN_ROTACION_S } = await import('../src/modules/auth/auth.service.js');
const real = await vi.importActual('../src/modules/auth/auth.model.js');

const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const tokenNuevo = () => { const t = crypto.randomBytes(16).toString('hex'); almacen.set(hash(t), { user_id: 7, revoked: false, expires_at: ahoraMas(30) }); return t; };

beforeEach(() => { almacen.clear(); vi.clearAllMocks(); });

describe('rotación con margen (#1216)', () => {
  it('al renovar, el viejo no se revoca: se le deja el margen de 30 s', async () => {
    const viejo = tokenNuevo();
    await refresh(viejo);
    expect(MARGEN_ROTACION_S).toBe(30);
    expect(authModel.retireRefreshToken).toHaveBeenCalledWith(hash(viejo), 30);
    expect(authModel.revokeRefreshToken).not.toHaveBeenCalled();
    const quedan = new Date(almacen.get(hash(viejo)).expires_at).getTime() - Date.now();
    expect(quedan).toBeLessThanOrEqual(30000);
    expect(quedan).toBeGreaterThan(0);
  });

  it('otra pestaña con el mismo token, dentro del margen, también entra', async () => {
    const viejo = tokenNuevo();
    const [a, b] = await Promise.all([refresh(viejo), refresh(viejo)]);
    expect(a.accessToken).toBeTruthy();
    expect(b.accessToken).toBeTruthy();
  });

  it('pasado el margen, el viejo caduca', async () => {
    const viejo = tokenNuevo();
    await refresh(viejo);
    almacen.get(hash(viejo)).expires_at = new Date(Date.now() - 1000).toISOString();
    await expect(refresh(viejo)).rejects.toMatchObject({ code: 'REFRESH_EXPIRED' });
  });

  it('cerrar sesión sigue revocando de golpe', async () => {
    const t = tokenNuevo();
    await logout(t, 7, '127.0.0.1');
    expect(authModel.revokeSession).toHaveBeenCalledWith(hash(t), 30);
    await expect(refresh(t)).rejects.toMatchObject({ code: 'REFRESH_INVALID' });
  });

  it('tampoco vale el que se acababa de cambiar; la sesión de otro equipo sigue', async () => {
    const viejo = tokenNuevo(); const otroEquipo = tokenNuevo();
    const { refreshToken: nuevo } = await refresh(viejo);
    await logout(nuevo, 7, '127.0.0.1');
    await expect(refresh(viejo)).rejects.toMatchObject({ code: 'REFRESH_INVALID' });
    expect((await refresh(otroEquipo)).accessToken).toBeTruthy();
  });

  it('la consulta de cerrar sesión solo mira los tokens de esa persona', async () => {
    await real.revokeSession('abc', 30);
    const [sql, params] = query.mock.calls.at(-1);
    expect(sql).toMatch(/user_id = \(SELECT user_id FROM user_refresh_tokens WHERE token_hash = \$1\)/);
    expect(params).toEqual(['abc', 30]);
  });

  it('la consulta del margen nunca alarga la caducidad (LEAST)', async () => {
    await real.retireRefreshToken('abc', 30);
    const [sql, params] = query.mock.calls.at(-1);
    expect(sql).toMatch(/LEAST\(expires_at, NOW\(\) \+ make_interval\(secs => \$2\)\)/);
    expect(params).toEqual(['abc', 30]);
  });
});
