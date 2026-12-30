/**
 * Las prioridades de la Cola del día según la IA (Diego, 29/12/2026).
 *
 * El Claude de cada empresa, conectado por el MCP con el permiso «Evaluar con
 * IA» (whatsapp.evaluar_ia), hace dos cosas cada mañana:
 *   1. `porPriorizar`: lee los prospectos de la cola de cada gestora, con lo que
 *      ya se sabe de ellos (paso, retraso, contactos, últimas notas y si el
 *      cliente está esperando respuesta por WhatsApp).
 *   2. `guardarPrioridades`: guarda nivel, puesto y motivo. Nada más: ni reparte
 *      prospectos, ni mueve pasos, ni cambia estados.
 *
 * La cola de siempre no se toca: esto sale en su propio bloque, arriba.
 */
import { query, getClient } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { diaDeMadrid } from '../whatsapp/seguimiento.model.js';
import { colaDelDia } from './proceso.model.js';

/** Los que se le enseñan a Claude de cada gestora: nadie atiende a más en un día. */
export const CANDIDATOS_POR_GESTORA = 40;
export const NIVELES = ['alta', 'media', 'baja'];
export const MAX_MOTIVO = 300;
export const MAX_QUE_HACER = 300;
const MAX_NOTA = 300;
const NOTAS_POR_PROSPECTO = 4;

/** Correos y teléfonos escritos a mano en una nota: Claude no los necesita. */
export function sinDatosDeContacto(texto) {
  return String(texto || '')
    .replace(/[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+/g, '[correo]')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, (t) => (t.replace(/\D/g, '').length >= 9 ? '[teléfono]' : t))
    .replace(/\s+/g, ' ').trim();
}

/**
 * Los candidatos de cada gestora. Pura. Primero quien está esperando respuesta;
 * luego, lo que entró hace menos, que es lo que se enfría antes; y a igualdad,
 * a quien se le ha llamado menos veces.
 */
export function candidatosDeCadaGestora(filas, maximo = CANDIDATOS_POR_GESTORA) {
  const grupos = new Map();
  for (const f of filas) {
    if (f.responsable_id == null) continue;
    const k = Number(f.responsable_id);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(f);
  }
  const salen = [];
  for (const k of [...grupos.keys()].sort((a, b) => a - b)) {
    salen.push(...grupos.get(k).sort((a, b) => (Number(b.espera_respuesta) - Number(a.espera_respuesta))
      || (a.dias_desde_entrada - b.dias_desde_entrada) || (a.contactos - b.contactos) || (a.lead_id - b.lead_id)).slice(0, maximo));
  }
  return salen;
}

const hayCampus = (ids) => Array.isArray(ids) && ids.length > 0;

/** `projectIds`: los campus de quien pregunta. `alcance`: null = todas las personas, o la lista de ids. */
export async function porPriorizar({ projectIds, alcance = null, pagina = 1, limite = 20 }) {
  const fecha = diaDeMadrid();
  const vacio = { fecha, en_la_cola: 0, total: 0, pagina, paginas: 0, prospectos: [] };
  if (!hayCampus(projectIds) || (Array.isArray(alcance) && !alcance.length)) return vacio;
  const { filas, total: enLaCola } = await colaDelDia({ projectIds, asesoraId: alcance, limite: 10000 });
  if (!filas.length) return vacio;

  const { rows: esperan } = await query(
    `SELECT DISTINCT c.lead_id
       FROM wa_conversaciones c
       JOIN LATERAL (SELECT m.direccion, m.ts FROM wa_mensajes m WHERE m.conversacion_id = c.id ORDER BY m.ts DESC, m.id DESC LIMIT 1) u ON TRUE
      WHERE c.lead_id = ANY($1::int[]) AND u.direccion = 'entrante' AND u.ts > NOW() - INTERVAL '7 days'`,
    [filas.map((f) => f.lead_id)]);
  const esperando = new Set(esperan.map((r) => Number(r.lead_id)));
  const candidatos = candidatosDeCadaGestora(filas.map((f) => ({ ...f, espera_respuesta: esperando.has(Number(f.lead_id)) })));
  const trozo = candidatos.slice((pagina - 1) * limite, pagina * limite);

  const notas = new Map();
  if (trozo.length) {
    const { rows } = await query(
      `SELECT lead_id, tipo, nota, dia FROM (
         SELECT li.lead_id, li.tipo::text AS tipo, li.nota, (li.fecha AT TIME ZONE 'Europe/Madrid')::date::text AS dia, li.fecha,
                ROW_NUMBER() OVER (PARTITION BY li.lead_id ORDER BY li.fecha DESC, li.id DESC) AS n
           FROM lead_interactions li WHERE li.lead_id = ANY($1::int[])
       ) x WHERE n <= $2 ORDER BY lead_id, fecha`, [trozo.map((f) => f.lead_id), NOTAS_POR_PROSPECTO]);
    for (const r of rows) {
      if (!notas.has(r.lead_id)) notas.set(r.lead_id, []);
      notas.get(r.lead_id).push({ dia: r.dia, tipo: r.tipo, nota: sinDatosDeContacto(r.nota).slice(0, MAX_NOTA) });
    }
  }
  return {
    fecha,
    en_la_cola: enLaCola,
    total: candidatos.length,
    pagina,
    paginas: Math.ceil(candidatos.length / limite),
    prospectos: trozo.map((f) => ({
      lead_id: f.lead_id,
      lead_nombre: f.lead_nombre,
      gestora_id: f.responsable_id,
      gestora: f.gestora,
      campus: f.proyecto,
      estado: f.lead_estado,
      formacion: f.producto || null,
      precio: f.producto_precio,
      paso: f.paso_nombre || f.clave,
      dias_de_retraso: f.dias_de_retraso,
      dias_desde_que_entro: f.dias_desde_entrada,
      contactos_hechos: f.contactos,
      espera_respuesta_por_whatsapp: f.espera_respuesta,
      ultimas_notas: notas.get(f.lead_id) || [],
    })),
  };
}

