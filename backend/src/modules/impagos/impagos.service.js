import { logger } from '../../shared/utils/logger.js';
import { hoyEnMadrid } from '../../shared/utils/diaDeMadrid.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import { correo, parrafo, boton, nota, esc, enlace } from '../../shared/services/email-plantilla.service.js';
import * as model from './impagos.model.js';
import * as moodle from './impagos.moodle.js';
import {
  motivoParaNoSuspender, trasReactivar, textoVence, fechaLarga, euros, sumarDias, vencimientoEfectivo,
} from './impagos.reglas.js';

/*
  IMPAGO (CRM-ISEIE#1028, gemela de CRM#1439, tablero #1394): la vuelta de cada hora.

  Por cada campus encendido (Finanzas › Impagos y suspensiones):
    1. Aviso del día del vencimiento a la comercial (campana y correo), una vez por
       cuota. Con la fecha acordada, el día del acuerdo.
    2. Suspensión a los `dias_gracia` días, una por alumno. En modo «avisos» solo
       dice a la comercial qué se suspendería. Si algo no cuadra (cobro sin asociar,
       fecha anterior a la venta, sin cuenta, ya suspendida…), avisa en lugar de
       suspender, una vez por cuota.
    3. Reactivación de las que suspendió el CRM cuando el alumno ya no tiene cuotas
       vencidas. Si una persona la tocó en Moodle, solo avisa.

  Nunca lanza: lo que falla en un alumno se apunta y se sigue con el siguiente.
  Todo inyectable para las pruebas (`hoy`, `notificar`, `enviar`, `moodleImpl`).
*/

const fichaUrl = (leadId) => `/leads/${leadId}`;

async function notificarPorDefecto(a) {
  const { notifyUsers } = await import('../notifications/notifications.service.js');
  return notifyUsers(a);
}

function enviarPorDefecto(e) {
  return sendEmail(e).catch((err) => ({ sent: false, reason: err.message }));
}

/** Campana y correo a la comercial (o, sin comercial, a nadie: queda en la vista). */
async function avisarComercial(ctx, { comercialId, comercialEmail, type, titulo, mensaje, leadId, campus, clave, metadata = {} }) {
  if (!comercialId) return;
  await ctx.notificar({
    targetUserIds: [comercialId], type, title: titulo, message: mensaje,
    link_path: fichaUrl(leadId), metadata: { lead_id: leadId, ...metadata },
  });
  if (!comercialEmail) return;
  const c = correo({
    proyecto: campus, titulo, resumen: mensaje,
    bloques: [parrafo(esc(mensaje)), boton({ texto: 'Abrir la ficha', url: enlace(fichaUrl(leadId)) })],
  });
  await ctx.enviar({
    to: [{ email: comercialEmail }], subject: titulo, htmlContent: c.htmlContent, textContent: c.textContent,
    tags: ['impago', type], clave, projectId: campus.project_id, cuenta: 'crm',
  });
}

/** El correo al alumno al suspender (texto de Carlos, Campus-Moodle#38) y al reactivar. */
export function correoAlAlumno(campus, { alumno, reactivado = false }) {
  const facturacion = campus.correo_facturacion;
  const titulo = reactivado ? 'Tu acceso al campus vuelve a estar activo' : 'Tu acceso al campus está suspendido temporalmente';
  const bloques = reactivado
    ? [parrafo('Hemos registrado tu pago y tu acceso al campus vuelve a estar activo. Ya puedes entrar con tu usuario y tu contraseña de siempre.')]
    : [
      parrafo('Tu acceso al campus está suspendido temporalmente porque no hemos podido realizar correctamente el cobro de tus cuotas o pagos.'),
      parrafo(`Para regularizarlo y recuperar el acceso, escríbenos a <a href="mailto:${esc(facturacion)}">${esc(facturacion)}</a>.`),
      nota('No se ha borrado nada: tu cuenta, tus cursos y tu progreso siguen como estaban.'),
    ];
  const { htmlContent, textContent } = correo({
    proyecto: campus, titulo, saludo: alumno ? `Hola, ${String(alumno).trim().split(/\s+/)[0]}:` : undefined, bloques,
  });
  return { asunto: titulo, htmlContent, textContent };
}

async function correoAlumno(ctx, campus, { email, alumno, reactivado, clave }) {
  if (!email || !campus.correo_facturacion) return 'SIN_CORREO';
  const c = correoAlAlumno(campus, { alumno, reactivado });
  const r = await ctx.enviar({
    to: [{ email, name: alumno || undefined }], subject: c.asunto, htmlContent: c.htmlContent, textContent: c.textContent,
    replyTo: { email: campus.correo_facturacion }, tags: ['impago', reactivado ? 'reactivado' : 'suspendido'],
    clave, projectId: campus.project_id,
  });
  return r?.sent ? 'ENVIADO' : (r?.reason || 'NO_ENVIADO');
}

