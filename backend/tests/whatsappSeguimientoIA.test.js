import { describe, it, expect, beforeAll, afterAll } from 'vitest';

// CRM#1572, segunda fase: lo que lee y guarda la tarea programada de Claude por
// el MCP, contra la base de verdad (la local desechable o la de la CI). Datos
// inventados con una marca propia, y se borran al terminar.
//
// Lo que se defiende:
//   · solo salen los chats que tocan hoy (contestar / volver a escribir), sin
//     evaluar, de los campus de quien pregunta y, si ve solo lo suyo, de su gente;
//   · los mensajes llegan en orden, con quién los escribió y sin pasar de la foto;
//   · guardar solo escribe los campos de la IA de filas suyas: las demás vuelven
//     en «fuera» con el porqué, y la base no se toca;
//   · lo guardado sale en la lista de la comercial.
const { query } = await import('../src/shared/config/db.js');
const seg = await import('../src/modules/whatsapp/seguimiento.model.js');
const ia = await import('../src/modules/whatsapp/seguimiento.ia.js');

const MARCA = `SIA${Date.now().toString(36).toUpperCase()}`;
const AHORA = new Date('2026-12-16T08:00:00Z');
const FECHA = '2026-12-16';
const hace = (h) => new Date(AHORA.getTime() - h * 3600_000);
const ids = { leads: {}, chats: {}, seg: {} };

async function chat(clave, proyecto, mensajes) {
  const lead = (await query(
    `INSERT INTO leads (project_id, nombre, email, status, responsable_id) VALUES ($1, $2, $3, 'nuevo', $4) RETURNING id`,
    [proyecto, `${clave} ${MARCA}`, `${clave}@${MARCA.toLowerCase()}.test`, ids.user])).rows[0].id;
  ids.leads[clave] = lead;
  const c = (await query(
    `INSERT INTO wa_conversaciones (instancia, jid, telefono, lead_id, project_id, ultimo_at)
     VALUES ($1, $2, '34600000000', $3, $4, $5) RETURNING id`,
    [`crm-u${ids.user}`, `${clave}${MARCA}@s.whatsapp.net`, lead, proyecto, hace(mensajes[mensajes.length - 1][1])])).rows[0].id;
  ids.chats[clave] = c;
  for (const [dir, h, texto, tipo = 'texto'] of mensajes) {
    await query('INSERT INTO wa_mensajes (conversacion_id, direccion, tipo, texto, ts) VALUES ($1, $2, $3, $4, $5)',
      [c, dir === 'c' ? 'entrante' : 'saliente', tipo, texto, hace(h)]);
  }
}

