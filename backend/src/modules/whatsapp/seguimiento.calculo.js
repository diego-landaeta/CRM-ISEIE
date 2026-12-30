/**
 * El seguimiento de WhatsApp de cada comercial (CRM-ISEIE#1186, gemela de CRM#1572, encargo de Dirección del
 * 15/12/2026): de los chats de la última semana, a quién escribir hoy y por qué.
 *
 * Aquí solo está la CUENTA, sin base de datos: se le dan los mensajes de un chat y
 * dice quién escribió el último, cuánto tardó el comercial en contestar, cuánto
 * lleva parado, cuántas veces se le ha vuelto a escribir sin respuesta y qué toca
 * hoy. Así se prueba con casos escritos a mano («coinciden con el chat real en 5
 * casos revisados», pide la tarea) sin montar nada.
 *
 * Lo que necesita leer y juzgar el texto (en qué punto se quedó, qué objeción quedó
 * sin resolver, qué decirle) es de la segunda fase, con IA: aquí no se inventa.
 *
 * Las reglas, en un sitio:
 *   · Un TURNO son los mensajes seguidos del mismo lado. Tres mensajes del comercial
 *     en un minuto son una respuesta, no tres.
 *   · Tiempo de respuesta: desde el PRIMER mensaje del cliente que quedó esperando
 *     hasta el primer mensaje del comercial que le sigue. En minutos de reloj (de
 *     noche también cuentan: es lo que vive el cliente).
 *   · Intento de seguimiento: lo que el comercial escribe después del último mensaje
 *     del cliente, agrupado en tandas separadas por más de `HUECO_INTENTO_H` horas.
 *     Volver a escribir al día siguiente es otro intento; tres mensajes seguidos, no.
 *   · Qué toca hoy:
 *       - «contestar»: el cliente escribió el último. Lo primero de la lista, y
 *         antes cuanto más lleve esperando.
 *       - «volver_a_escribir»: el comercial escribió el último, lleva al menos
 *         `DIAS_PARA_INSISTIR` días sin respuesta y menos de `MAX_INTENTOS` intentos.
 *       - «esperar»: el comercial escribió hace menos de eso. No sale en la lista.
 *       - «dejar_descansar»: ya van `MAX_INTENTOS` intentos sin respuesta. No sale
 *         en la lista de hoy (se cuenta aparte), para no acosar a nadie.
 *     A quien ya compró solo se le pide CONTESTAR, nunca volver a escribirle para
 *     vender: eso ya no es seguimiento comercial.
 */

export const DIAS_VENTANA = 7;
export const HUECO_INTENTO_H = 6;
export const DIAS_PARA_INSISTIR = 2;
export const MAX_INTENTOS = 3;

const MIN = 60_000;
const HORA = 60 * MIN;

const esCliente = (m) => m.direccion === 'entrante';
const ms = (v) => (v instanceof Date ? v.getTime() : new Date(v).getTime());

/** Los turnos: `[{ lado: 'cliente'|'comercial', desde, hasta, mensajes: [...] }]`, por orden. */
export function turnosDe(mensajes) {
  const orden = [...mensajes]
    .filter((m) => m && (m.direccion === 'entrante' || m.direccion === 'saliente') && !Number.isNaN(ms(m.ts)))
    .sort((a, b) => ms(a.ts) - ms(b.ts));
  const turnos = [];
  for (const m of orden) {
    const lado = esCliente(m) ? 'cliente' : 'comercial';
    const t = turnos[turnos.length - 1];
    if (t && t.lado === lado) {
      t.hasta = ms(m.ts);
      t.mensajes.push(m);
    } else {
      turnos.push({ lado, desde: ms(m.ts), hasta: ms(m.ts), mensajes: [m] });
    }
  }
  return turnos;
}

const mediana = (xs) => {
  if (!xs.length) return null;
  const o = [...xs].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : Math.round((o[m - 1] + o[m]) / 2);
};

/**
 * Las cifras de un chat. `mensajes`: `{ direccion: 'entrante'|'saliente', ts, tipo }`.
 * Solo cuenta lo que pasó dentro de la ventana (`DIAS_VENTANA` días hasta `ahora`),
 * salvo para saber quién escribió el último y desde cuándo, que mira todo lo dado.
 */
