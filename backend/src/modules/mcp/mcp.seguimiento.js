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
import { AppError } from '../../shared/utils/AppError.js';
import * as ia from '../whatsapp/seguimiento.ia.js';
import { diaDeMadrid } from '../whatsapp/seguimiento.model.js';
import * as prio from '../proceso/prioridad-ia.js';

export const PERMISO_IA = 'whatsapp.evaluar_ia';

/** De quién ve: null = de todos sus campus; una lista = solo esas personas (como `personaDentro`). */
const alcanceDelAmbito = (ambito) => (ambito.alcance !== undefined
  ? ambito.alcance
  : (ambito.soloLoSuyo ? [Number(ambito.userId)] : null));

export const INSTRUCCIONES_IA = 'Con «seguimiento_por_evaluar» y «guardar_evaluacion_seguimiento» evalúas la lista de seguimiento de WhatsApp de cada comercial: '
  + 'lee los mensajes de cada chat y guarda en qué punto se quedó, la objeción o duda que quedó sin resolver y un mensaje que la comercial puede mandar hoy. '
  + 'Con «cola_por_priorizar» y «guardar_prioridades» ordenas la Cola del día de cada gestora: a quién atender primero y por qué. '
  + 'Cada conexión evalúa UNA sola empresa. El CRM no envía nada: la comercial decide. Los tiempos ya los calcula el CRM; no los recalcules.';

/**
 * Un Claude, UNA empresa (Diego, 23/12/2026): quien evalúa los chats de una
 * empresa no puede leer los de otra. No basta con que la tarea pida «solo esta»:
 * si la conexión alcanza varias, no lee ni guarda nada. La empresa se elige en el
 * «Para quién» del conector (Conexión → Conectores → Servidor MCP), y de ahí sale
 * la URL que se pone en ese Claude.
 */
export function campusDeSuEmpresa(ambito, pedido = {}) {
  const empresas = new Set(ambito.proyectos.map((p) => (p.sociedad_id == null ? null : Number(p.sociedad_id))));
  if (empresas.has(null) || empresas.size > 1) {
    throw new AppError('Esta conexión ve más de una empresa (o un campus sin empresa) y los chats se evalúan de una en una. '
      + 'En el CRM, en Conexión → Conectores, crea un «Servidor MCP» para una sola empresa y conecta Claude con esa URL.', 403, 'MCP_UNA_EMPRESA');
  }
  return acotarProyectos(ambito, pedido);
}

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
      projectIds: campusDeSuEmpresa(ambito, a),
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
      projectIds: campusDeSuEmpresa(ambito),
      alcance: alcanceDelAmbito(ambito),
    }),
  },
  {
    nombre: 'cola_por_priorizar',
    titulo: 'Cola del día por priorizar',
    descripcion: 'Los prospectos que cada gestora tiene hoy en su Cola del día, agrupados por gestora, para ordenarlos por prioridad. '
      + 'Cada uno trae su lead_id, la gestora, el campus, el nombre abreviado, el estado, la formación y su precio, el paso que toca, los días de retraso, '
      + 'los días desde que entró, los contactos hechos, si está esperando respuesta por WhatsApp y sus últimas notas. '
      + `Como mucho ${prio.CANDIDATOS_POR_GESTORA} por gestora («en_la_cola» dice cuántos hay en total). Por páginas: pide la siguiente hasta la última.`,
    entrada: {
      proyecto_id: z.number().int().positive().optional().describe('Solo un campus (id de «mis_proyectos»).'),
      sociedad_id: z.number().int().positive().optional().describe('Solo una empresa (id de «mis_proyectos»).'),
      pagina: z.number().int().min(1).max(1000).default(1),
      limite: z.number().int().min(1).max(40).default(20).describe('Prospectos por página (hasta 40).'),
    },
    soloLectura: true,
    ejecutar: (ambito, a) => prio.porPriorizar({
      projectIds: campusDeSuEmpresa(ambito, a),
      alcance: alcanceDelAmbito(ambito),
      pagina: a.pagina ?? 1,
      limite: a.limite ?? 20,
    }),
  },
  {
    nombre: 'guardar_prioridades',
    titulo: 'Guardar las prioridades de la Cola del día',
    descripcion: 'Guarda la prioridad de hasta 40 prospectos de «cola_por_priorizar». Por cada uno: «nivel» (alta, media o baja); «puesto», su orden '
      + 'dentro de SU gestora (1 = el primero al que hay que atender, sin repetir en la misma gestora); «motivo», por qué, en una frase que entienda la gestora '
      + 'y basada solo en los datos; y «que_hacer», el siguiente paso concreto (opcional). La gestora lo ve en «Prioridades según la IA». '
      + 'No reparte ni cambia de gestora a nadie. Devuelve cuántas se guardaron y cuáles no.',
    entrada: {
      prioridades: z.array(z.object({
        lead_id: z.number().int().positive(),
        nivel: z.enum(prio.NIVELES),
        puesto: z.number().int().min(1).max(1000),
        motivo: z.string().min(3).max(prio.MAX_MOTIVO),
        que_hacer: z.string().max(prio.MAX_QUE_HACER).optional(),
      })).min(1).max(40),
    },
    soloLectura: false,
    ejecutar: (ambito, a) => prio.guardarPrioridades({
      prioridades: a.prioridades,
      projectIds: campusDeSuEmpresa(ambito),
      alcance: alcanceDelAmbito(ambito),
      userId: ambito.userId,
    }),
  },
];

/** Si esta persona tiene el permiso, leído de la base en esta petición. */
export async function puedeEvaluarIA(userId) {
  const { explicarPermisos } = await import('../permissions/permissions.service.js');
  return (await explicarPermisos(userId))?.mapa?.[PERMISO_IA] === true;
}