describe('seguimiento de WhatsApp con IA: lo que lee y guarda Claude', () => {
  beforeAll(async () => {
    const campus = async (n) => (await query(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
      [`${MARCA} ${n}`, `${MARCA.toLowerCase()}-${n}`, `${MARCA}-${n}`])).rows[0].id;
    ids.p1 = await campus('uno');
    ids.p2 = await campus('dos');
    ids.user = (await query(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
      [`${MARCA} gestora`, `gestora@${MARCA.toLowerCase()}.test`])).rows[0].id;
    await query('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2), ($1, $3)', [ids.user, ids.p1, ids.p2]);

    await chat('espera', ids.p1, [
      ['y', 50, 'Hola, te paso la información del máster'],
      ['c', 6, 'Me interesa pero es caro, ¿hay cuotas?'],
      ['c', 5, null, 'audio'],
    ]);
    await chat('insistir', ids.p1, [
      ['c', 120, 'Quiero información'],
      ['y', 119, 'x'.repeat(ia.MAX_TEXTO + 50)],
      ['y', 60, '¿Pudiste verlo?'],
    ]);
    await chat('reciente', ids.p1, [['c', 30, 'Gracias'], ['y', 20, 'A ti']]);
    await chat('otrocampus', ids.p2, [['y', 40, 'Hola'], ['c', 4, '¿Empieza en enero?']]);
    // Un mensaje de después de la foto no se le enseña a Claude.
    await chat('tarde', ids.p1, [['c', 3, 'Hola, ¿sigue abierta la matrícula?']]);
    await query('INSERT INTO wa_mensajes (conversacion_id, direccion, tipo, texto, ts) VALUES ($1, $2, $3, $4, $5)',
      [ids.chats.tarde, 'saliente', 'texto', 'Escrito después de la foto', new Date(AHORA.getTime() + 3600_000)]);

    await seg.fotoDelDia(ids.user, { ahora: AHORA });
    const { rows } = await query('SELECT id, conversacion_id FROM wa_seguimiento WHERE user_id = $1', [ids.user]);
    for (const [k, c] of Object.entries(ids.chats)) ids.seg[k] = rows.find((r) => r.conversacion_id === c)?.id;
  }, 60000);

  afterAll(async () => {
    for (const [sql, v] of [
      ['DELETE FROM wa_seguimiento WHERE user_id = $1', ids.user],
      ['DELETE FROM wa_mensajes WHERE conversacion_id IN (SELECT id FROM wa_conversaciones WHERE instancia = $1)', `crm-u${ids.user}`],
      ['DELETE FROM wa_conversaciones WHERE instancia = $1', `crm-u${ids.user}`],
      ['DELETE FROM leads WHERE project_id = ANY($1::int[])', [ids.p1, ids.p2]],
      ['DELETE FROM user_projects WHERE user_id = $1', ids.user],
      ['DELETE FROM users WHERE id = $1', ids.user],
      ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.p1, ids.p2]],
    ]) {
      try { await query(sql, [v]); } catch { /* sigue limpiando */ }
    }
  });

  it('solo lo que toca hoy, de sus campus, lo más urgente primero', async () => {
    const r = await ia.porEvaluar({ fecha: FECHA, projectIds: [ids.p1] });
    expect(r.chats.map((c) => c.seguimiento_id)).toEqual([ids.seg.espera, ids.seg.tarde, ids.seg.insistir]);
    expect(r.total).toBe(3);
    expect(r.chats.map((c) => c.que_toca)).toEqual(['contestar', 'contestar', 'volver_a_escribir']);
    // «reciente» espera respuesta del cliente: no sale. El del otro campus, tampoco.
    expect(r.chats.map((c) => c.seguimiento_id)).not.toContain(ids.seg.otrocampus);
    expect(ids.seg.reciente).toBeTruthy();
  });

  it('los mensajes, en orden, con quién escribió, y nada de después de la foto', async () => {
    const r = await ia.porEvaluar({ fecha: FECHA, projectIds: [ids.p1] });
    const espera = r.chats.find((c) => c.seguimiento_id === ids.seg.espera);
    expect(espera.mensajes.map((m) => m.de)).toEqual(['comercial', 'cliente', 'cliente']);
    expect(espera.mensajes[1].texto).toBe('Me interesa pero es caro, ¿hay cuotas?');
    expect(espera.mensajes[2].texto).toBe('[audio]');
    expect(espera.cifras.ultimo_en_escribir).toBe('cliente');
    expect(espera.lead_id).toBe(ids.leads.espera);

    const insistir = r.chats.find((c) => c.seguimiento_id === ids.seg.insistir);
    expect(insistir.mensajes[1].texto.length).toBe(ia.MAX_TEXTO + 1);
    expect(insistir.cifras.intentos_de_seguimiento).toBeGreaterThanOrEqual(1);

    const tarde = r.chats.find((c) => c.seguimiento_id === ids.seg.tarde);
    expect(tarde.mensajes.map((m) => m.texto)).toEqual(['Hola, ¿sigue abierta la matrícula?']);
  });

  it('quien ve solo lo suyo no ve los chats de otra persona', async () => {
    const r = await ia.porEvaluar({ fecha: FECHA, projectIds: [ids.p1], alcance: [ids.user + 999999] });
    expect(r.total).toBe(0);
    expect(r.chats).toEqual([]);
  });

  it('por páginas', async () => {
    const r = await ia.porEvaluar({ fecha: FECHA, projectIds: [ids.p1], pagina: 2, limite: 2 });
    expect(r.paginas).toBe(2);
    expect(r.chats.map((c) => c.seguimiento_id)).toEqual([ids.seg.insistir]);
  });

  it('guarda solo en filas suyas; lo demás vuelve en «fuera» y no se toca', async () => {
    const r = await ia.guardarEvaluaciones({
      projectIds: [ids.p1], fecha: FECHA,
      evaluaciones: [
        { seguimiento_id: ids.seg.espera, punto: 'Le interesa el máster; pregunta por pagar a plazos.', objecion: 'Precio', mensaje: 'Hola, sí: se puede pagar en cuotas. ¿Te cuento cómo?' },
        { seguimiento_id: ids.seg.otrocampus, punto: 'Pregunta la fecha de inicio.', mensaje: 'Empieza en enero.' },
        { seguimiento_id: ids.seg.insistir, punto: '   ', mensaje: 'Hola' },
      ],
    });
    expect(r.guardadas).toBe(1);
    expect(r.fuera).toEqual([
      { seguimiento_id: ids.seg.otrocampus, motivo: 'no está en la lista de hoy o no es de tus campus' },
      { seguimiento_id: ids.seg.insistir, motivo: 'faltan el punto o el mensaje' },
    ]);
    const { rows } = await query('SELECT id, ia_punto, ia_objecion, ia_mensaje, ia_evaluado_at FROM wa_seguimiento WHERE id = ANY($1::int[])',
      [[ids.seg.espera, ids.seg.otrocampus, ids.seg.insistir]]);
    const de = (id) => rows.find((x) => x.id === id);
    expect(de(ids.seg.espera).ia_objecion).toBe('Precio');
    expect(de(ids.seg.espera).ia_evaluado_at).toBeTruthy();
    expect(de(ids.seg.otrocampus).ia_evaluado_at).toBeNull();
    expect(de(ids.seg.insistir).ia_evaluado_at).toBeNull();
  });

  it('con alcance, tampoco guarda en filas de otra persona', async () => {
    const r = await ia.guardarEvaluaciones({
      projectIds: [ids.p1], fecha: FECHA, alcance: [ids.user + 999999],
      evaluaciones: [{ seguimiento_id: ids.seg.insistir, punto: 'Sin respuesta.', mensaje: 'Hola, ¿pudiste verlo?' }],
    });
    expect(r.guardadas).toBe(0);
  });

  it('ni en chats que hoy no salen en la lista ni en listas de otro día', async () => {
    const r = await ia.guardarEvaluaciones({
      projectIds: [ids.p1], fecha: FECHA,
      evaluaciones: [{ seguimiento_id: ids.seg.reciente, punto: 'Espera respuesta.', mensaje: 'Hola' }],
    });
    expect(r.guardadas).toBe(0);
    const otroDia = await ia.guardarEvaluaciones({
      projectIds: [ids.p1], fecha: '2026-12-17',
      evaluaciones: [{ seguimiento_id: ids.seg.insistir, punto: 'Sin respuesta.', mensaje: 'Hola' }],
    });
    expect(otroDia.guardadas).toBe(0);
    const { rows } = await query('SELECT ia_evaluado_at FROM wa_seguimiento WHERE id = ANY($1::int[])', [[ids.seg.reciente, ids.seg.insistir]]);
    expect(rows.every((x) => x.ia_evaluado_at === null)).toBe(true);
  });

  it('lo evaluado deja de salir (salvo que se pida) y aparece en la lista de la comercial', async () => {
    const r = await ia.porEvaluar({ fecha: FECHA, projectIds: [ids.p1] });
    expect(r.chats.map((c) => c.seguimiento_id)).not.toContain(ids.seg.espera);
    const todos = await ia.porEvaluar({ fecha: FECHA, projectIds: [ids.p1], tambienEvaluadas: true });
    expect(todos.chats.find((c) => c.seguimiento_id === ids.seg.espera).ya_evaluado).toBe(true);

    const lista = await seg.lista(ids.user, FECHA);
    const fila = lista.filas.find((f) => f.id === ids.seg.espera);
    expect(fila.ia_mensaje).toBe('Hola, sí: se puede pagar en cuotas. ¿Te cuento cómo?');
  });

  it('sin campus no se guarda nada', async () => {
    await expect(ia.guardarEvaluaciones({ projectIds: [], evaluaciones: [] })).rejects.toThrow(/campus/);
  });
});