/* ─── 1. El día que vence ─────────────────────────────────────────────────── */

async function avisosDelDia(ctx, campus) {
  let n = 0;
  for (const c of await model.cuotasQueVencen(campus.project_id, ctx.hoy)) {
    if (!(await model.reservarAvisoVence(c.id))) continue;
    const t = textoVence({ ...c, campus: campus.nombre }, { dias: campus.dias_gracia, modo: campus.modo });
    await avisarComercial(ctx, {
      comercialId: c.comercial_id, comercialEmail: c.comercial_email, type: 'cuota_vence_hoy',
      titulo: t.titulo, mensaje: t.mensaje, leadId: c.lead_id, campus,
      clave: `impago-vence-${c.id}-${vencimientoEfectivo(c)}`, metadata: { installment_id: c.id, conversion_id: c.conversion_id },
    });
    await model.evento({ projectId: campus.project_id, leadId: c.lead_id, conversionId: c.conversion_id, installmentId: c.id, tipo: 'vence', detalle: t.mensaje });
    n += 1;
  }
  return n;
}

/* ─── 2. Suspender ────────────────────────────────────────────────────────── */

async function suspensiones(ctx, campus) {
  const r = { suspendidas: 0, avisos: 0 };
  const cuotas = await model.cuotasParaSuspender(campus.project_id, ctx.hoy, campus.dias_gracia, campus.desde);
  if (!cuotas.length) return r;
  let conexion;
  let hechasHoy = await model.suspendidasHoy(campus.project_id, ctx.hoy);
  for (const c of cuotas) {
    const base = { projectId: campus.project_id, leadId: c.lead_id, conversionId: c.conversion_id, installmentId: c.id };
    const cual = `cuota ${c.numero}${c.total_cuotas ? ` de ${c.total_cuotas}` : ''} (${euros(c.importe)}, vencía el ${fechaLarga(vencimientoEfectivo(c))})`;
    try {
      const sinAsociar = await model.cobrosSinAsociar(campus.project_id, c.lead_id);
      let cuenta;
      if (campus.modo === 'suspender' && !sinAsociar) {
        if (conexion === undefined) conexion = await ctx.moodleImpl.conexionDelCampus(campus.project_id);
        if (conexion && !conexion.error) {
          const moodleId = await model.moodleIdConocido(campus.project_id, c.lead_id);
          cuenta = await ctx.moodleImpl.cuentaDelAlumno(conexion, { moodleId, correo: c.alumno_email });
        }
      }
      const porQueNo = motivoParaNoSuspender({
        cuota: c, cobrosSinAsociar: sinAsociar,
        cuenta: campus.modo === 'suspender' ? cuenta : { id: 0, suspendido: false },
        conexion: campus.modo === 'suspender' ? conexion : {},
      }) || (campus.modo === 'suspender' && hechasHoy >= campus.tope_diario
        ? `Ya se han suspendido hoy ${hechasHoy} alumnos en ${campus.nombre} (el tope del día): este lo mira una persona`
        : null);

      if (porQueNo) {
        await model.omitir(c.id, porQueNo);
        await model.evento({ ...base, tipo: 'sin_suspender', detalle: `${cual}: ${porQueNo}` });
        await avisarComercial(ctx, {
          comercialId: c.comercial_id, comercialEmail: c.comercial_email, type: 'impago_sin_suspender',
          titulo: `Impago sin suspender: ${c.alumno}`, mensaje: `${c.alumno} · ${campus.nombre} · ${cual}. No se ha suspendido: ${porQueNo}.`,
          leadId: c.lead_id, campus, clave: `impago-sin-${c.id}`, metadata: { installment_id: c.id },
        });
        r.avisos += 1;
        continue;
      }

      if (campus.modo === 'avisos') {
        // Modo de prueba: se dice qué se haría, sin tocar Moodle. Una vez por cuota.
        await model.omitir(c.id, 'Modo «avisos»: se habría suspendido');
        await model.evento({ ...base, tipo: 'se_suspenderia', detalle: `${cual}: con «suspender» encendido, hoy se habría suspendido su cuenta del campus` });
        await avisarComercial(ctx, {
          comercialId: c.comercial_id, comercialEmail: c.comercial_email, type: 'impago_sin_suspender',
          titulo: `Se suspendería: ${c.alumno}`,
          mensaje: `${c.alumno} · ${campus.nombre} · ${cual}. Con la suspensión encendida, hoy se habría suspendido su cuenta del campus. Cobra la cuota o acuerda otra fecha desde su ficha.`,
          leadId: c.lead_id, campus, clave: `impago-sesuspenderia-${c.id}`, metadata: { installment_id: c.id },
        });
        r.avisos += 1;
        continue;
      }

      let estado;
      try {
        estado = await ctx.moodleImpl.suspender(conexion, cuenta.id, true);
      } catch (err) {
        const texto = moodle.textoDelFallo(err);
        await model.omitir(c.id, texto);
        await model.evento({ ...base, tipo: 'error', detalle: `${cual}: ${texto}` });
        await avisarComercial(ctx, {
          comercialId: c.comercial_id, comercialEmail: c.comercial_email, type: 'impago_sin_suspender',
          titulo: `Impago sin suspender: ${c.alumno}`, mensaje: `${c.alumno} · ${campus.nombre} · ${cual}. ${texto}.`,
          leadId: c.lead_id, campus, clave: `impago-error-${c.id}`, metadata: { installment_id: c.id },
        });
        r.avisos += 1;
        continue;
      }
      if (estado !== 'suspendida') {
        const texto = estado === 'ya_suspendida'
          ? 'Su cuenta ya estaba suspendida en Moodle (la suspendió una persona): el CRM no la toca'
          : `Moodle no la ha suspendido (${estado || 'sin respuesta'})`;
        await model.omitir(c.id, texto);
        await model.evento({ ...base, tipo: 'sin_suspender', detalle: `${cual}: ${texto}` });
        await avisarComercial(ctx, {
          comercialId: c.comercial_id, comercialEmail: c.comercial_email, type: 'impago_sin_suspender',
          titulo: `Impago sin suspender: ${c.alumno}`, mensaje: `${c.alumno} · ${campus.nombre} · ${cual}. ${texto}.`,
          leadId: c.lead_id, campus, clave: `impago-sin-${c.id}`, metadata: { installment_id: c.id },
        });
        r.avisos += 1;
        continue;
      }

      const cursos = await ctx.moodleImpl.cuantosCursos(conexion, cuenta.id);
      await model.guardarSuspension({
        projectId: campus.project_id, leadId: c.lead_id, conversionId: c.conversion_id, installmentId: c.id,
        moodleUserId: cuenta.id, cursos,
      });
      hechasHoy += 1;
      const correoAl = await correoAlumno(ctx, campus, {
        email: c.alumno_email, alumno: c.alumno, reactivado: false, clave: `impago-alumno-suspendido-${c.id}`,
      });
      const variosCursos = cursos > 1 ? ` Tiene ${cursos} cursos en el campus: se queda sin acceso a todos.` : '';
      const sinCorreo = correoAl === 'SIN_CORREO'
        ? ' Al alumno no le ha llegado correo: falta su correo o el de facturación del campus (Finanzas › Impagos y suspensiones).'
        : '';
      await model.evento({ ...base, tipo: 'suspendida', detalle: `${cual}. Cuenta suspendida en Moodle por impago.${variosCursos}${sinCorreo}` });
      await avisarComercial(ctx, {
        comercialId: c.comercial_id, comercialEmail: c.comercial_email, type: 'alumno_suspendido_impago',
        titulo: `Suspendido por impago: ${c.alumno}`,
        mensaje: `${c.alumno} · ${campus.nombre} · ${cual}. Su cuenta del campus está suspendida (no se desmatricula ni se borra nada).${variosCursos} Se reactiva sola cuando no le queden cuotas vencidas.${sinCorreo}`,
        leadId: c.lead_id, campus, clave: `impago-suspendido-${c.id}`, metadata: { installment_id: c.id, cursos },
      });
      r.suspendidas += 1;
    } catch (err) {
      logger.warn({ err: err.message, projectId: campus.project_id, installmentId: c.id }, 'Impago: no se pudo revisar la cuota');
    }
  }
  return r;
}

