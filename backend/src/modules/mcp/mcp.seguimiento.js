/**
 * Las herramientas del seguimiento de WhatsApp con IA (CRM#1572, segunda fase).
 *
 * Van APARTE de HERRAMIENTAS (mcp.tools.js) porque una escribe: guarda en la
 * lista de seguimiento de cada comercial lo que Claude lee en el chat. Solo
 * existen para quien tiene el permiso «Evaluar los chats de WhatsApp con IA»
 * (`whatsapp.evaluar_ia`), que no trae ningún rol de serie: se le da a mano a
 * la cuenta con la que se conecta la tarea programada de Claude Code. Quien no
 * lo tiene ve el MCP de siempre, todo de solo lectura.
 *
 * Lo que puede tocar la herramienta que escribe: los tres campos de la IA de
 * una fila de `wa_seguimiento` de sus campus. Ni prospectos, ni chats, ni
 * mensajes. Y el CRM nunca envía lo que propone: lo decide la comercial.
 */
import { z } from 'zod';
import { acotarProyectos } from './mcp.acceso.js';
import * as ia from '../whatsapp/seguimiento.ia.js';
import { diaDeMadrid } from '../whatsapp/seguimiento.model.js';

export const PERMISO_IA = 'whatsapp.evaluar_ia';

/** De quién ve: null = de todos sus campus; una lista = solo esas personas (como `personaDentro`). */
const alcanceDelAmbito = (ambito) => (ambito.alcance !== undefined
  ? ambito.alcance
  : (ambito.soloLoSuyo ? [Number(ambito.userId)] : null));

export const INSTRUCCIONES_IA = 'Con «seguimiento_por_evaluar» y «guardar_evaluacion_seguimiento» evalúas la lista de seguimiento de WhatsApp de cada comercial: '
  + 'lee los mensajes de cada chat y guarda en qué punto se quedó, la objeción o duda que quedó sin resolver y un mensaje que la comercial puede mandar hoy. '
  + 'El CRM no envía nada: la comercial decide. Los tiempos ya los calcula el CRM; no los recalcules.';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

export const HERRAMIENTAS_IA = [
  {
    nombre: 'seguimiento_por_evaluar',
    titulo: 'Seguimiento de WhatsApp por evaluar',
    descripcion: 'Los chats de la lista de seguimiento de WhatsApp de HOY (hora de Madrid) que aún no tienen evaluación: los que la comercial tiene que '
      + 'contestar o a los que tiene que volver a escribir. Cada uno trae su id de seguimiento, la comercial, el campus, el prospecto (nombre abreviado), '
      + 'su estado, el programa que le interesa, qué toca y por qué, las cifras ya calculadas (quién escribió el último, horas parado, tiempos de respuesta, '
      + 'intentos) y los últimos mensajes de la semana en orden («de»: cliente o comercial; hora de Madrid). Por páginas: pide la siguiente hasta que no queden.',
    entrada: {
      fecha: fecha.optional().describe('El día de la lista, AAAA-MM-DD. Sin él: hoy en Madrid.'),
      proyecto_id: z.number().int().positive().optional().describe('Solo un campus (id de «mis_proyectos»).'),
      sociedad_id: z.number().int().positive().optional().describe('Solo una empresa (id de «mis_proyectos»).'),
      tambien_evaluados: z.boolean().default(false).describe('true: también los que ya tienen evaluación (para rehacerla).'),
      pagina: z.number().int().min(1).max(1000).default(1),
      limite: z.number().int().min(1).max(20).default(10).describe('Chats por página (hasta 20).'),
    },
    soloLectura: true,
    ejecutar: (ambito, a) => ia.porEvaluar({
      fecha: a.fecha || diaDeMadrid(),
      projectIds: acotarProyectos(ambito, a),
      alcance: alcanceDelAmbito(ambito),
      pagina: a.pagina ?? 1,
      limite: a.limite ?? 10,
      tambienEvaluadas: a.tambien_evaluados === true,
    }),
  },
  {
    nombre: 'guardar_evaluacion_seguimiento',
    titulo: 'Guardar la evaluación del seguimiento',
    descripcion: 'Guarda tu evaluación de uno o varios chats de «seguimiento_por_evaluar» (hasta 20 por llamada). Por cada uno: '
      + '«punto», en qué punto se quedó la conversación (una o dos frases); «objecion», la objeción o duda que quedó sin resolver (precio, tiempo, '
      + 'requisitos, financiación…; vacía si no hay); y «mensaje», el mensaje que la comercial puede mandar hoy: corto, en el tono del chat, '
      + 'que responda a lo pendiente y sin inventar precios, fechas ni condiciones que no salgan en el chat. Lo ve la comercial en su Cola del día; '
      + 'el CRM no lo envía. Devuelve cuántas se guardaron y cuáles no (y por qué).',
    entrada: {
      evaluaciones: z.array(z.object({
        seguimiento_id: z.number().int().positive().describe('El «seguimiento_id» del chat'),
        punto: z.string().min(3).max(ia.MAX_PUNTO),
        objecion: z.string().max(ia.MAX_OBJECION).optional(),
        mensaje: z.string().min(3).max(ia.MAX_MENSAJE),
      })).min(1).max(20),
    },
    soloLectura: false,
    ejecutar: (ambito, a) => ia.guardarEvaluaciones({
      evaluaciones: a.evaluaciones,
      projectIds: acotarProyectos(ambito, {}),
      alcance: alcanceDelAmbito(ambito),
    }),
  },
];

/** Si esta persona tiene el permiso, leído de la base en esta petición. */
export async function puedeEvaluarIA(userId) {
  const { explicarPermisos } = await import('../permissions/permissions.service.js');
  return (await explicarPermisos(userId))?.mapa?.[PERMISO_IA] === true;
}
