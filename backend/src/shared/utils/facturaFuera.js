import { query } from '../config/db.js';
import { AppError } from './AppError.js';

/**
 * EL CAMPUS QUE FACTURA FUERA DEL CRM (`projects.factura_fuera_crm`).
 *
 * Lleva sus facturas en otro programa: sus ventas y cobros se registran como los
 * de cualquiera, pero aquí no se emite ninguna factura (sería la segunda) ni sus
 * cobros esperan en la cola. Se pone en Facturas › Configuración, por campus.
 */

/** SQL: el campus de esa fila factura fuera. `alias` tiene que traer `project_id`. */
export const FACTURA_FUERA = (alias) => `EXISTS (SELECT 1 FROM projects pff
        WHERE pff.id = ${alias}.project_id AND pff.factura_fuera_crm)`;

/** SQL: la venta no lleva factura del CRM, por ella misma o por su campus. */
export const VENTA_SIN_FACTURA = (alias = 'c') =>
  `(COALESCE(${alias}.factura_no_requerida, false) OR ${FACTURA_FUERA(alias)})`;

/** Corta la emisión (409) si el campus factura fuera. Va antes de gastar número. */
export async function exigirFacturaEnElCrm(projectId, exec = query) {
  if (!projectId) return;
  const { rows } = await exec('SELECT nombre, factura_fuera_crm FROM projects WHERE id = $1', [projectId]);
  if (rows[0]?.factura_fuera_crm) {
    throw new AppError(
      `${rows[0].nombre} no factura desde el CRM: sus facturas se hacen en otro programa. `
      + 'Se cambia en Facturas › Configuración.', 409, 'CAMPUS_FACTURA_FUERA');
  }
}