/* ─── 3. Reactivar ────────────────────────────────────────────────────────── */

export async function reactivarSiToca(ctx, campus, s) {
  const debe = await model.cuotasVencidasDelAlumno(campus.project_id, s.lead_id, ctx.hoy, campus.dias_gracia, campus.desde);
  if (debe > 0) return null;
  const base = { projectId: campus.project_id, leadId: s.lead_id, conversionId: s.conversion_id, installmentId: s.installment_id };
  let estado;
  try {
    const conexion = await ctx.moodleImpl.conexionDelCampus(campus.project_id);
    if (!conexion || conexion.error) throw new Error(conexion?.error || 'el campus no tiene Moodle conectado');
    estado = await ctx.moodleImpl.suspender(conexion, s.moodle_user_id, false);
  } catch (err) {
    // Se reintenta en la siguiente vuelta; se apunta una vez al día como mucho.
    logger.warn({ err: err.message, suspension: s.id }, 'Impago: no se pudo reactivar');
    return 'error';
  }
  const tras = trasReactivar(estado);
  if (!tras) return 'error';
  if (tras.aMano) {
    await model.cerrarSuspension(s.id, 'a_mano', `Moodle contestó «${estado}»`);
    await model.evento({ ...base, tipo: 'reactivar_a_mano', detalle: 'Ya no tiene cuotas vencidas, pero en Moodle la suspensión la tocó una persona (otro motivo): el CRM no la reactiva. Revísala en el campus.' });
    await avisarComercial(ctx, {
      comercialId: s.comercial_id, comercialEmail: s.comercial_email, type: 'impago_reactivar_a_mano',
      titulo: `Reactivar a mano: ${s.alumno}`,
      mensaje: `${s.alumno} · ${campus.nombre}. Ya no tiene cuotas vencidas, pero su suspensión en Moodle la cambió una persona: el CRM no la reactiva. Revísala en el campus.`,
      leadId: s.lead_id, campus, clave: `impago-amano-${s.id}`,
    });
    return 'a_mano';
  }
  await model.cerrarSuspension(s.id, 'reactivada');
  const correoAl = await correoAlumno(ctx, campus, {
    email: s.alumno_email, alumno: s.alumno, reactivado: true, clave: `impago-alumno-reactivado-${s.id}`,
  });
  await model.evento({ ...base, tipo: 'reactivada', detalle: `Sin cuotas vencidas: cuenta reactivada en Moodle.${correoAl === 'SIN_CORREO' ? ' Sin correo al alumno.' : ''}` });
  await avisarComercial(ctx, {
    comercialId: s.comercial_id, comercialEmail: s.comercial_email, type: 'alumno_reactivado',
    titulo: `Reactivado: ${s.alumno}`, mensaje: `${s.alumno} · ${campus.nombre}. Ya no tiene cuotas vencidas: su cuenta del campus vuelve a estar activa.`,
    leadId: s.lead_id, campus, clave: `impago-reactivado-${s.id}`,
  });
  return 'reactivada';
}

