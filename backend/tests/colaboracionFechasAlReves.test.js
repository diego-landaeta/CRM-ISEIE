import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/modules/permissions/permissions.service.js', () => import('./helpers/permisosSinBase.js'));
const { registrar } = await import('./helpers/permisosSinBase.js');

/**
 * Editar una colaboración con «Hasta» anterior a «Desde».
 *
 * Al CREAR, la validación ya lo paraba (400). Al EDITAR no: el esquema no puede
 * compararlas porque suele llegar una sola (se cambia «Hasta» y «Desde» es la
 * guardada), así que la actualización llegaba a la base, saltaba la restricción
 * de la tabla y la gestora recibía un 500 con el texto crudo de PostgreSQL.
 * Visto en la QA de CRM#1436; Diego, 08/12: «que responda 400 con un mensaje
 * para la gestora y lleve su prueba».
 *
 * Controlador + modelo de verdad, con la base doblada: el doble hace lo que
 * hace la tabla (migración 124): `vigente_hasta >= vigente_desde` o error 23514.
 */

let colab;
const sentencias = [];

function contestar(sql, params = []) {
  const s = sql.replace(/\s+/g, ' ').trim();
  sentencias.push(s.split(' ')[0]);
  if (/^SELECT \* FROM tutor_collaborations WHERE id = \$1/.test(s)) return { rows: params[0] === colab.id ? [{ ...colab }] : [] };
  if (/^UPDATE tutor_collaborations/.test(s)) {
    const nueva = { ...colab };
    for (const m of s.matchAll(/(\w+) = \$(\d+)/g)) if (m[1] !== 'id') nueva[m[1]] = params[Number(m[2]) - 1];
    if (nueva.vigente_hasta && nueva.vigente_hasta < nueva.vigente_desde) {
      throw Object.assign(
        new Error('new row for relation "tutor_collaborations" violates check constraint "tutor_collaborations_check"'),
        { code: '23514' },
      );
    }
    colab = nueva;
    return { rows: [{ ...colab }] };
  }
  return { rows: [] };
}

vi.mock('../src/shared/config/db.js', () => ({
  query: vi.fn(async (sql, params) => contestar(sql, params)),
  getClient: async () => ({ query: async (sql, params) => contestar(sql, params), release() {} }),
}));
vi.mock('bcrypt', () => ({ default: { hash: async () => 'x', compare: async () => true } }));
vi.mock('../src/modules/tutores/avisarTutor.js', () => ({ previsualizar: vi.fn(), avisar: vi.fn() }));
vi.mock('../src/modules/users/user.service.js', () => ({}));
vi.mock('../src/modules/dossiers/dossier.service.js', () => ({}));
vi.mock('../src/shared/utils/ambito.js', () => ({
  proyectosDelAmbito: vi.fn(),
  veTodoElCrm: (u) => ['superadmin', 'soporte'].includes(u?.role),
  campusDeLaPersona: vi.fn(async () => [1]),
}));

const ctrl = await import('../src/modules/tutores/tutor.controller.js');

beforeEach(() => {
  colab = { id: 7, tutor_id: 21, product_id: 10, pct: 10, vigente_desde: '2026-10-01', vigente_hasta: null, activa: true };
  sentencias.length = 0;
});

async function editar(body) {
  let error = null; let cuerpo = null;
  const res = { status() { return this; }, json(b) { cuerpo = b; } };
  const user = registrar({ userId: 1, role: 'superadmin' });
  await ctrl.editarColaboracion({ user, params: { id: '7' }, body }, res, (e) => { error = e; });
  return { error, cuerpo };
}
const esUn400 = (error) => {
  expect(error?.statusCode).toBe(400);
  expect(error?.code).toBe('FECHAS_AL_REVES');
  expect(error?.message).toBe('«Hasta» no puede ser anterior a «Desde». Déjalo en blanco si sigue en adelante.');
  expect(error?.message).not.toMatch(/constraint|relation/);
  // Y no se ha llegado a escribir.
  expect(sentencias).not.toContain('UPDATE');
};

describe('editar una colaboración con las fechas al revés', () => {
  it('solo «Hasta», anterior al «Desde» guardado: 400 con mensaje, no el error de la base', async () => {
    const { error } = await editar({ hasta: '2026-09-15' });
    esUn400(error);
    expect(colab.vigente_hasta).toBeNull();
  });

  it('solo «Desde», posterior al «Hasta» guardado: 400', async () => {
    colab.vigente_hasta = '2026-12-31';
    const { error } = await editar({ desde: '2027-01-15' });
    esUn400(error);
    expect(colab.vigente_desde).toBe('2026-10-01');
  });

  it('las dos, al revés: 400', async () => {
    const { error } = await editar({ desde: '2026-11-01', hasta: '2026-10-31' });
    esUn400(error);
  });

  it('la fecha guardada puede venir como Date (según el driver): se compara igual', async () => {
    colab.vigente_desde = new Date('2026-10-01T00:00:00Z');
    const { error } = await editar({ hasta: '2026-09-15' });
    expect(error?.statusCode).toBe(400);
    expect(error?.code).toBe('FECHAS_AL_REVES');
  });

  it('fechas en orden: se guarda', async () => {
    const { error, cuerpo } = await editar({ hasta: '2026-12-31' });
    expect(error).toBeNull();
    expect(cuerpo.success).toBe(true);
    expect(colab.vigente_hasta).toBe('2026-12-31');
  });

  it('el mismo día de inicio y de fin vale (la tabla lo admite)', async () => {
    const { error } = await editar({ hasta: '2026-10-01' });
    expect(error).toBeNull();
  });

  it('vaciar «Hasta» (sigue en adelante) vale', async () => {
    colab.vigente_hasta = '2026-12-31';
    const { error } = await editar({ hasta: null });
    expect(error).toBeNull();
    expect(colab.vigente_hasta).toBeNull();
  });

  it('cambiar solo el porcentaje no mira las fechas', async () => {
    const { error } = await editar({ pct: 15 });
    expect(error).toBeNull();
    expect(colab.pct).toBe(15);
  });
});
