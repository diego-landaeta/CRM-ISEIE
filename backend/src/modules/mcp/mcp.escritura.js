/**
 * Lo que Claude puede CAMBIAR en los prospectos (CRM-ISEIE#1238 / CRM#1622).
 *
 * El MCP nació de solo lectura y sigue siéndolo para casi todos. Estas cuatro
 * herramientas solo existen para quien tiene el permiso «Cambiar prospectos
 * desde Claude» (`mcp.escribir_prospectos`), que no trae ningún rol de serie: se
 * le da a mano a quien lo necesite. Pedido por dirección el 18/12/2026: sin
 * ellas, el rescate de la cola, los leads sin formación y los duplicados se
 * quedaban a mano.
 *
 * Cada una, además, exige el permiso de la pantalla que hace lo mismo (no se
 * puede hacer desde Claude lo que no se puede hacer en el CRM) y pasa por las
 * MISMAS funciones del servicio que usa la pantalla, con sus comprobaciones.
 * Todo queda en la auditoría del MCP y, en la ficha, con una nota que dice que
 * se hizo desde Claude y quién.
 *
 * Lo que NO hacen: crear ni borrar prospectos, tocar datos de contacto,
 * ventas, facturas ni nada fuera de sus campus y de su alcance.
 */
import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { acotarProyectos } from './mcp.acceso.js';

/**
 * De quién puede tocar prospectos: null = de todo su campus; una lista = solo
 * de esas personas (ella, o ella y su equipo). La misma regla que `personaDentro`.
 */
const alcanceDelAmbito = (ambito) => (Array.isArray(ambito?.alcance)
  ? ambito.alcance.map(Number)
  : (ambito?.soloLoSuyo ? [Number(ambito.userId)] : null));

export const PERMISO_ESCRITURA = 'mcp.escribir_prospectos';

export const INSTRUCCIONES_ESCRITURA = 'Además puedes CAMBIAR prospectos con «cambiar_formacion_prospecto», «mover_paso_prospecto», '
  + '«reasignar_prospecto» y «unir_prospectos_duplicados». Cada cambio queda en la ficha a tu nombre y en la auditoría. '
  + 'Antes de cambiar nada, consulta el prospecto con «ver_prospecto» y cambia solo lo que la persona te haya pedido o lo que '
  + 'esté claro por los datos; si dudas, pregunta. No los uses en bloque sin que te lo pidan.';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');
const motivo = z.string().trim().min(3).max(300);

/** Los permisos de esta persona, leídos de la base en esta petición. */
async function mapaDe(userId) {
  const { explicarPermisos } = await import('../permissions/permissions.service.js');
  return (await explicarPermisos(userId))?.mapa || {};
}

/** Si esta persona puede usar las herramientas que escriben. */
export const puedeEscribirProspectos = (userId) => tienePermisoMcp(userId, PERMISO_ESCRITURA);

/** Un permiso del MCP, leído de la base en esta petición. */
export async function tienePermisoMcp(userId, clave) {
  return (await mapaDe(userId))[clave] === true;
}

/** Además del permiso del MCP, el de la pantalla que hace lo mismo. */
export async function exigirPermiso(ambito, clave, nombre) {
  if ((await mapaDe(ambito.userId))[clave] !== true) {
    throw new AppError(`Para esto hace falta el permiso «${nombre}» (${clave}) también en el CRM, y no lo tienes.`, 403, 'MCP_SIN_PERMISO');
  }
}

/**
 * El prospecto, si es de sus campus y de su alcance. Si no, un «no» claro: no
 * se dice si existe (un número de otro campus no tiene por qué saberse).
 */
export async function prospectoDeSuAlcance(ambito, id) {
  const { rows } = await query(
    `SELECT id, project_id, responsable_id, nombre, producto_interes_id
       FROM leads WHERE id = $1 AND deleted_at IS NULL`, [id]);
  const lead = rows[0];
  const campus = acotarProyectos(ambito, {});
  const alcance = alcanceDelAmbito(ambito);
  if (!lead || !campus.includes(Number(lead.project_id))
      || (alcance && !alcance.includes(Number(lead.responsable_id)))) {
    throw new AppError(`El prospecto ${id} no existe o no es de tus campus ni de tu alcance.`, 404, 'MCP_PROSPECTO_FUERA');
  }
  return lead;
}

/** Una nota en la ficha: qué se cambió, desde Claude y a petición de quién. */
export async function anotar(leadId, userId, texto) {
  await query(
    `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha) VALUES ($1, 'nota', $2, $3, NOW())`,
    [leadId, `🤖 Desde Claude (MCP): ${texto}`, userId]);
}

