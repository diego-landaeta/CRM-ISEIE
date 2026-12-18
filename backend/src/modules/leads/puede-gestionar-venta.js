import { alcanceComercial, dentroDelAlcance } from '../../shared/utils/roles.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import { textoFaltaPermiso } from '../../shared/utils/faltaPermiso.js';

/*
  ¿PUEDE GESTIONAR LA VENTA DE ESTE LEAD quien pide la ficha? (dar de baja,
  registrar pago, fraccionar...)

  Mismo fallo que CRM#1220 (ver puede-eliminar.js), esta vez en «editar venta»:
  ClientDetailPage y LeadDetailPage decidían `canManage` por su cuenta
  (admin/superadmin por ROL, o si no, solo si el responsable era ella), sin
  conocer el equipo. Raquel, líder de equipo, no podía gestionar las ventas de
  las gestoras de su propio equipo (p.ej. Malena) aunque el backend
  (`alcanceComercial`) ya las incluye en su alcance — `conversion.acceso.js`
  ya usa esta misma regla para el PATCH de la venta.

  Se decide aquí, UNA vez, y se pega al lead como `puede_gestionar_venta` /
  `motivo_no_gestionar_venta`, para que la pantalla no necesite recalcularlo.
  Mismo fichero en el CRM del 360 (paridad, pendiente de aplicar igual).
*/
export const MOTIVO_SIN_PERMISO = textoFaltaPermiso('conversions.edit', { para: 'editar ventas' });
export const MOTIVO_DE_OTRA = 'Es una venta de otra gestora: la gestiona ella o un admin de su campus. Si hay que cambiar algo, pídeselo.';

export async function marcarPuedeGestionarVenta(req, lead) {
  if (!lead) return lead;
  if (!(await tienePermiso(req, 'conversions.edit'))) {
    lead.puede_gestionar_venta = false;
    lead.motivo_no_gestionar_venta = MOTIVO_SIN_PERMISO;
    return lead;
  }
  const alcance = await alcanceComercial(req.user);
  const puede = dentroDelAlcance(alcance, lead.responsable_id);
  lead.puede_gestionar_venta = puede;
  if (!puede) lead.motivo_no_gestionar_venta = MOTIVO_DE_OTRA;
  return lead;
}