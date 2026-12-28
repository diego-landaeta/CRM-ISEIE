import { query } from '../../shared/config/db.js';
import { obtenerArchivo } from './admision.archivos.js';
import { guardarDocumento } from './admision.service.js';

/**
 * Los contratos que llegaron antes de ser un documento (28/12/2026): siguen como texto
 * en `datos_admision`. Los pasa a su archivo sin tocar el envío.
 * Lo usa scripts/contratos-de-admision.mjs. `projectId`: solo un campus.
 */
export async function sacarContratos({ aplicar = false, projectId = null } = {}) {
  const { rows } = await query(
    `SELECT id FROM matriculas
      WHERE contrato_key IS NULL AND datos_admision->>'contrato' LIKE 'data:%'
        AND ($1::int IS NULL OR project_id = $1)
      ORDER BY id`, [projectId]);
  const validos = [];
  const fallidos = [];
  for (const { id } of rows) {
    try {
      // De una en una: cada contrato puede pesar 10 MB en texto.
      const { rows: [m] } = await query(
        `SELECT id, project_id, datos_admision->>'contrato' AS contrato
           FROM matriculas WHERE id = $1 AND contrato_key IS NULL`, [id]);
      if (!m) continue;
      const archivo = await obtenerArchivo(m.contrato);
      if (aplicar) await guardarDocumento(m, 'contrato', archivo);
      validos.push(id);
    } catch (err) {
      fallidos.push({ id, motivo: err.isOperational ? err.message : `Fallo al guardarlo: ${err.message}` });
    }
  }
  return { encontrados: rows.length, validos, fallidos };
}
