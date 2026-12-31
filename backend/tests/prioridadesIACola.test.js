import { describe, it, expect, beforeAll, afterAll } from 'vitest';

// Diego, 29/12/2026: en la Cola del día salen las prioridades según la IA. Contra
// la base de verdad (la local desechable o la de la CI), con datos inventados.
const { query } = await import('../src/shared/config/db.js');
const ia = await import('../src/modules/proceso/prioridad-ia.js');
const { colaDelDia } = await import('../src/modules/proceso/proceso.model.js');

const MARCA = `PIA${Date.now().toString(36).toUpperCase()}`;
const ids = {};
const q1 = async (sql, p) => (await query(sql, p)).rows[0];

async function prospecto(clave, campus, gestora) {
  const { id } = await q1(`INSERT INTO leads (project_id, nombre, email, status, responsable_id) VALUES ($1, $2, $3, 'nuevo', $4) RETURNING id`,
    [campus, `${clave} ${MARCA}`, `${clave}@${MARCA.toLowerCase()}.test`, gestora]);
  await query(`DELETE FROM lead_steps WHERE lead_id = $1`, [id]);
  await query(`INSERT INTO lead_steps (lead_id, project_id, step_id, clave, orden, fecha_prevista, estado) VALUES ($1, $2, $3, 'paso-uno', 1, CURRENT_DATE, 'pendiente')`, [id, campus, ids[`s${campus}`]]);
  return id;
}

describe('prioridades de la cola según la IA', () => {
  beforeAll(async () => {
    for (const n of ['c1', 'c2']) {
      ids[n] = (await q1('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id', [`${MARCA} ${n}`, `${MARCA.toLowerCase()}-${n}`, `${MARCA}-${n}`])).id;
      await query('DELETE FROM commercial_steps WHERE project_id = $1', [ids[n]]);
      ids[`s${ids[n]}`] = (await q1(`INSERT INTO commercial_steps (project_id, clave, nombre, orden, dia_desde) VALUES ($1, 'paso-uno', 'Paso uno', 1, 0) RETURNING id`, [ids[n]])).id;
    }
    for (const n of ['g1', 'g2']) {
      ids[n] = (await q1(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`, [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`])).id;
    }
    ids.a = await prospecto('a', ids.c1, ids.g1);
    ids.b = await prospecto('b', ids.c1, ids.g1);
    ids.c = await prospecto('c', ids.c1, ids.g2);
    ids.ajeno = await prospecto('ajeno', ids.c2, ids.g1);
    await query(`INSERT INTO lead_interactions (lead_id, tipo, nota, created_by) VALUES ($1, 'nota', 'Pide cuotas. Su correo es x@y.com y su móvil +34 600 111 222', $2)`, [ids.a, ids.g1]);
  }, 60000);
  afterAll(async () => {
    const c = [ids.c1, ids.c2];
    await query('DELETE FROM leads WHERE project_id = ANY($1::int[])', [c]);
    await query('DELETE FROM commercial_steps WHERE project_id = ANY($1::int[])', [c]);
    await query('DELETE FROM projects WHERE id = ANY($1::int[])', [c]);
    await query('DELETE FROM users WHERE id = ANY($1::int[])', [[ids.g1, ids.g2]]);
  });

  it('da los de la cola de sus campus, con sus notas y sin datos de contacto', async () => {
    const r = await ia.porPriorizar({ projectIds: [ids.c1] });
    expect(r.prospectos.map((p) => p.lead_id).sort()).toEqual([ids.a, ids.b, ids.c].sort());
    const a = r.prospectos.find((p) => p.lead_id === ids.a);
    expect(a.ultimas_notas[0].nota).toBe('Pide cuotas. Su correo es [correo] y su móvil [teléfono]');
    expect(a.espera_respuesta_por_whatsapp).toBe(false);
  });
  it('quien solo ve a su gente, solo a su gente; sin campus, nada', async () => {
    expect((await ia.porPriorizar({ projectIds: [ids.c1], alcance: [ids.g2] })).prospectos.map((p) => p.lead_id)).toEqual([ids.c]);
    expect((await ia.porPriorizar({ projectIds: [ids.c1], alcance: [] })).total).toBe(0);
    expect((await ia.porPriorizar({ projectIds: [] })).total).toBe(0);
  });
  it('guarda, sale en ese orden en la cola de cada gestora, y lo ajeno vuelve en «fuera»', async () => {
    const r = await ia.guardarPrioridades({
      projectIds: [ids.c1], userId: ids.g2,
      prioridades: [
        { lead_id: ids.a, nivel: 'media', puesto: 2, motivo: 'Pide cuotas' },
        { lead_id: ids.b, nivel: 'alta', puesto: 1, motivo: 'Acaba de entrar', que_hacer: 'Llamar' },
        { lead_id: ids.ajeno, nivel: 'alta', puesto: 1, motivo: 'De otro campus' },
      ],
    });
    expect(r).toMatchObject({ guardadas: 2, fuera: [{ lead_id: ids.ajeno }] });
    const { filas, total } = await colaDelDia({ projectIds: [ids.c1], asesoraId: ids.g1, prioridadIA: true });
    expect(total).toBe(2);
    expect(filas.map((f) => [f.lead_id, f.ia_nivel, f.ia_que_hacer])).toEqual([[ids.b, 'alta', 'Llamar'], [ids.a, 'media', null]]);
    // La cola de siempre no pierde a nadie.
    expect((await colaDelDia({ projectIds: [ids.c1] })).total).toBe(3);
  });
  it('una gestora fuera de su alcance no se guarda', async () => {
    const r = await ia.guardarPrioridades({ projectIds: [ids.c1], alcance: [ids.g2], prioridades: [{ lead_id: ids.a, nivel: 'alta', puesto: 1, motivo: 'No es suya' }] });
    expect(r.guardadas).toBe(0);
  });
  it('si cambia de gestora o el orden es viejo, deja de salir; y una vuelta nueva retira la anterior', async () => {
    await query('UPDATE leads SET responsable_id = $2 WHERE id = $1', [ids.b, ids.g2]);
    expect((await colaDelDia({ projectIds: [ids.c1], prioridadIA: true })).filas.map((f) => f.lead_id)).toEqual([ids.a]);
    await query('UPDATE leads SET responsable_id = $2 WHERE id = $1', [ids.b, ids.g1]);
    await query('UPDATE lead_prioridad_ia SET fecha = CURRENT_DATE - 4 WHERE lead_id = $1', [ids.a]);
    expect((await colaDelDia({ projectIds: [ids.c1], prioridadIA: true })).filas.map((f) => f.lead_id)).toEqual([ids.b]);
    await ia.guardarPrioridades({ projectIds: [ids.c1], prioridades: [{ lead_id: ids.b, nivel: 'alta', puesto: 1, motivo: 'Otra vuelta' }] });
    expect((await query('SELECT lead_id FROM lead_prioridad_ia WHERE lead_id = ANY($1::int[])', [[ids.a, ids.b]])).rows).toEqual([{ lead_id: ids.b }]);
  });
  it('candidatos: primero quien espera respuesta, luego lo recién entrado, con un máximo por gestora', () => {
    const f = (lead_id, responsable_id, dias, espera = false) => ({ lead_id, responsable_id, dias_desde_entrada: dias, contactos: 0, espera_respuesta: espera });
    const r = ia.candidatosDeCadaGestora([f(1, 9, 5), f(2, 9, 1), f(3, 9, 30, true), f(4, 7, 2), f(5, null, 0)], 2);
    expect(r.map((x) => x.lead_id)).toEqual([4, 3, 2]);
  });
});
