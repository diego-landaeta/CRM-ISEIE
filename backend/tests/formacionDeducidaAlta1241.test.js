import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * #1241 (gemela de CRM#1625) contra la base de verdad (la local de docker-compose.dev.yml): un
 * prospecto que entra sin formación la recibe del nombre de su conjunto de Meta,
 * de la ficha por la que entró o de su primer WhatsApp, con su nota en el
 * historial; y la que viene no se pisa nunca.
 *
 * Todo cuelga de un campus de prueba con la marca F1241: al borrarlo al final se
 * va en cascada (prospectos, UTM, campañas, conjuntos y formaciones).
 *
 *   docker compose -f docker-compose.dev.yml up -d
 *   npm --prefix backend run db:preparar
 *   cd backend && npx vitest run tests/formacionDeducidaAlta1241.test.js
 */

const { query } = await import('../src/shared/config/db.js');
const leadService = await import('../src/modules/leads/lead.service.js');
const { rellenarFormaciones } = await import('../src/modules/leads/formacion-deducida.relleno.js');

const MARCA = `F1241${Date.now().toString(36)}`;
const m = MARCA.toLowerCase();
const BASE = String(Date.now());
const C = `${BASE}01`; const S = `${BASE}11`;
const TEL = `+34 6${BASE.slice(-8)}`;
const JID = `34${TEL.replace(/\D/g, '').slice(-9)}@s.whatsapp.net`;
const ids = {};
const uno = async (sql, p) => (await query(sql, p)).rows[0];
const productoDe = async (leadId) => (await uno(`SELECT producto_interes_id FROM leads WHERE id = $1`, [leadId])).producto_interes_id;
const notasDe = async (leadId) => (await query(
  `SELECT nota FROM lead_interactions WHERE lead_id = $1 AND nota LIKE '🎓 Formación deducida%'`, [leadId])).rows.map((r) => r.nota);

const alta = (extra) => leadService.createFromExternalWebhook(ids.P, {
  nombre: `${MARCA} Persona`, email: `${Math.random().toString(36).slice(2, 8)}@${m}.test`, ...extra,
});

beforeAll(async () => {
  ids.P = (await uno(
    `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} Campus`, `${m}-p`, `${MARCA}-key`])).id;
  const producto = async (nombre, url) => (await uno(
    `INSERT INTO products (project_id, nombre, url_info) VALUES ($1, $2, $3) RETURNING id`, [ids.P, nombre, url])).id;
  ids.ACNE = await producto(`Máster en Tratamiento del Acné ${MARCA}`, `https://${m}.test/masters/master-en-tratamiento-del-acne-${m}/`);
  ids.ESTETICA = await producto(`Curso de Estética ${MARCA}`, `https://${m}.test/cursos/curso-de-estetica-${m}/`);
  ids.OTRA = await producto(`Diplomado en Otra Cosa ${MARCA}`, null);
  await query(`INSERT INTO meta_campaigns (campaign_id, project_id, ad_account_id, nombre) VALUES ($1, $2, 'act_${BASE}', 'Ventas')`,
    [C, ids.P]);
  await query(`INSERT INTO meta_adsets (adset_id, campaign_id, project_id, nombre) VALUES ($1, $2, $3, $4)`,
    [S, C, ids.P, `EC - Maestría tratamiento del acné ${MARCA}`]);
}, 60000);

afterAll(async () => {
  try { await query(`DELETE FROM wa_conversaciones WHERE jid = $1`, [JID]); } catch { /* sigue */ }
  try { await query(`DELETE FROM projects WHERE id = $1`, [ids.P]); } catch { /* sigue */ }
});

describe('la formación de quien entra sin ella (#1241, gemela de CRM#1625)', () => {
  it('del nombre de su conjunto de Meta, sin el país; y lo apunta en su historial', async () => {
    const r = await alta({ custom_fields: { adset_id: S } });
    expect(await productoDe(r.lead_id)).toBe(ids.ACNE);
    expect(await notasDe(r.lead_id)).toEqual([`🎓 Formación deducida: #${ids.ACNE}, por el nombre de su conjunto de anuncios de Meta.`]);
  });

  it('la que viene no se pisa', async () => {
    const r = await alta({ custom_fields: { adset_id: S }, producto_interes_id: ids.OTRA });
    expect(await productoDe(r.lead_id)).toBe(ids.OTRA);
    expect(await notasDe(r.lead_id)).toEqual([]);
  });

  it('de la ficha por la que entró, aunque la web del país la llame de otra forma', async () => {
    const r = await alta({ landing_url: `https://cr.${m}.test/medicina/maestrias/maestria-en-tratamiento-del-acne-${m}/?utm_source=fb` });
    expect(await productoDe(r.lead_id)).toBe(ids.ACNE);
  });

  it('de su primer WhatsApp, también en un alta a mano', async () => {
    const { rows: [conv] } = await query(
      `INSERT INTO wa_conversaciones (instancia, jid, telefono, project_id) VALUES ('f1241', $1, $2, $3) RETURNING id`,
      [JID, TEL.replace(/\D/g, ''), ids.P]);
    await query(
      `INSERT INTO wa_mensajes (conversacion_id, direccion, texto, ts) VALUES ($1, 'entrante', $2, NOW())`,
      [conv.id, `Hola. Quiero información sobre: https://${m}.test/cursos/curso-de-estetica-${m}/?utm_medium=paid`]);
    const r = await leadService.createManualLead({ project_id: ids.P, nombre: `${MARCA} WhatsApp`, telefono: TEL, canal: 'whatsapp' });
    expect(await productoDe(r.lead_id)).toBe(ids.ESTETICA);
  });

  it('sin nada que lo diga, sigue sin indicar', async () => {
    const r = await alta({ notas: 'Hola, me interesa la maestría' });
    expect(await productoDe(r.lead_id)).toBeNull();
    expect(await notasDe(r.lead_id)).toEqual([]);
  });

  it('el relleno de los que ya estaban: sin --aplicar, cuenta y no escribe', async () => {
    const { rows: [l] } = await query(
      `INSERT INTO leads (project_id, nombre, landing_url) VALUES ($1, $2, $3) RETURNING id`,
      [ids.P, `${MARCA} Viejo`, `https://${m}.test/cursos/curso-de-estetica-${m}/`]);
    const contado = await rellenarFormaciones({ query: (s, p) => query(s, p) }, { campus: ids.P });
    expect(contado.cambios).toContainEqual({ leadId: l.id, projectId: ids.P, productId: ids.ESTETICA, regla: 'pagina' });
    expect(await productoDe(l.id)).toBeNull();
  });
});