async function reactivaciones(ctx, campus) {
  let n = 0;
  for (const s of await model.suspensionesActivas(campus.project_id)) {
    if ((await reactivarSiToca(ctx, campus, s)) === 'reactivada') n += 1;
  }
  return n;
}

/* ─── La vuelta ───────────────────────────────────────────────────────────── */

function contexto(o = {}) {
  return {
    hoy: o.hoy || hoyEnMadrid(o.ahora),
    notificar: o.notificar || notificarPorDefecto,
    enviar: o.enviar || enviarPorDefecto,
    moodleImpl: o.moodleImpl || moodle,
  };
}

/** Una vuelta por todos los campus encendidos (o solo `projectIds`). */
export async function vuelta(opciones = {}) {
  const ctx = contexto(opciones);
  const total = { campus: 0, avisos: 0, suspendidas: 0, sinSuspender: 0, reactivadas: 0 };
  let campus = await model.campusEncendidos();
  if (opciones.projectIds) campus = campus.filter((c) => opciones.projectIds.includes(Number(c.project_id)));
  for (const c of campus) {
    try {
      total.campus += 1;
      // Primero reactivar: un pago de esta mañana no tiene que esperar a la suspensión de otro.
      if (c.modo === 'suspender') total.reactivadas += await reactivaciones(ctx, c);
      total.avisos += await avisosDelDia(ctx, c);
      const s = await suspensiones(ctx, c);
      total.suspendidas += s.suspendidas;
      total.sinSuspender += s.avisos;
    } catch (err) {
      logger.warn({ err: err.message, projectId: c.project_id }, 'Impago: la vuelta del campus falló');
    }
  }
  if (total.suspendidas || total.reactivadas || total.avisos) logger.info(total, 'Impago: vuelta');
  return total;
}

/** Tras un acuerdo o un pago en la ficha: reactivar ya si ya no debe nada (sin esperar a la hora). */
export async function revisarAlumno(projectId, leadId, opciones = {}) {
  const ctx = contexto(opciones);
  const campus = (await model.campusEncendidos()).find((c) => Number(c.project_id) === Number(projectId));
  if (!campus || campus.modo !== 'suspender') return null;
  const s = (await model.suspensionesActivas(projectId)).find((x) => Number(x.lead_id) === Number(leadId));
  return s ? reactivarSiToca(ctx, campus, s) : null;
}

export { sumarDias };
