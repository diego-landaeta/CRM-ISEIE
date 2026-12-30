import { describe, it, expect, beforeAll, afterAll } from 'vitest';

// Diego, 23/12/2026: «llevar un control de quién ha pedido eso». Contra la base de
// verdad (la local desechable o la de la CI), con datos inventados que se borran.
const { query } = await import('../src/shared/config/db.js');
const { control } = await import('../src/modules/connectors/lectura-mensajes.js');

const M = `CTL${Date.now().toString(36)}`;
const ids = {};
const una = async (sql, v) => (await query(sql, v)).rows[0].id;
const hash = (x) => `${M}${x}`.toLowerCase().padEnd(64, '0').slice(0, 64);

describe('lectura de mensajes: quién lo ha pedido', () => {
  beforeAll(async () => {
    for (const e of ['a', 'b']) {
      ids[e] = await una('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${M} ${e}`, `${M}${e}`.slice(0, 20)]);
      ids[`p${e}`] = await una('INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id',
        [`${M} ${e}`, `${M}-${e}`.toLowerCase(), `${M}-${e}-key`, ids[e]]);
      ids[`u${e}`] = await una("INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id", [`${M} ${e}`, `${e}@${M.toLowerCase()}.test`]);
      await query('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [ids[`u${e}`], ids[`p${e}`]]);
      ids[`c${e}`] = await una(`INSERT INTO project_connectors (project_id, type, label, destination, alcance, issuer_id, created_by)
        VALUES ($1, 'mcp', $2, 'product', 'empresa', $3, $4) RETURNING id`, [ids[`p${e}`], `${M} ${e}`, ids[e], ids[`u${e}`]]);
      ids[`t${e}`] = await una('INSERT INTO mcp_tokens (user_id, nombre, token_hash, prefijo, connector_id) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [ids[`u${e}`], M, hash(e), 'crm_mcp_x', ids[`c${e}`]]);
    }
    for (const [h, ok] of [['seguimiento_por_evaluar', true], ['seguimiento_por_evaluar', false], ['guardar_evaluacion_seguimiento', true], ['buscar_leads', true]]) {
      await query('INSERT INTO mcp_auditoria (user_id, token_id, herramienta, ok, error) VALUES ($1, $2, $3, $4, $5)', [ids.ua, ids.ta, h, ok, ok ? null : 'no se pudo']);
    }
  }, 60000);

  afterAll(async () => {
    const us = [ids.ua, ids.ub]; const ps = [ids.pa, ids.pb];
    for (const [sql, v] of [
      ['DELETE FROM mcp_auditoria WHERE user_id = ANY($1::int[])', us],
      ['DELETE FROM mcp_tokens WHERE user_id = ANY($1::int[])', us],
      ['DELETE FROM project_connectors WHERE project_id = ANY($1::int[])', ps],
      ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', us],
      ['DELETE FROM users WHERE id = ANY($1::int[])', us],
      ['DELETE FROM projects WHERE id = ANY($1::int[])', ps],
      ['DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [ids.a, ids.b]],
    ]) {
      try { await query(sql, [v]); } catch { /* sigue limpiando */ }
    }
  });

  it('dice quién creó la URL y junta las lecturas del día, sin las demás consultas', async () => {
    const filas = await control({ id: ids.ua, role: 'admin' }, ids.a);
    const por = Object.fromEntries(filas.map((f) => [f.que, f]));
    expect(Object.keys(por).sort()).toEqual(['guardado', 'lectura', 'url']);
    expect(por.url.persona).toBe(`${M} a`);
    expect(por.lectura).toMatchObject({ persona: `${M} a`, veces: 2, fallos: 1, detalle: 'no se pudo' });
    expect(por.guardado).toMatchObject({ veces: 1, fallos: 0 });
  });

  it('cada empresa ve lo suyo, y la ajena se rechaza', async () => {
    expect((await control({ id: ids.ub, role: 'admin' }, ids.b)).map((f) => f.que)).toEqual(['url']);
    await expect(control({ id: ids.ub, role: 'admin' }, ids.a)).rejects.toMatchObject({ statusCode: 403, code: 'EMPRESA_AJENA' });
  });
});
