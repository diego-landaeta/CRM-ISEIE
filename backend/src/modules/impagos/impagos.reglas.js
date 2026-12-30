/*
  IMPAGO: AVISO, SUSPENSIÓN Y REACTIVACIÓN (CRM-ISEIE#1028, gemela de CRM#1439, tablero #1394).

  Las decisiones, sin base de datos ni Moodle, para poder probarlas solas:

    1. El día que vence una cuota sin pagar (o la fecha acordada), aviso a la
       comercial de la venta.
    2. A los `dias_gracia` días (2 de serie), sin pago ni acuerdo: se suspende la
       cuenta en el Moodle del campus. Nunca se desmatricula ni se borra.
    3. Se avisa en lugar de suspender si hay un cobro sin asociar del alumno o de
       un «otro pagador» suyo, si la cuota tiene fecha anterior a la venta, si el
       alumno no tiene cuenta en el campus o si su cuenta ya estaba suspendida.
    4. Sin cuotas vencidas, se reactiva solo; pero solo lo que suspendió el CRM.

  Una venta sin calendario de cuotas nunca entra: todo esto va por cuotas.
*/

export const MODOS = ['apagado', 'avisos', 'suspender'];
export const DIAS_GRACIA = 2;
/** Cuántos días atrás se mira el aviso del vencimiento (por si una vuelta no se dio). */
export const DIAS_AVISO_ATRAS = 1;
/** Cobros sin asociar de los últimos N días que paran una suspensión. */
export const DIAS_COBRO_SIN_ASOCIAR = 60;

const dos = (n) => String(n).padStart(2, '0');

/** Un DATE como 'AAAA-MM-DD' sin pasar por husos (pg lo da como Date a medianoche local). */
export function dia(v) {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : `${v.getFullYear()}-${dos(v.getMonth() + 1)}-${dos(v.getDate())}`;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v));
  return m ? m[1] : null;
}

/** 'AAAA-MM-DD' más n días. */
export function sumarDias(d, n) {
  const [y, m, dd] = dia(d).split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1, dd + Number(n)));
  return `${f.getUTCFullYear()}-${dos(f.getUTCMonth() + 1)}-${dos(f.getUTCDate())}`;
}

/** El día que cuenta: la fecha acordada si la hay; si no, la del vencimiento. */
export const vencimientoEfectivo = (c) => dia(c.acuerdo_fecha) || dia(c.fecha_vencimiento);

/** El día en que se suspendería la cuenta por esta cuota. */
export const diaDeSuspension = (c, dias = DIAS_GRACIA) => sumarDias(vencimientoEfectivo(c), dias);

/** «12 de diciembre de 2026», el mismo día en cualquier huso. */
export function fechaLarga(d) {
  const x = dia(d);
  if (!x) return '';
  const [y, m, dd] = x.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export const euros = (n) => Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });

/**
 * Por qué NO se suspende hoy por esta cuota (y se avisa a una persona), o null si
 * se puede suspender. El orden importa: lo primero que encaje es lo que se dice.
 *
 *   cuota:             { fecha_vencimiento, acuerdo_fecha, fecha_venta }
 *   cobrosSinAsociar:  cuántos cobros de Stripe sin asociar hay del alumno o de un otro pagador
 *   cuenta:            la cuenta del campus ({ id, suspendido }) o null si no hay
 *   conexion:          null = el campus no tiene Moodle conectado; { error } = no se puede usar
 */
export function motivoParaNoSuspender({ cuota, cobrosSinAsociar = 0, cuenta, conexion }) {
  if (cobrosSinAsociar > 0) {
    return cobrosSinAsociar === 1
      ? 'Hay un cobro de Stripe sin asociar del alumno o de otro pagador suyo: puede ser esta cuota'
      : `Hay ${cobrosSinAsociar} cobros de Stripe sin asociar del alumno o de otros pagadores suyos: puede ser esta cuota`;
  }
  const venta = dia(cuota.fecha_venta);
  if (venta && dia(cuota.fecha_vencimiento) < venta) {
    return 'La cuota tiene fecha anterior a la venta: revisa el calendario antes de suspender';
  }
  if (conexion === null) return 'El campus no tiene Moodle conectado: hay que quitarle el acceso a mano';
  if (conexion?.error) return `No se puede usar el Moodle del campus: ${conexion.error}`;
  if (cuenta === null) return 'El alumno no tiene cuenta en el Moodle del campus con el correo de su ficha (puede que allí use otro)';
  if (cuenta?.suspendido) return 'Su cuenta ya estaba suspendida en Moodle (la suspendió una persona): el CRM no la toca';
  return null;
}

/**
 * Si lo que impidió suspender se arregla solo y la cuota se vuelve a mirar al día
 * siguiente. No: la fecha anterior a la venta y la cuenta ya suspendida por una
 * persona, que decide alguien. Sí: lo demás (cobro sin asociar, Moodle sin conectar
 * o caído, cuenta que aún no existe).
 */
export function seReintenta({ cuota, cobrosSinAsociar = 0, cuenta }) {
  if (cobrosSinAsociar > 0) return true;
  const venta = dia(cuota.fecha_venta);
  if (venta && dia(cuota.fecha_vencimiento) < venta) return false;
  return !cuenta?.suspendido;
}

/**
 * Qué se hace con una suspensión que hizo el CRM, según lo que contesta el plugin al
 * pedir reactivarla. Devuelve el estado nuevo de la fila y si hay que avisar «a mano».
 */
export function trasReactivar(estadoPlugin) {
  if (estadoPlugin === 'reactivada' || estadoPlugin === 'no_estaba_suspendida') return { estado: 'reactivada', aMano: false };
  // La reactivó o le cambió el motivo una persona, o la cuenta ya no está: el CRM se aparta.
  if (estadoPlugin === 'motivo_distinto' || estadoPlugin === 'no_existe' || estadoPlugin === 'es_admin') return { estado: 'a_mano', aMano: true };
  return null;
}

/** Un acuerdo vale si su fecha es de mañana en adelante y como mucho a 90 días. */
export function acuerdoValido(fecha, hoy) {
  const f = dia(fecha);
  // sumarDias(f, 0) normaliza (31 de febrero → 3 de marzo): si cambia, no existía.
  if (!f || f !== String(fecha).slice(0, 10) || sumarDias(f, 0) !== f) return 'La fecha del acuerdo no es válida';
  if (f <= hoy) return 'La fecha del acuerdo tiene que ser de mañana en adelante';
  if (f > sumarDias(hoy, 90)) return 'Como mucho, 90 días desde hoy';
  return null;
}

/** El texto del aviso a la comercial el día que vence la cuota. */
export function textoVence(c, { dias = DIAS_GRACIA, modo = 'suspender' } = {}) {
  const cual = c.total_cuotas ? `cuota ${c.numero} de ${c.total_cuotas}` : `cuota ${c.numero}`;
  const antes = Number(c.debia_antes) > 0 ? ` Ya debía ${euros(c.debia_antes)} de antes.` : '';
  const acuerdo = c.acuerdo_fecha ? ` Era la fecha acordada (${fechaLarga(c.acuerdo_fecha)}).` : '';
  const luego = modo === 'suspender'
    ? ` Si no se cobra ni se acuerda otra fecha, su cuenta del campus se suspende el ${fechaLarga(sumarDias(vencimientoEfectivo(c), dias))}.`
    : '';
  return {
    titulo: `Vence hoy sin pagar: ${c.alumno}`,
    mensaje: `${c.alumno} · ${c.programa || 'su formación'} · ${c.campus} · ${cual}: ${euros(c.importe)}.${antes}${acuerdo}${luego}`,
  };
}
