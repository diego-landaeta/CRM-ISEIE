import { query } from '../../shared/config/db.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import { alcanceComercial, dentroDelAlcance } from '../../shared/utils/roles.js';
import { textoFaltaPermiso } from '../../shared/utils/faltaPermiso.js';

/*
  ¿Puede eliminar ESTE prospecto quien pide la lista? (CRM#1220)

  Raquel, líder de equipo con `leads.delete`, no veía «Eliminar» en los
  prospectos de las gestoras de su equipo (el 22553, de Christine). La pantalla
  lo decidía por su cuenta: admin o superadmin por ROL, y si no, solo si el
  responsable era ella. No conoce el equipo, así que nunca acertaba.

  Lo decide el servidor, con la MISMA regla que `softDelete`:
    · sin `leads.delete`, ninguno;
    · con `leads.delete_cualquiera`, todos;
    · si no, los de su alcance (`alcanceComercial`: los suyos y, si lleva un
      equipo, los de su equipo; null = todo su campus) que no tengan venta.
  Y la pantalla pinta el botón con `puede_eliminar`. Si un día cambia la regla
  del borrado, cambia aquí también (lo vigila la prueba de este fichero).
  Mismo fichero en el CRM del 360 (diego-landaeta/CRM#1220, paridad).
*/
/*
  Y POR QUÉ NO (CRM#1341). Con `puede_eliminar: false`, `motivo_no_eliminar`
  dice qué falta, para que la pantalla enseñe «Eliminar» deshabilitado con su
  explicación en vez de esconderlo (Soporte ISEIE: «no sé si es un fallo o un
  permiso»). Con el nombre del permiso del catálogo y quién lo da.
*/
export const MOTIVO_SIN_PERMISO = textoFaltaPermiso('leads.delete', { para: 'borrar prospectos' });
export const MOTIVO_DE_OTRA = `Es de otra gestora. ${textoFaltaPermiso('leads.delete_cualquiera', { para: 'borrar los prospectos de otras gestoras' })}`;
export const MOTIVO_CON_VENTA = `Tiene una venta. ${textoFaltaPermiso('leads.delete_cualquiera', { para: 'borrar un prospecto con venta' })}`;

export async function marcarPuedeEliminar(req, leads) {
  if (!Array.isArray(leads) || !leads.length) return leads;
  const marcar = (regla) => {
    for (const l of leads) {
      const motivo = regla(l);
      l.puede_eliminar = motivo === null;
      if (motivo) l.motivo_no_eliminar = motivo;
    }
    return leads;
  };
  if (!(await tienePermiso(req, 'leads.delete'))) return marcar(() => MOTIVO_SIN_PERMISO);
  if (await tienePermiso(req, 'leads.delete_cualquiera')) return marcar(() => null);

  const alcance = await alcanceComercial(req.user);
  const ids = leads.map((l) => Number(l.id)).filter(Number.isFinite);
  const { rows } = await query(
    'SELECT DISTINCT lead_id FROM conversions WHERE lead_id = ANY($1::int[])', [ids]);
  const conVenta = new Set(rows.map((r) => Number(r.lead_id)));
  return marcar((l) => {
    if (!dentroDelAlcance(alcance, l.responsable_id)) return MOTIVO_DE_OTRA;
    if (conVenta.has(Number(l.id))) return MOTIVO_CON_VENTA;
    return null;
  });
}
