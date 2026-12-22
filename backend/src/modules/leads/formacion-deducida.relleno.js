/**
 * Rellenar la formación de los prospectos que ya estaban sin ella (#1241, gemela de CRM#1625).
 *
 * Lo llama `scripts/rellenar-formacion.mjs`. Las reglas son las del alta
 * (`formacion-deducida.js`), en el mismo orden: asociación del anuncio de Meta,
 * nombre del conjunto (o de la campaña), ficha de la web y primer WhatsApp o
 * notas. Aquí solo se juntan los datos de cada prospecto y se cuentan.
 *
 * Qué toca: SOLO `leads.producto_interes_id` de los que no tienen, y una nota en
 * su historial («🎓 Formación deducida (relleno): #id, por …»). Uno con formación
 * no se toca, así que se puede pasar las veces que haga falta.
 */
import { formacionDeLaPublicidad } from './origen-meta.js';
import {
  catalogoDelCampus, deducirDeLosDatos, primerosMensajes, notaDeLaFormacion,
} from './formacion-deducida.js';

/**
 * @param db       cliente de `pg` (con `.query`); con `aplicar`, UN cliente, no el
 *                 pool: la transacción tiene que ir por una sola conexión
 * @param opciones { aplicar = false, campus = null, dias = 30 (0 = todos) }
 * @returns { revisados, cambios: [{ leadId, projectId, productId, regla }], porRegla, porCampus, aplicado }
 */
export async function rellenarFormaciones(db, { aplicar = false, campus = null, dias = 30 } = {}) {
  const q = (sql, params) => db.query(sql, params);
  const { rows: leads } = await q(
    `SELECT l.id, l.project_id, l.landing_url, l.notas, l.telefono,
            u.landing_url AS landing_origen, u.meta_adset_id, u.meta_campaign_id,
            s.nombre AS conjunto, c.nombre AS campana
       FROM leads l
       LEFT JOIN lead_utms u ON u.lead_id = l.id
       LEFT JOIN meta_adsets s ON s.adset_id = u.meta_adset_id AND s.project_id = l.project_id
       LEFT JOIN meta_campaigns c ON c.campaign_id = u.meta_campaign_id AND c.project_id = l.project_id
      WHERE l.producto_interes_id IS NULL AND l.deleted_at IS NULL
        AND ($1::int IS NULL OR l.project_id = $1::int)
        AND ($2::int = 0 OR l.created_at > NOW() - make_interval(days => $2::int))
      ORDER BY l.project_id, l.id`,
    [campus, dias]
  );

  const resumen = { revisados: leads.length, cambios: [], porRegla: {}, porCampus: {}, aplicado: false };
  const catalogos = new Map();
  for (const l of leads) {
    const projectId = Number(l.project_id);
    if (!catalogos.has(projectId)) catalogos.set(projectId, await catalogoDelCampus(projectId, { q }));
    const catalogo = catalogos.get(projectId);

    let r = null;
    if (l.meta_adset_id || l.meta_campaign_id) {
      const id = await formacionDeLaPublicidad(projectId, { meta_adset_id: l.meta_adset_id, meta_campaign_id: l.meta_campaign_id }, { q });
      if (id) r = { productId: Number(id), regla: 'asociacion' };
    }
    if (!r && catalogo.length) {
      r = deducirDeLosDatos({
        conjunto: l.conjunto, campana: l.campana,
        landingUrl: [l.landing_url, l.landing_origen], textos: [],
      }, catalogo);
      if (!r) {
        const mensajes = await primerosMensajes(projectId, { leadId: l.id, telefono: l.telefono, q });
        r = deducirDeLosDatos({ textos: [...mensajes, l.notas] }, catalogo);
      }
    }
    if (!r) continue;
    resumen.cambios.push({ leadId: Number(l.id), projectId, productId: r.productId, regla: r.regla });
    resumen.porRegla[r.regla] = (resumen.porRegla[r.regla] || 0) + 1;
    resumen.porCampus[projectId] = (resumen.porCampus[projectId] || 0) + 1;
  }

  if (aplicar && resumen.cambios.length) {
    await q('BEGIN');
    try {
      for (const c of resumen.cambios) {
        const { rowCount } = await q(
          `UPDATE leads SET producto_interes_id = $2, updated_at = NOW()
            WHERE id = $1 AND producto_interes_id IS NULL`,
          [c.leadId, c.productId]
        );
        if (rowCount) {
          await q(
            `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha) VALUES ($1, 'nota', $2, NULL, NOW())`,
            [c.leadId, notaDeLaFormacion(c.regla, c.productId, { relleno: true })]
          );
        }
      }
      await q('COMMIT');
      resumen.aplicado = true;
    } catch (err) {
      await q('ROLLBACK');
      throw err;
    }
  }
  return resumen;
}
