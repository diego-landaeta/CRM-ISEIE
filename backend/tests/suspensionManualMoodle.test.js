import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';

/**
 * Suspender a mano a un alumno en Moodle, contra la base local y con un Moodle SIMULADO
 * que se comporta como el plugin 1.18.1: solo reactiva las de motivo «impago» y no toca
 * las que ya estaban suspendidas.
 */
const moodle = vi.hoisted(() => ({ u: null, pedidas: [], fallo: null }));
vi.mock('../src/shared/services/moodle.client.js', async (original) => {
  const real = await original();
  return {
    ...real,
    alumnoDelCampus: async () => { if (moodle.caido) throw new real.MoodleError('caído', 'RED'); return moodle.u && { id: moodle.u.id, suspendido: moodle.u.suspendido }; },
    llamar: async (_c, funcion, p) => {
      moodle.pedidas.push(funcion === 'local_crm_suspender' ? `suspender:${p.suspender}` : `motivo:${p.motivo}`);
      const f = moodle.fallo?.(funcion, p, real);
      if (f) throw f;
      const { u } = moodle;
      if (funcion === 'local_crm_motivo_suspension') { u.motivo = p.motivo; return { estado: 'guardado' }; }
      if (p.suspender) {
        if (u.admin) return { estado: 'es_admin', motivo: '' };
        if (u.suspendido) return { estado: 'ya_suspendida', motivo: u.motivo };
        u.suspendido = true; u.motivo = p.motivo;
        return { estado: 'suspendida', motivo: p.motivo };
      }
      if (!u.suspendido) return { estado: 'no_estaba_suspendida', motivo: '' };
      if (u.motivo !== 'impago') return { estado: 'motivo_distinto', motivo: u.motivo };
      u.suspendido = false; u.motivo = '';
      return { estado: 'reactivada', motivo: '' };
    },
  };
});
vi.mock('../src/modules/tutores/tutor.campus.js', async (original) => ({
  ...(await original()), conexionDelCampus: async () => ({ url: 'https://campus.prueba.test', token: 'x' }),
}));

const { query } = await import('../src/shared/config/db.js');
const service = await import('../src/modules/moodle/moodle.suspension.service.js');
const ctrl = await import('../src/modules/moodle/moodle.suspension.controller.js');

const M = `smm${Date.now().toString(36)}`;
const uno = async (sql, p) => (await query(sql, p)).rows[0];
let pid; let ajeno; let lead; let gestora; let otra; let admin;
const linea = () => uno('SELECT estado, detalle, motivo FROM moodle_suspensiones_manuales WHERE lead_id = $1 ORDER BY id DESC LIMIT 1', [lead.id]);
const suspender = () => service.suspender({ lead, projectId: pid, motivo: 'Lo pide el alumno', userId: null });
const reactivar = () => service.reactivar({ lead, projectId: pid, userId: null });
async function llamar(fn, user, params, body = {}) {
  let out = null; let error = null;
  await fn({ user, params, body, query: {} }, { json(b) { out = b; } }, (e) => { error = e; });
  return { error, data: out?.data };
}

