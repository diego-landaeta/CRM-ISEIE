import { describe, it, expect, beforeAll, afterAll } from 'vitest';

// CRM#1572: la foto del día del seguimiento de WhatsApp, contra la base de verdad
// (la local desechable o la de la CI). Datos inventados con una marca propia, y
// se borran al terminar.
const { query } = await import('../src/shared/config/db.js');
const seg = await import('../src/modules/whatsapp/seguimiento.model.js');

const MARCA = `SEG${Date.now().toString(36).toUpperCase()}`;
const AHORA = new Date('2026-12-16T08:00:00Z');
const hace = (h) => new Date(AHORA.getTime() - h * 3600_000);
const ids = { leads: {}, chats: {} };

async function chat(clave, { status = 'nuevo', grupo = false, noEscribir = false, sinLead = false, mensajes = [] }) {
  const lead = sinLead ? null : (await query(
    `INSERT INTO leads (project_id, nombre, email, status, responsable_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [ids.project, `${clave} ${MARCA}`, `${clave}@${MARCA.toLowerCase()}.test`, status, ids.user])).rows[0].id;
  ids.leads[clave] = lead;
  const ultimo = mensajes.length ? mensajes[mensajes.length - 1][1] : 400;
  const c = (await query(
    `INSERT INTO wa_conversaciones (instancia, jid, telefono, lead_id, project_id, no_escribir, ultimo_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [`crm-u${ids.user}`, `${clave}${MARCA}@${grupo ? 'g.us' : 's.whatsapp.net'}`, '34600000000', lead, ids.project, noEscribir, hace(ultimo)])).rows[0].id;
  ids.chats[clave] = c;
  for (const [dir, h] of mensajes) {
    await query('INSERT INTO wa_mensajes (conversacion_id, direccion, tipo, ts) VALUES ($1, $2, $3, $4)',
      [c, dir === 'c' ? 'entrante' : 'saliente', 'texto', hace(h)]);
  }
  return c;
}

describe('seguimiento de WhatsApp: la foto del día', () => {
  beforeAll(async () => {
    ids.project = (await query(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
      [`${MARCA} Campus`, MARCA.toLowerCase(), `${MARCA}-key`])).rows[0].id;
    ids.user = (await query(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
      [`${MARCA} gestora`, `gestora@${MARCA.toLowerCase()}.test`])).rows[0].id;
    await query('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [ids.user, ids.project]);

    await chat('espera', { mensajes: [['y', 50], ['c', 6], ['c', 5]] });
    await chat('insistir', { mensajes: [['c', 120], ['y', 119], ['y', 60]] });
    await chat('reciente', { mensajes: [['c', 30], ['y', 20]] });
    await chat('cansado', { mensajes: [['c', 160], ['y', 150], ['y', 100], ['y', 60]] });
    await chat('alumna', { status: 'convertido', mensajes: [['c', 120], ['y', 60]] });
    // Lo que NO entra:
    await chat('nointeresa', { status: 'no_interesado', mensajes: [['c', 3]] });
    await chat('grupo', { grupo: true, mensajes: [['c', 3]] });
    await chat('vetado', { noEscribir: true, mensajes: [['c', 3]] });
    await chat('suelto', { sinLead: true, mensajes: [['c', 3]] });
    await chat('viejo', { mensajes: [['c', 24 * 10]] });
    // Diego, 23/12/2026: un compañero dado de alta como prospecto, por su móvil o su correo.
    await chat('companera', { mensajes: [['c', 3]] });
    await chat('companero', { mensajes: [['c', 3]] });
    await query("UPDATE users SET whatsapp_phone = '+34 699 111 222' WHERE id = $1", [ids.user]);
    await query("UPDATE leads SET telefono = '699111222' WHERE id = $1", [ids.leads.companera]);
    await query('UPDATE leads SET email = $2 WHERE id = $1', [ids.leads.companero, `GESTORA@${MARCA.toLowerCase()}.test`]);
  }, 60000);

  afterAll(async () => {
    for (const [sql, v] of [
      ['DELETE FROM wa_seguimiento WHERE user_id = $1', ids.user],
      ['DELETE FROM wa_mensajes WHERE conversacion_id IN (SELECT id FROM wa_conversaciones WHERE instancia = $1)', `crm-u${ids.user}`],
      ['DELETE FROM wa_conversaciones WHERE instancia = $1', `crm-u${ids.user}`],
      ['DELETE FROM leads WHERE project_id = $1', ids.project],
      ['DELETE FROM user_projects WHERE project_id = $1', ids.project],
      ['DELETE FROM users WHERE id = $1', ids.user],
      ['DELETE FROM projects WHERE id = $1', ids.project],
    ]) {
      try { await query(sql, [v]); } catch { /* sigue limpiando */ }
    }
  });

  it('solo mira chats con prospecto vivo, sin grupos, sin equipo, sin «no escribir» y de esta semana', async () => {
    const f = await seg.fotoDelDia(ids.user, { ahora: AHORA });
    expect(f).toEqual({ fecha: '2026-12-16', creada: true, filas: 5 });
    const { rows } = await query('SELECT conversacion_id FROM wa_seguimiento WHERE user_id = $1', [ids.user]);
    const dentro = rows.map((r) => r.conversacion_id).sort();
    expect(dentro).toEqual(['espera', 'insistir', 'reciente', 'cansado', 'alumna'].map((k) => ids.chats[k]).sort());
  });

  it('la segunda vez del día no rehace nada', async () => {
    expect(await seg.fotoDelDia(ids.user, { ahora: new Date(AHORA.getTime() + 3600_000) }))
      .toEqual({ fecha: '2026-12-16', creada: false, filas: null });
  });

  it('la lista: contestar arriba, luego volver a escribir; lo demás solo en el resumen', async () => {
    const l = await seg.lista(ids.user, '2026-12-16');
    expect(l.filas.map((r) => r.conversacion_id)).toEqual([ids.chats.espera, ids.chats.insistir]);
    expect(l.filas[0]).toMatchObject({ que_toca: 'contestar', ultimo_de: 'cliente', espera_horas: 6, lead_estado: 'nuevo' });
    expect(l.filas[1]).toMatchObject({ que_toca: 'volver_a_escribir', intentos: 2, primera_respuesta_min: 60 });
    expect(l.resumen).toMatchObject({
      contestar: 1, volver_a_escribir: 1, hechos: 0, esperando_respuesta: 2, dejar_descansar: 1, chats_semana: 5,
    });
  });

  it('«hecho» en cuanto el comercial escribe, y queda escrito al cerrar el día', async () => {
    const despues = new Date(Date.now() + 1000);
    await query('INSERT INTO wa_mensajes (conversacion_id, direccion, tipo, ts) VALUES ($1, $2, $3, $4)',
      [ids.chats.espera, 'saliente', 'texto', despues]);
    const l = await seg.lista(ids.user, '2026-12-16');
    expect(l.resumen.hechos).toBe(1);
    expect(l.filas[0].hecho_at).not.toBeNull();

    const r = await seg.cerrarDias({ ahora: new Date('2026-12-17T08:00:00Z') });
    expect(r.hechos).toBeGreaterThanOrEqual(1);
    const { rows } = await query('SELECT hecho_at FROM wa_seguimiento WHERE conversacion_id = $1', [ids.chats.espera]);
    expect(rows[0].hecho_at).not.toBeNull();
  });

  it('personas con chats: sale la gestora', async () => {
    expect(await seg.personasConChats({ ahora: AHORA })).toContain(ids.user);
  });
});
