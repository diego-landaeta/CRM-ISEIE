/**
 * Fechas y horas de Madrid para lo que se programa desde una pantalla: el
 * servidor va en UTC y el equipo escribe la hora de España.
 */

const dos = (n) => String(n).padStart(2, '0');

export function partesEnMadrid(fecha) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(fecha)).map((x) => [x.type, Number(x.value)]));
  return { anio: p.year, mes: p.month, dia: p.day, hora: p.hour, minuto: p.minute };
}

/** Esa hora de Madrid, como fecha. El mes y el día pueden pasarse: van al siguiente. */
export function enMadridA(anio, mes, dia, hora = 0, minuto = 0) {
  const pedida = Date.UTC(anio, mes - 1, dia, hora, minuto);
  const p = partesEnMadrid(pedida);
  return new Date(pedida - (Date.UTC(p.anio, p.mes - 1, p.dia, p.hora, p.minuto) - pedida));
}

/** «2026-12-30T10:00», para un campo de fecha y hora. */
export function paraElCampo(fecha) {
  const p = partesEnMadrid(fecha);
  return `${p.anio}-${dos(p.mes)}-${dos(p.dia)}T${dos(p.hora)}:${dos(p.minuto)}`;
}

/** Lo contrario. null si no es una fecha de verdad (31 de febrero). */
export function desdeElCampo(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(texto || ''));
  if (!m) return null;
  const fecha = enMadridA(...m.slice(1).map(Number));
  return paraElCampo(fecha) === texto ? fecha : null;
}
