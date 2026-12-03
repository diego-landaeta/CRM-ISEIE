import { AppError } from './AppError.js';
import { POR_CLAVE } from '../../modules/permissions/catalogo.js';

/*
  LO QUE NO SE PUEDE HACER POR PERMISOS, DICHO CON SU NOMBRE (CRM#1341).

  Soporte ISEIE #7, #11 y #12: a Raquel le salía «solo el admin puede hacer
  descuento»; en otro caso no le salía el botón de borrar un duplicado y no
  sabía si era un fallo o un permiso. Cada vez acabó en un ticket.

  Desde aquí, todo 403 por permiso dice QUÉ permiso falta, con el nombre del
  catálogo (nunca su clave) y QUIÉN lo da:

    «Para borrar prospectos hace falta el permiso «Borrar prospectos». Lo da un
     admin en Configuración › Usuarios, en tu ficha.»

  La pantalla escribe la misma frase al deshabilitar un botón
  (`frontend/src/shared/lib/faltaPermiso.ts`): si cambia aquí, cambia allí.
  Mismo fichero en el CRM del 360 (diego-landaeta/CRM#1341, paridad).
*/

export const QUIEN_LO_DA = 'Lo da un admin en Configuración › Usuarios, en tu ficha.';

/** El nombre de un permiso para una persona: «Borrar prospectos». La clave si no está en el catálogo. */
export function nombreDelPermiso(clave) {
  return POR_CLAVE[clave]?.nombre || clave;
}

/** «Borrar prospectos» o «A» o «B» (si vale cualquiera de varios). */
function nombres(claves) {
  const n = [...new Set(claves.map(nombreDelPermiso))].map((x) => `«${x}»`);
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} o ${n[n.length - 1]}`;
}

/**
 * La frase entera. `para`: lo que se quería hacer, en infinitivo y en minúscula
 * («borrar este prospecto»). Sin él, «Para esto».
 */
export function textoFaltaPermiso(claves, { para = null } = {}) {
  const lista = (Array.isArray(claves) ? claves : [claves]).filter(Boolean);
  // Una clave que no está en el catálogo no se enseña: sería jerga.
  const conNombre = lista.filter((c) => POR_CLAVE[c]);
  if (!conNombre.length) return `No tienes permiso para ${para || 'esto'}. Si lo necesitas, pídeselo a un admin (Configuración › Usuarios).`;
  const cual = conNombre.length > 1 ? 'uno de estos permisos:' : 'el permiso';
  return `Para ${para || 'esto'} hace falta ${cual} ${nombres(conNombre)}. ${QUIEN_LO_DA}`;
}

/** El 403 con esa frase y, en `data.permisos`, cuáles faltan (clave y nombre). */
export function errorFaltaPermiso(claves, { para = null, code = 'FORBIDDEN' } = {}) {
  const lista = (Array.isArray(claves) ? claves : [claves]).filter(Boolean);
  return new AppError(textoFaltaPermiso(lista, { para }), 403, code, {
    permisos: lista.filter((c) => POR_CLAVE[c]).map((c) => ({ clave: c, nombre: nombreDelPermiso(c) })),
  });
}
