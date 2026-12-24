/**
 * El seguimiento de WhatsApp, segunda fase: la IA (CRM#1572).
 *
 * La foto del día (seguimiento.model.js · fotoDelDia, a las 7 de Madrid) dice
 * CON NÚMEROS a quién contestar y a quién volver a escribir. Lo que no se puede
 * contar lo lee Claude en el texto de cada chat: en qué punto se quedó, qué
 * objeción o duda quedó sin resolver y qué decirle hoy. Lo hace una tarea
 * programada de Claude Code en la nube, conectada al MCP del CRM con el permiso
 * «Evaluar los chats con IA» (whatsapp.evaluar_ia):
 *
 *   1. `porEvaluar`: las filas de hoy que salen en la lista y aún no tienen
 *      evaluación, cada una con sus cifras y los mensajes de la semana.
 *   2. `guardarEvaluaciones`: escribe `ia_punto`, `ia_objecion` e `ia_mensaje`
 *      en esa fila. Nada más: ni la lista, ni el prospecto, ni el chat. Y nunca
 *      manda nada a nadie: el mensaje es una propuesta que la comercial decide.
 *
 * Los tiempos de respuesta NO los calcula la IA: salen de la foto, que los cuenta
 * con las horas reales de los mensajes (la tarea pide que cuadren con el chat).
 */
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { SALE_HOY, DIAS_VENTANA } from './seguimiento.calculo.js';
import { diaDeMadrid } from './seguimiento.model.js';

/** Mensajes por chat que se le enseñan a Claude: los últimos de la semana. */
export const MENSAJES_POR_CHAT = 40;
/** Un mensaje muy largo se corta: para saber en qué punto está, sobra. */
export const MAX_TEXTO = 800;
/** Lo que se guarda de cada campo de la evaluación. */
export const MAX_PUNTO = 600;
export const MAX_OBJECION = 600;
export const MAX_MENSAJE = 1000;

const ETIQUETA_TIPO = {
  imagen: '[foto]', audio: '[audio]', video: '[vídeo]', documento: '[documento]', sticker: '[sticker]',
  ubicacion: '[ubicación]', contacto: '[contacto]', llamada: '[llamada]',
};

const enMadrid = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** Un mensaje tal como lo lee Claude: quién, cuándo y qué. */
export function mensajeParaLeer(m) {
  const etiqueta = m.tipo && m.tipo !== 'texto' ? (ETIQUETA_TIPO[m.tipo] || `[${m.tipo}]`) : null;
  const texto = String(m.texto || '').trim();
  const corto = texto.length > MAX_TEXTO ? `${texto.slice(0, MAX_TEXTO)}…` : texto;
  return {
    de: m.direccion === 'saliente' ? 'comercial' : 'cliente',
    cuando: enMadrid.format(new Date(m.ts)),
    texto: [etiqueta, corto].filter(Boolean).join(' ') || '[sin texto]',
  };
}

/**
 * Las filas de un día que salen en la lista (contestar o volver a escribir) y
 * aún no tienen evaluación. `projectIds`: los campus que puede ver quien
 * pregunta; `alcance`: null = de todas las personas, o la lista de ids.
 */