const recorta = (t, max) => {
  const s = String(t ?? '').trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/**
 * Guarda la valoración. Solo de prospectos vivos y con gestora, de los campus (y
 * la gente) de quien guarda: los demás vuelven en «fuera». La última manda, y lo
 * de días anteriores de esas gestoras se retira para no mezclar dos vueltas.
 */
export async function guardarPrioridades({ prioridades, projectIds, alcance = null, userId = null }) {
  if (!hayCampus(projectIds)) throw new AppError('No tienes campus asignados: no hay nada que priorizar.', 403, 'SIN_CAMPUS');
  const fecha = diaDeMadrid();
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT l.id, l.responsable_id FROM leads l
        WHERE l.id = ANY($1::int[]) AND l.project_id = ANY($2::int[]) AND l.deleted_at IS NULL AND l.responsable_id IS NOT NULL
          AND l.status NOT IN ('convertido', 'no_interesado') AND ($3::int[] IS NULL OR l.responsable_id = ANY($3::int[]))`,
      [prioridades.map((p) => p.lead_id), projectIds, Array.isArray(alcance) ? alcance : null]);
    const deQuien = new Map(rows.map((r) => [Number(r.id), Number(r.responsable_id)]));
    const fuera = [];
    let guardadas = 0;
    for (const p of prioridades) {
      const motivo = recorta(p.motivo, MAX_MOTIVO);
      if (!deQuien.has(p.lead_id)) { fuera.push({ lead_id: p.lead_id, motivo: 'no está en la cola de tus campus' }); continue; }
      if (!motivo) { fuera.push({ lead_id: p.lead_id, motivo: 'falta el motivo' }); continue; }
      await client.query(
        `INSERT INTO lead_prioridad_ia (lead_id, user_id, fecha, nivel, puesto, motivo, que_hacer, creado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (lead_id) DO UPDATE SET user_id = EXCLUDED.user_id, fecha = EXCLUDED.fecha, nivel = EXCLUDED.nivel,
           puesto = EXCLUDED.puesto, motivo = EXCLUDED.motivo, que_hacer = EXCLUDED.que_hacer, creado_por = EXCLUDED.creado_por, updated_at = NOW()`,
        [p.lead_id, deQuien.get(p.lead_id), fecha, p.nivel, p.puesto, motivo, recorta(p.que_hacer, MAX_QUE_HACER), userId]);
      guardadas += 1;
    }
    // Solo en los campus de quien guarda: una gestora puede llevar campus de otra empresa.
    await client.query(
      `DELETE FROM lead_prioridad_ia pi USING leads l
        WHERE l.id = pi.lead_id AND l.project_id = ANY($1::int[]) AND pi.fecha < $2 AND pi.user_id = ANY($3::int[])`,
      [projectIds, fecha, [...new Set(deQuien.values())]]);
    await client.query('COMMIT');
    return { guardadas, fuera };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