beforeAll(async () => {
  const campus = async (k) => (await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id', [`${M} ${k}`, `${M}-${k}`, `${M}-${k}`])).id;
  pid = await campus('a'); ajeno = await campus('b');
  await query("INSERT INTO project_integrations (project_id, provider, encrypted_value, active, config_public) VALUES ($1, 'moodle', 'x', true, '{\"url\":\"https://campus.prueba.test\"}')", [pid]);
  const persona = async (k, role, p) => {
    const { id } = await uno("INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id", [`${M} ${k}`, `${k}.${M}@prueba.test`, role]);
    await query('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [id, p]);
    return { userId: id, role, roles: [role] };
  };
  gestora = await persona('gestora', 'gestor', pid); otra = await persona('otra', 'gestor', pid); admin = await persona('admin', 'admin', ajeno);
});
beforeEach(async () => {
  Object.assign(moodle, { u: { id: 77, suspendido: false, motivo: '' }, pedidas: [], fallo: null, caido: false });
  lead = await uno('INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id, project_id, email, responsable_id',
    [pid, `${M} alumno`, `${Math.random().toString(36).slice(2)}@prueba.test`, gestora.userId]);
  await service.guardarAjuste(pid, true, null);
});

describe('suspender', () => {
  it('apagado en el campus: no habla con Moodle', async () => {
    await service.guardarAjuste(pid, false, null);
    await expect(suspender()).rejects.toMatchObject({ code: 'SUSPENSION_APAGADA' });
    expect(moodle.pedidas).toEqual([]);
  });
  it('suspende la cuenta y consta con su motivo', async () => {
    expect(await suspender()).toEqual({ estado: 'suspendida' });
    expect(moodle.u).toMatchObject({ suspendido: true, motivo: 'otro' });
    expect(await linea()).toMatchObject({ estado: 'activa', motivo: 'Lo pide el alumno' });
    expect((await service.delAlumno(lead))[0]).toMatchObject({ projectId: pid, encendido: true, suspension: { motivo: 'Lo pide el alumno' } });
  });
  it('una que ya estaba suspendida no se la apropia', async () => {
    moodle.u = { id: 77, suspendido: true, motivo: 'impago' };
    await expect(suspender()).rejects.toMatchObject({ code: 'YA_SUSPENDIDA' });
    expect(moodle.pedidas).toEqual([]);
    expect(await linea()).toBeUndefined();
  });
  it('cuenta de administración, o plugin antiguo: no se suspende y lo dice', async () => {
    moodle.u.admin = true;
    await expect(suspender()).rejects.toMatchObject({ code: 'NO_SUSPENDIDA' });
    moodle.u.admin = false;
    moodle.fallo = (_f, _p, real) => new real.MoodleError('no existe', 'SIN_FUNCION');
    await expect(suspender()).rejects.toMatchObject({ code: 'PLUGIN_ANTIGUO' });
    expect((await linea()).estado).toBe('fallida');
  });
  it('no contesta pero entró: consta como suspendida', async () => {
    moodle.fallo = () => { moodle.u.suspendido = true; moodle.u.motivo = 'otro'; return new Error('timeout'); };
    expect(await suspender()).toEqual({ estado: 'suspendida' });
    expect((await linea()).estado).toBe('activa');
  });
  it('no contesta y no se puede comprobar: sin confirmar, y se podrá reactivar', async () => {
    moodle.fallo = () => { moodle.caido = true; return new Error('timeout'); };
    await expect(suspender()).rejects.toMatchObject({ code: 'SIN_CONFIRMAR' });
    expect(await linea()).toMatchObject({ estado: 'activa', detalle: 'Moodle no contestó: sin confirmar' });
  });
});

describe('reactivar', () => {
  it('la que se suspendió desde aquí, aunque se haya apagado el campus', async () => {
    await suspender();
    await service.guardarAjuste(pid, false, null);
    expect(await reactivar()).toEqual({ estado: 'reactivada' });
    expect(moodle.u).toMatchObject({ suspendido: false, motivo: '' });
    expect((await linea()).estado).toBe('reactivada');
  });
  it('si en Moodle le pusieron «impago», no la toca', async () => {
    await suspender();
    moodle.u.motivo = 'impago'; moodle.pedidas = [];
    await expect(reactivar()).rejects.toMatchObject({ code: 'MOTIVO_DISTINTO' });
    expect(moodle.u).toMatchObject({ suspendido: true, motivo: 'impago' });
    expect((await linea()).estado).toBe('a_mano');
  });
  it('si falla a medias, no se queda con el motivo «impago»', async () => {
    await suspender();
    moodle.fallo = (f, p) => (f === 'local_crm_suspender' && !p.suspender ? new Error('timeout') : null);
    await expect(reactivar()).rejects.toMatchObject({ code: 'MOODLE' });
    expect(moodle.u).toMatchObject({ suspendido: true, motivo: 'otro' });
    expect((await linea()).estado).toBe('activa');
  });
  it('sin suspensión hecha desde aquí, no hay nada que reactivar', async () => {
    moodle.u = { id: 77, suspendido: true, motivo: 'impago' };
    await expect(reactivar()).rejects.toMatchObject({ statusCode: 404 });
    expect(moodle.pedidas).toEqual([]);
  });
});

describe('quién puede', () => {
  const cuerpo = () => ({ project_id: pid, motivo: 'Lo pide el alumno' });
  it('ni otra gestora ni un admin de otro campus; y hace falta un motivo', async () => {
    const params = { leadId: String(lead.id) };
    expect((await llamar(ctrl.suspender, otra, params, cuerpo())).error).toMatchObject({ statusCode: 403 });
    expect((await llamar(ctrl.suspender, admin, params, cuerpo())).error).toMatchObject({ statusCode: 404 });
    expect((await llamar(ctrl.suspender, gestora, params, { project_id: pid, motivo: '  ' })).error).toMatchObject({ statusCode: 400 });
    expect(moodle.pedidas).toEqual([]);
  });
  it('queda en la ficha del alumno', async () => {
    const { error, data } = await llamar(ctrl.suspender, gestora, { leadId: String(lead.id) }, cuerpo());
    expect(error).toBeNull();
    expect(data).toEqual({ estado: 'suspendida' });
    const { rows } = await query("SELECT nota FROM lead_interactions WHERE lead_id = $1 AND nota LIKE 'Cuenta suspendida%'", [lead.id]);
    expect(rows).toHaveLength(1);
  });
});