export async function porEvaluar({ fecha = diaDeMadrid(), projectIds, alcance = null, pagina = 1, limite = 10, tambienEvaluadas = false }) {
  if (!Array.isArray(projectIds) || !projectIds.length) return { fecha, total: 0, pagina, paginas: 0, chats: [] };
  const filtros = ['s.fecha = $1', 's.project_id = ANY($2::int[])', 's.que_toca = ANY($3::text[])'];
  const params = [fecha, projectIds, SALE_HOY];
  if (!tambienEvaluadas) filtros.push('s.ia_evaluado_at IS NULL');
  if (Array.isArray(alcance)) { params.push(alcance); filtros.push(`s.user_id = ANY($${params.length}::int[])`); }
  const donde = filtros.join(' AND ');

  const { rows: [{ total }] } = await query(`SELECT COUNT(*)::int AS total FROM wa_seguimiento s WHERE ${donde}`, params);
  const desde = (pagina - 1) * limite;
  const { rows } = await query(
    `SELECT s.id, s.conversacion_id, s.que_toca, s.prioridad, s.motivo, s.ultimo_de, s.ultimo_at,
            s.parada_horas::float AS parada_horas, s.espera_horas::float AS espera_horas,
            s.primera_respuesta_min, s.mediana_respuesta_min, s.respuestas, s.intentos,
            s.created_at AS foto_at, s.ia_evaluado_at,
            u.nombre AS comercial, p.nombre AS campus,
            l.id AS lead_id, l.nombre AS lead_nombre, l.status AS lead_estado, pr.nombre AS programa_interes
       FROM wa_seguimiento s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN projects p ON p.id = s.project_id
       LEFT JOIN leads l ON l.id = s.lead_id
       LEFT JOIN products pr ON pr.id = l.producto_interes_id
      WHERE ${donde}
      ORDER BY s.prioridad DESC, s.ultimo_at ASC, s.id
      LIMIT ${Number(limite)} OFFSET ${Number(desde)}`, params);

  // Los mensajes de la semana de cada chat hasta la foto, los últimos primero y
  // luego en orden: como se lee un chat.
  const mensajes = new Map();
  if (rows.length) {
    const { rows: ms } = await query(
      `SELECT x.conversacion_id, x.direccion, x.tipo, x.texto, x.ts FROM (
         SELECT m.conversacion_id, m.direccion, m.tipo, m.texto, m.ts,
                ROW_NUMBER() OVER (PARTITION BY m.conversacion_id ORDER BY m.ts DESC, m.id DESC) AS n
           FROM wa_mensajes m
           JOIN wa_seguimiento s ON s.conversacion_id = m.conversacion_id
          WHERE s.id = ANY($1::int[])
            AND m.ts <= s.created_at
            AND m.ts >= s.created_at - make_interval(days => $2)
       ) x WHERE x.n <= $3
       ORDER BY x.conversacion_id, x.ts`,
      [rows.map((r) => r.id), DIAS_VENTANA, MENSAJES_POR_CHAT]);
    for (const m of ms) {
      if (!mensajes.has(m.conversacion_id)) mensajes.set(m.conversacion_id, []);
      mensajes.get(m.conversacion_id).push(mensajeParaLeer(m));
    }
  }

  return {
    fecha,
    total,
    pagina,
    paginas: Math.ceil(total / limite),
    chats: rows.map((r) => ({
      seguimiento_id: r.id,
      comercial: r.comercial,
      campus: r.campus,
      lead_id: r.lead_id,
      lead_nombre: r.lead_nombre,
      lead_estado: r.lead_estado,
      programa_de_interes: r.programa_interes || null,
      que_toca: r.que_toca,
      motivo: r.motivo,
      cifras: {
        ultimo_en_escribir: r.ultimo_de,
        horas_parada: r.parada_horas,
        horas_esperando_respuesta: r.espera_horas,
        primera_respuesta_min: r.primera_respuesta_min,
        mediana_respuesta_min: r.mediana_respuesta_min,
        intentos_de_seguimiento: r.intentos,
      },
      ya_evaluado: Boolean(r.ia_evaluado_at),
      mensajes: mensajes.get(r.conversacion_id) || [],
    })),
  };
}

const recorta = (t, max) => {
  const s = String(t ?? '').trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/**
 * Guarda lo que dice Claude de cada fila. Solo de filas de la lista de ese día
 * que salen a la comercial (contestar o volver a escribir), de los campus de
 * quien guarda (y de su gente, si ve solo lo suyo): las demás se cuentan como
 * «fuera». Se puede repetir: la última evaluación del día manda.
 */
export async function guardarEvaluaciones({ evaluaciones, projectIds, alcance = null, fecha = diaDeMadrid() }) {
  if (!Array.isArray(projectIds) || !projectIds.length) {
    throw new AppError('No tienes campus asignados: no hay nada que evaluar.', 403, 'SIN_CAMPUS');
  }
  let guardadas = 0;
  const fuera = [];
  for (const e of evaluaciones) {
    const punto = recorta(e.punto, MAX_PUNTO);
    const mensaje = recorta(e.mensaje, MAX_MENSAJE);
    if (!punto || !mensaje) { fuera.push({ seguimiento_id: e.seguimiento_id, motivo: 'faltan el punto o el mensaje' }); continue; }
    const params = [e.seguimiento_id, punto, recorta(e.objecion, MAX_OBJECION), mensaje, projectIds, fecha, SALE_HOY];
    let porPersona = '';
    if (Array.isArray(alcance)) { params.push(alcance); porPersona = `AND user_id = ANY($${params.length}::int[])`; }
    const r = await query(
      `UPDATE wa_seguimiento
          SET ia_punto = $2, ia_objecion = $3, ia_mensaje = $4, ia_evaluado_at = NOW()
        WHERE id = $1 AND project_id = ANY($5::int[]) AND fecha = $6 AND que_toca = ANY($7::text[]) ${porPersona}`, params);
    if (r.rowCount) guardadas += 1;
    else fuera.push({ seguimiento_id: e.seguimiento_id, motivo: 'no está en la lista de hoy o no es de tus campus' });
  }
  return { guardadas, fuera };
}