export async function cambiarFormacion(ambito, { prospecto_id, formacion_id, motivo: porque }) {
  await exigirPermiso(ambito, 'leads.edit', 'Editar prospectos');
  const lead = await prospectoDeSuAlcance(ambito, prospecto_id);
  const { rows: [prod] } = await query(
    `SELECT id, nombre FROM products WHERE id = $1 AND project_id = $2`, [formacion_id, lead.project_id]);
  if (!prod) {
    throw new AppError(`La formación ${formacion_id} no es del campus de este prospecto. Búscala con «listar_formaciones» y ese proyecto_id.`, 400, 'MCP_FORMACION_DE_OTRO_CAMPUS');
  }
  if (Number(lead.producto_interes_id) === Number(prod.id)) {
    return { prospecto_id, sin_cambios: true, formacion: prod.nombre };
  }
  const { updateLead } = await import('../leads/lead.service.js');
  await updateLead(prospecto_id, { producto_interes_id: prod.id }, { userId: ambito.userId });
  await anotar(prospecto_id, ambito.userId, `formación de interés → «${prod.nombre}». Motivo: ${porque}`);
  return { prospecto_id, formacion_id: prod.id, formacion: prod.nombre, hecho: true };
}

export async function moverPaso(ambito, { prospecto_id, accion, fecha: dia, motivo: porque }) {
  await exigirPermiso(ambito, 'proceso.trabajar', 'Trabajar la cola del proceso');
  await prospectoDeSuAlcance(ambito, prospecto_id);
  const proceso = await import('../proceso/proceso.model.js');
  const { rows: [pendiente] } = await query(
    `SELECT id, clave, fecha_prevista FROM lead_steps
      WHERE lead_id = $1 AND estado = 'pendiente' ORDER BY orden LIMIT 1`, [prospecto_id]);

  if (accion === 'proximo_contacto') {
    if (!dia) throw new AppError('Para «proximo_contacto» hace falta la fecha (AAAA-MM-DD).', 400, 'MCP_FALTA_FECHA');
    // Sin paso pendiente (terminó los pasos o su campus no los tiene), el
    // próximo contacto es un seguimiento nuevo al final de su agenda: lo mismo
    // que el botón «Añadir seguimiento» de la ficha.
    const fila = pendiente
      ? await proceso.ajustarPaso(pendiente.id, { fecha_prevista: dia, nota: porque }, ambito.userId)
      : await proceso.anadirSeguimiento(prospecto_id, { fecha_prevista: dia });
    await anotar(prospecto_id, ambito.userId, `próximo contacto → ${dia} (${fila?.clave || 'seguimiento'}). Motivo: ${porque}`);
    return { prospecto_id, paso: fila?.clave || null, proximo_contacto: dia, hecho: true };
  }

  if (!pendiente) {
    throw new AppError('Este prospecto no tiene ningún paso pendiente. Usa accion «proximo_contacto» con una fecha para darle uno.', 400, 'MCP_SIN_PASO');
  }
  const estado = accion === 'marcar_hecho' ? 'hecho' : 'saltado';
  const fila = await proceso.ajustarPaso(pendiente.id, { estado, nota: porque }, ambito.userId);
  await anotar(prospecto_id, ambito.userId, `paso «${pendiente.clave}» ${estado === 'hecho' ? 'marcado como hecho' : 'saltado'}. Motivo: ${porque}`);
  const { rows: [siguiente] } = await query(
    `SELECT clave, fecha_prevista FROM lead_steps
      WHERE lead_id = $1 AND estado = 'pendiente' ORDER BY orden LIMIT 1`, [prospecto_id]);
  return {
    prospecto_id, paso: fila?.clave || pendiente.clave, estado,
    siguiente_paso: siguiente?.clave || null, proximo_contacto: siguiente?.fecha_prevista || null, hecho: true,
  };
}

export async function reasignar(ambito, { prospecto_id, gestora_id, motivo: porque }) {
  await exigirPermiso(ambito, 'leads.assign', 'Reasignar prospectos');
  const lead = await prospectoDeSuAlcance(ambito, prospecto_id);
  const alcance = alcanceDelAmbito(ambito);
  if (alcance && !alcance.includes(Number(gestora_id))) {
    throw new AppError('Solo puedes pasarlo a alguien de tu equipo.', 403, 'FUERA_DE_TU_EQUIPO');
  }
  // Quien lo recibe tiene que trabajar en ese campus: si no, el prospecto se
  // iría a una bandeja que no ve.
  const { rows: [enCampus] } = await query(
    `SELECT 1 FROM user_projects WHERE user_id = $1 AND project_id = $2`, [gestora_id, lead.project_id]);
  if (!enCampus) {
    throw new AppError(`La persona ${gestora_id} no trabaja en el campus de este prospecto.`, 400, 'MCP_DESTINO_FUERA_DEL_CAMPUS');
  }
  if (Number(lead.responsable_id) === Number(gestora_id)) {
    return { prospecto_id, sin_cambios: true, responsable_id: gestora_id };
  }
  const { reassign } = await import('../leads/lead.service.js');
  const r = await reassign(prospecto_id, gestora_id, ambito.userId);
  await anotar(prospecto_id, ambito.userId, `reasignado. Motivo: ${porque}`);
  return { prospecto_id, responsable_id: r.responsable_id, hecho: true };
}