export function cifrasDelChat(mensajes, ahora = new Date()) {
  const fin = ms(ahora);
  const inicio = fin - DIAS_VENTANA * 24 * HORA;
  const turnos = turnosDe(mensajes);
  if (!turnos.length) return null;

  // Respuestas: cada turno del cliente que empezó en la ventana y tuvo contestación.
  const respuestas = [];
  for (let i = 0; i < turnos.length - 1; i += 1) {
    const t = turnos[i];
    if (t.lado === 'cliente' && t.desde >= inicio && turnos[i + 1].lado === 'comercial') {
      respuestas.push(Math.round((turnos[i + 1].desde - t.desde) / MIN));
    }
  }
  const primeraEnVentana = turnos.findIndex((t, i) => t.lado === 'cliente' && t.desde >= inicio && turnos[i + 1]?.lado === 'comercial');

  const ultimo = turnos[turnos.length - 1];
  const ultimoAt = ultimo.hasta;

  // Intentos sin respuesta: lo del comercial después del último mensaje del cliente.
  let intentos = 0;
  if (ultimo.lado === 'comercial') {
    let previo = null;
    for (const m of ultimo.mensajes) {
      const t = ms(m.ts);
      if (previo === null || t - previo > HUECO_INTENTO_H * HORA) intentos += 1;
      previo = t;
    }
  }

  // De qué tipo ha sido lo que escribió el comercial en la semana.
  const tipos = {};
  let mensajesVentana = 0;
  for (const t of turnos) {
    for (const m of t.mensajes) {
      if (ms(m.ts) < inicio) continue;
      mensajesVentana += 1;
      if (t.lado === 'comercial') {
        const k = String(m.tipo || 'texto');
        tipos[k] = (tipos[k] || 0) + 1;
      }
    }
  }

  return {
    ultimoDe: ultimo.lado,
    ultimoAt: new Date(ultimoAt),
    paradaHoras: Math.max(0, Math.round(((fin - ultimoAt) / HORA) * 10) / 10),
    // Cuánto lleva el cliente esperando (solo si escribió el último): desde su PRIMER mensaje sin contestar.
    esperaHoras: ultimo.lado === 'cliente' ? Math.max(0, Math.round(((fin - ultimo.desde) / HORA) * 10) / 10) : null,
    primeraRespuestaMin: primeraEnVentana >= 0 ? respuestas[0] : null,
    medianaRespuestaMin: mediana(respuestas),
    respuestas: respuestas.length,
    intentos,
    tipos,
    mensajesVentana,
  };
}

/**
 * Qué toca hoy con este chat, su prioridad (más alta, antes) y la frase que lo explica.
 * `estadoLead`: el `status` de la ficha (para no insistir a quien ya compró).
 */
export function queToca(c, { estadoLead = null } = {}) {
  if (!c) return null;
  const compro = estadoLead === 'convertido';
  if (c.ultimoDe === 'cliente') {
    const h = c.esperaHoras ?? c.paradaHoras;
    return {
      queToca: 'contestar',
      prioridad: 1000 + Math.min(999, Math.round(h)),
      motivo: `${compro ? 'Ya es alumno/a y te' : 'Te'} escribió hace ${duracion(h)} y no tiene respuesta.`,
    };
  }
  if (compro) return { queToca: 'esperar', prioridad: 0, motivo: 'Ya compró: no toca insistir.' };
  if (c.intentos >= MAX_INTENTOS) {
    return {
      queToca: 'dejar_descansar',
      prioridad: 0,
      motivo: `${c.intentos} intentos sin respuesta: mejor dejarlo descansar y probar por otra vía.`,
    };
  }
  if (c.paradaHoras >= DIAS_PARA_INSISTIR * 24) {
    return {
      queToca: 'volver_a_escribir',
      // Antes los que llevan menos intentos y más días parados.
      prioridad: 500 + Math.min(400, Math.round(c.paradaHoras / 24) * 10) - c.intentos * 50,
      motivo: `Lleva ${duracion(c.paradaHoras)} sin contestar${c.intentos > 1 ? ` (${c.intentos} intentos)` : ''}: toca volver a escribirle.`,
    };
  }
  return { queToca: 'esperar', prioridad: 0, motivo: `Le escribiste hace ${duracion(c.paradaHoras)}: espera su respuesta.` };
}

/** «3 h», «2 días», «45 min». */
export function duracion(horas) {
  const h = Number(horas) || 0;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} días`;
}

/** Los que salen en la lista de hoy. */
export const SALE_HOY = ['contestar', 'volver_a_escribir'];