export async function unirDuplicados(ambito, { prospecto_id, duplicado_ids, motivo: porque }) {
  await exigirPermiso(ambito, 'leads.edit', 'Editar prospectos');
  const ids = [...new Set(duplicado_ids.map(Number))].filter((id) => id !== Number(prospecto_id));
  if (!ids.length) throw new AppError('Indica al menos un duplicado distinto del prospecto que se queda.', 400, 'MCP_SIN_DUPLICADOS');
  const queda = await prospectoDeSuAlcance(ambito, prospecto_id);
  for (const id of ids) {
    const otro = await prospectoDeSuAlcance(ambito, id);
    if (Number(otro.project_id) !== Number(queda.project_id)) {
      throw new AppError(`El prospecto ${id} es de otro campus: solo se unen fichas del mismo campus.`, 400, 'MCP_DUPLICADO_DE_OTRO_CAMPUS');
    }
  }
  const { mergeLeads } = await import('../leads/lead.service.js');
  const r = await mergeLeads({
    winnerId: Number(prospecto_id), loserIds: ids, userId: ambito.userId,
    comment: `Desde Claude (MCP): ${porque}`,
  });
  return { prospecto_id, unidos: r.loser_ids, hecho: true };
}

export const HERRAMIENTAS_ESCRITURA = [
  {
    nombre: 'cambiar_formacion_prospecto',
    titulo: 'Cambiar la formación de interés',
    descripcion: 'Pone o cambia la formación que le interesa a un prospecto. La formación tiene que ser de SU campus '
      + '(búscala con «listar_formaciones» y su proyecto_id). Queda una nota en la ficha y en el historial de cambios.',
    entrada: {
      prospecto_id: z.number().int().positive().describe('Id del prospecto'),
      formacion_id: z.number().int().positive().describe('Id de la formación (de «listar_formaciones»)'),
      motivo: motivo.describe('Por qué: de dónde sale la formación (el anuncio, el primer mensaje, lo que pidió la persona…)'),
    },
    soloLectura: false,
    ejecutar: (ambito, a) => cambiarFormacion(ambito, a),
  },
  {
    nombre: 'mover_paso_prospecto',
    titulo: 'Mover el paso o el próximo contacto',
    descripcion: 'Cambia la agenda del proceso comercial de un prospecto. accion «proximo_contacto» + fecha: pone esa fecha al paso pendiente '
      + '(o, si no le queda ninguno, le añade un seguimiento ese día). «marcar_hecho»: da por hecho el paso pendiente (los siguientes se '
      + 'recolocan desde hoy). «saltar_paso»: lo salta. Queda una nota en la ficha.',
    entrada: {
      prospecto_id: z.number().int().positive().describe('Id del prospecto'),
      accion: z.enum(['proximo_contacto', 'marcar_hecho', 'saltar_paso']),
      fecha: fecha.optional().describe('Para «proximo_contacto»: el día, AAAA-MM-DD'),
      motivo: motivo.describe('Por qué se cambia'),
    },
    soloLectura: false,
    ejecutar: (ambito, a) => moverPaso(ambito, a),
  },
  {
    nombre: 'reasignar_prospecto',
    titulo: 'Reasignar un prospecto',
    descripcion: 'Pasa un prospecto a otra gestora del mismo campus (su id sale de «ventas_por_asesora» o de «equipo»). Si llevas un equipo, '
      + 'solo dentro de él. Avisa a las dos gestoras, como en la pantalla.',
    entrada: {
      prospecto_id: z.number().int().positive().describe('Id del prospecto'),
      gestora_id: z.number().int().positive().describe('Id de la gestora que lo va a llevar'),
      motivo: motivo.describe('Por qué se reasigna'),
    },
    soloLectura: false,
    ejecutar: (ambito, a) => reasignar(ambito, a),
  },
  {
    nombre: 'unir_prospectos_duplicados',
    titulo: 'Unir prospectos duplicados',
    descripcion: 'Une fichas repetidas de la misma persona en una: «prospecto_id» es la que se queda y «duplicado_ids» las que se unen a ella '
      + '(sus contactos, ventas y notas pasan a la que queda). Solo del mismo campus. No se puede deshacer desde Claude: comprueba antes con '
      + '«ver_prospecto» que es la misma persona (correo, teléfono).',
    entrada: {
      prospecto_id: z.number().int().positive().describe('La ficha que se queda'),
      duplicado_ids: z.array(z.number().int().positive()).min(1).max(5).describe('Las fichas repetidas que se unen a ella'),
      motivo: motivo.describe('Por qué son la misma persona'),
    },
    soloLectura: false,
    destructiva: true,
    ejecutar: (ambito, a) => unirDuplicados(ambito, a),
  },
];
