import {
  tareasActivas, facturasColaboradorActivas, linksPagoActivos,
  pluginMoodleActivo, formacionesMoodleActivas, cobroAutomaticoActivo, seguimientoLinksActivo,
  recordatorioWhatsappActivo, redactorasMoodleActivo, suspensionesMoodleActivas, certifexPanelActivo, origenEnProduccion, encendibleDesdePantalla,
  zadarmaActiva,
} from '../../shared/config/soloEnPruebas.js';
import { valorEnPantalla } from '../../shared/config/modulosPantalla.js';
import { monitaskActivo } from '../monitask/interruptor.js';
import { horasActivas, borradoActivo } from '../horas/interruptor.js';
import { githubTableroActivo } from '../tasks/tasks.github.js';
import { avisoActivo as admisionAvisoActivo } from '../matriculas/admision.aviso.js';
import { bloqueadosActivo } from '../../shared/services/brevo-bloqueados.service.js';
import { activa as diplomaConfirmacionActiva } from '../diploma-confirmacion/diploma-confirmacion.config.js';
import { resumenActivo } from '../../jobs/tareasResumenJob.js';
import { disputasActivas, correoActivo as disputasCorreoActivo } from '../stripe-payments/disputas.service.js';
import { cierreActivo } from '../stripe-payments/suscripciones.service.js';
import { asociacionV2Activa } from '../stripe-payments/asociacion.config.js';
import { paypalActivo, santanderActivo } from '../cobros-externos/interruptores.js';
import { compraDirectaActiva } from '../stripe-payments/compra-directa.service.js';
import { correoSinAsociarActivo } from '../../jobs/stripeSinAsociarCorreo.js';
import { asociarClarosActivo } from '../stripe-payments/asociar-claros.js';
import { noEscribirATutores } from '../../shared/config/frenoTutores.js';
import { nombreDelPermiso } from '../../shared/utils/faltaPermiso.js';

/**
 * LOS MÓDULOS QUE SE ENCIENDEN DESDE LA PANTALLA (CRM#1276, segunda parte).
 *
 * Configuración › Módulos y tareas programadas. Cada uno con su variable del
 * `.env` (que queda de respaldo), una frase de qué hace y qué pasa al
 * encenderlo, y la función que ya decidía si estaba encendido: esa función
 * mira antes la pantalla (`conPantalla` / `enPruebasOAprobado`), así que lo
 * que se cambia aquí vale en la siguiente petición o vuelta, sin reiniciar.
 *
 * Tipos:
 *   · 'pruebas': lo que aún no está aprobado para producción (soloEnPruebas.js).
 *     Encendido en local y en /staging; en producción, apagado hasta aprobarlo.
 *   · 'interruptor': los `*_ACTIVO`. Con su valor de siempre (`deSerie`).
 *
 * En PRODUCCIÓN un 'pruebas' solo se APAGA desde aquí (CRM#1299, revisión de
 * Diego): se enciende desplegando su `=1`, cuando Diego lo aprueba.
 *
 * `pantallasAlCompilar`: sus pantallas las decide el frontal AL COMPILAR
 * (SOLO_EN_PRUEBAS) hasta la CRM#1278. Encenderlo aquí no las hace aparecer, y
 * apagarlo deja sus pantallas pidiendo a una API que contesta «no encontrado».
 * La pantalla lo avisa.
 *
 * `permiso`: el que hace falta para cambiar ESE módulo, en vez del general
 * (`tareas_programadas.edit`). Lo lleva el freno de correos a tutores
 * (CRM#1252): levantarlo escribe a personas de fuera y no basta con poder
 * encender Monitask.
 *
 * No entran los que ya tienen su tarea (#1202 factura automática y su auditoría, #1203
 * correos de administración, #1205 cobros, #1207 Moodle, #1223 GA4 y Search
 * Console, #1209 app de Meta) ni los VITE_* del frontal (CRM#1278).
 */

export const GRUPOS = {
  correos: 'Correos',
  pruebas: 'Paso a producción',
  stripe: 'Stripe',
  cobros: 'PayPal y banco',
  otros: 'Otros',
};

export const MODULOS = [
  // ── Correos ────────────────────────────────────────────────────────────────
  {
    // CRM#1252: el freno de correos a tutores (Diego, 15/09). Encendido = el
    // freno QUITADO. Sin nada en la pantalla ni en el .env, apagado: olvidarlo
    // nunca suelta correos (shared/config/frenoTutores.js).
    clave: 'CORREOS_A_TUTORES', grupo: 'correos', tipo: 'interruptor', deSerie: false,
    permiso: 'correos_tutores.edit', titulo: 'Correos a los tutores',
    frase: 'Apagado, el freno está puesto: a ningún tutor le sale ningún correo del CRM. Ni la bienvenida con el enlace para poner contraseña (al darle de alta hay que escribírsela), ni el código para cambiar su correo, ni «Avisar al tutor» con sus comisiones, ni los avisos de consultas nuevas, de plazo y de carga, ni el resumen de consultas, ni el de entregas sin corregir. La campana sí, y también «He olvidado la contraseña», que lo piden ellos (#1101). Encendido, les vuelven a salir todos.',
    encendido: () => !noEscribirATutores(),
  },
 
  // ── Paso a producción ──────────────────────────────────────────────────────
  {
    clave: 'TAREAS_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', pantallasAlCompilar: true, titulo: 'Tablero de tareas',
    frase: 'El tablero del equipo, sus correos (el de la mañana y el de la tarde) y el aviso de GitHub. Apagado, la pantalla y su API contestan «no encontrado».',
    encendido: tareasActivas,
  },
  {
    clave: 'FACTURAS_COLABORADOR_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', pantallasAlCompilar: true, titulo: 'Facturas de colaboradores',
    frase: 'La lista, el enlace del mes, «Mi factura» y los avisos a la empresa. Apagado, no se pide ninguna factura.',
    encendido: facturasColaboradorActivas,
  },
  {
    clave: 'LINKS_PAGO_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Links de pago',
    frase: 'Crear links de Stripe para las ventas, desactivar los caducados y recoger los creados en Stripe.',
    encendido: linksPagoActivos,
  },
  {
    clave: 'COBRO_AUTOMATICO_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Cobro automático de cuotas',
    frase: 'El CRM cobra cada cuota en su fecha con la tarjeta que guardó el alumno. MUEVE DINERO sin que nadie pulse nada. Además, cada campus lo permite o no y cada venta lo activa la gestora.',
    encendido: cobroAutomaticoActivo, requiere: 'LINKS_PAGO_EN_PRODUCCION',
  },
  {
    clave: 'LINKS_PAGO_SEGUIMIENTO_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Seguimiento de links sin pagar',
    frase: 'Cada 15 minutos mira qué links ha abierto el alumno, avisa a la gestora y le manda al alumno los recordatorios de las 24 h y las 72 h. ESCRIBE A ALUMNOS.',
    encendido: seguimientoLinksActivo, requiere: 'LINKS_PAGO_EN_PRODUCCION',
  },
  {
    clave: 'LINKS_PAGO_RECORDATORIO_WHATSAPP', grupo: 'pruebas', tipo: 'interruptor', deSerie: false, titulo: 'Recordatorio de links por WhatsApp',
    frase: 'El recordatorio también por WhatsApp, por la conversación que la gestora ya tenga con el prospecto. Apagado en todos los servidores de serie: WhatsApp no tiene freno de pruebas.',
    encendido: recordatorioWhatsappActivo, requiere: 'LINKS_PAGO_SEGUIMIENTO_EN_PRODUCCION',
  },
  {
    // Gemela de CRM#137.
    clave: 'ZADARMA_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Zadarma (llamadas)',
    frase: 'Llamar por la centralita desde la ficha y el chat, el aviso de fin de llamada que la apunta sola en la ficha, la tarjeta de Integraciones y «Llamadas por Zadarma» en Reportes. Apagado, todo contesta «no encontrado» y se llama por el móvil como siempre.',
    encendido: zadarmaActiva,
  },
  {
    clave: 'PLUGIN_MOODLE_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Plugin del CRM en Moodle',
    frase: 'Todo lo que ESCRIBE en el Moodle de un campus: la respuesta de la tutora, el código de conexión, poner notas, el repaso de los campus y los avisos del plugin al CRM.',
    encendido: pluginMoodleActivo,
  },
  {
    clave: 'FORMACIONES_MOODLE_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Formaciones a Moodle',
    frase: 'Crear o actualizar el curso de Moodle de una formación, con una sección por módulo. Escribe en el campus y necesita además el plugin.',
    encendido: formacionesMoodleActivas, requiere: 'PLUGIN_MOODLE_EN_PRODUCCION',
  },
  {
    clave: 'REDACTORAS_MOODLE_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', pantallasAlCompilar: true, titulo: 'Redactoras en Moodle',
    frase: 'En la ficha de la tutora redactora y en su «Mi campus», si su cuenta de cada campus está lista y con qué rol. Solo lee del Moodle.',
    encendido: redactorasMoodleActivo,
  },
  // Solo en ISEIE (CRM-ISEIE#890): el interruptor de las suspensiones.
  {
    clave: 'SUSPENSIONES_MOODLE_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Suspensiones de Moodle',
    frase: 'Recibir del plugin que un alumno se suspende o se reactiva en el campus: su estado e historial en la ficha, el filtro «Con suspensión en Moodle» de Clientes y la campana a la gestora. Necesita además el plugin.',
    encendido: suspensionesMoodleActivas, requiere: 'PLUGIN_MOODLE_EN_PRODUCCION',
  },
  // #892, gemela de CRM#1278: antes VITE_CERTIFEX_PANEL del frontal, al
  // compilar. Ahora lo dice el servidor; el frontal lo lee de `/auth/me`
  // (`funciones.certifex_panel`).
  {
    clave: 'CERTIFEX_PANEL', grupo: 'pruebas', tipo: 'pruebas', pantallasAlCompilar: true, titulo: 'Panel de Certifex',
    frase: 'Matrículas → Certificaciones y Diplomas, y el buscador (Ctrl+K). Apagado, esas pantallas no aparecen.',
    encendido: certifexPanelActivo,
  },

  // ── Stripe ─────────────────────────────────────────────────────────────────
  {
    clave: 'STRIPE_DISPUTAS_ACTIVO', grupo: 'stripe', tipo: 'interruptor', deSerie: false, titulo: 'Disputas: traerlas de Stripe',
    frase: 'Cada 30 minutos, las disputas de todas las cuentas conectadas y el segundo aviso de las que vencen sin respuesta. Solo lee de Stripe.',
    encendido: () => disputasActivas(),
  },
  {
    clave: 'DISPUTAS_CORREO_ACTIVO', grupo: 'stripe', tipo: 'interruptor', deSerie: false, titulo: 'Disputas: aviso por correo',
    frase: 'El correo de los avisos de disputa. Apagado, el correo se arma y queda en el registro, pero no sale; la campana sale siempre.',
    encendido: () => disputasCorreoActivo(),
  },
  {
    clave: 'SUSCRIPCION_CIERRE_ACTIVO', grupo: 'stripe', tipo: 'interruptor', deSerie: false, titulo: 'Ventas a plazos: cerrar la suscripción',
    frase: 'Al completar el pago de una venta a plazos, cancelar su suscripción de Stripe y avisar a admisión. Apagado, se apunta lo que se haría, pero no se cancela.',
    encendido: () => cierreActivo(),
  },
  {
    clave: 'STRIPE_ASOCIACION_V2_ACTIVA', grupo: 'stripe', tipo: 'interruptor', deSerie: false, titulo: 'Asociar cobros con las reglas nuevas',
    frase: 'Un cargo de Stripe se asocia mirando el pedido de la web, las fichas duplicadas y la suscripción. Apagado, como siempre: por el correo, a la ficha más nueva convertida. Es dinero: mira antes qué cargos cambiarían.',
    encendido: () => asociacionV2Activa(),
  },
  {
    clave: 'STRIPE_SIN_ASOCIAR_CORREO_ACTIVO', grupo: 'stripe', tipo: 'interruptor', deSerie: false, titulo: 'Correo de cobros sin asociar',
    frase: 'A las 9:00, 16:00 y 21:00, un correo a cada comercial con los cobros de Stripe que siguen sin venta. Los que no se sabe de quién son van a los correos de su empresa.',
    encendido: () => correoSinAsociarActivo(),
  },
  {
    clave: 'STRIPE_ASOCIAR_CLAROS_ACTIVO', grupo: 'stripe', tipo: 'interruptor', deSerie: false, titulo: 'Asociar solos los cobros claros',
    frase: 'En cada pasada del correo de cobros sin asociar, apunta los que son de una única venta (por correo o nombre) y encajan con una cuota pendiente. No emite factura y se puede deshacer. Necesita encendido el correo de cobros sin asociar.',
    encendido: () => asociarClarosActivo(),
  },
  {
    clave: 'COMPRA_DIRECTA_ACTIVA', grupo: 'stripe', tipo: 'interruptor', deSerie: false, titulo: 'Compra directa en la web',
    frase: 'Un pago de la tienda sin venta previa crea la venta (sin gestora, con la formación como producto). Necesita además las reglas nuevas de asociación.',
    encendido: () => compraDirectaActiva(), requiere: 'STRIPE_ASOCIACION_V2_ACTIVA',
  },

  // ── PayPal y banco (#838, gemela de CRM#1205) ────────────────────────────
  {
    clave: 'PAYPAL_COBROS_ACTIVO', grupo: 'cobros', tipo: 'interruptor', deSerie: false, titulo: 'Cobros de PayPal',
    frase: 'Cada 30 minutos lee los cobros de cada campus con PayPal conectado y los apunta en su venta. Solo lee de PayPal: ni cobra ni devuelve. Encendido, aparece su tarjeta en Integraciones, y sin las credenciales del campus no hace nada.',
    encendido: () => paypalActivo(),
  },
  {
    clave: 'SANTANDER_EXTRACTOS_ACTIVO', grupo: 'cobros', tipo: 'interruptor', deSerie: false, titulo: 'Extractos del banco (Santander)',
    frase: 'Subir el extracto del banco en «PayPal y banco» y apuntar cada abono en su venta. Si solo hay una venta que case en nombre e importe, se apunta sola; las dudas se deciden a mano. El CRM no entra en el banco.',
    encendido: () => santanderActivo(),
  },

  // ── Otros ──────────────────────────────────────────────────────────────────
  {
    clave: 'MONITASK_ACTIVO', grupo: 'otros', tipo: 'interruptor', deSerie: false, titulo: 'Monitask',
    frase: 'Las horas y la actividad del equipo cada noche, «Equipo › Actividad» y su tarjeta de Integraciones. Apagado, todo /api/monitask contesta «no encontrado».',
    encendido: () => monitaskActivo(),
  },
  {
    clave: 'HORAS_ACTIVO', grupo: 'otros', tipo: 'interruptor', deSerie: false, titulo: 'Control de horas',
    frase: 'El contador de horas propio: la API del programa de escritorio y sus consultas. Apagado, todo /api/horas contesta «no encontrado».',
    encendido: () => horasActivas(),
  },
  {
    clave: 'HORAS_BORRADO_ACTIVO', grupo: 'otros', tipo: 'interruptor', deSerie: false, titulo: 'Control de horas: borrar capturas pagadas',
    frase: 'Una vez al día borra las imágenes de los meses ya pagados, pasado el plazo de los ajustes. Las horas se quedan. No tiene vuelta. Necesita el control de horas.',
    encendido: () => borradoActivo(), requiere: 'HORAS_ACTIVO',
  },
  {
    clave: 'GITHUB_TABLERO_ACTIVO', grupo: 'otros', tipo: 'interruptor', deSerie: false, titulo: 'Tablero ↔ GitHub',
    frase: 'Las issues del repositorio entran al tablero de tareas por su aviso de GitHub. Necesita además el tablero.',
    encendido: () => githubTableroActivo(), requiere: 'TAREAS_EN_PRODUCCION',
  },
  {
    clave: 'TAREAS_RESUMEN_ACTIVO', grupo: 'otros', tipo: 'interruptor', deSerie: true, titulo: 'Tareas: resumen de la tarde',
    frase: 'El correo de lunes a viernes con lo que cada uno tiene en el tablero. Necesita además el tablero.',
    encendido: () => resumenActivo(), requiere: 'TAREAS_EN_PRODUCCION',
  },
  {
    clave: 'ADMISION_AVISO_ACTIVO', grupo: 'otros', tipo: 'interruptor', deSerie: false, titulo: 'Aviso de solicitud de admisión',
    frase: 'Un correo, sin datos de la persona, a las direcciones del webhook de admisión cuando llega una solicitud. Apagado, se arma y queda en el registro, pero no sale.',
    encendido: () => admisionAvisoActivo(),
  },
  {
    clave: 'BREVO_BLOQUEADOS_ACTIVO', grupo: 'otros', tipo: 'interruptor', deSerie: false, titulo: 'Correos del equipo bloqueados en Brevo',
    frase: 'Cada 6 horas pregunta a Brevo qué direcciones del equipo tiene bloqueadas y avisa.',
    encendido: () => bloqueadosActivo(),
  },
  {
    clave: 'DIPLOMA_CONFIRMACION_ACTIVA', grupo: 'otros', tipo: 'interruptor', deSerie: false, titulo: 'Confirmación de datos del diploma',
    frase: 'El alumno confirma sus datos antes de emitir el diploma, con su plazo de 7 días.',
    encendido: () => diplomaConfirmacionActiva(),
  },
];

const PORCLAVE = new Map(MODULOS.map((m) => [m.clave, m]));

/** El módulo de esa clave, o undefined. */
export const moduloDe = (clave) => PORCLAVE.get(clave);

/** De dónde sale el encendido: 'pantalla', 'servidor', 'pruebas' o 'serie'. */
export function origenDe(m, env = process.env) {
  if (m.tipo === 'pruebas') return origenEnProduccion(m.clave, env);
  if (valorEnPantalla(m.clave) !== undefined) return 'pantalla';
  const v = env[m.clave];
  return v !== undefined && String(v).trim() !== '' ? 'servidor' : 'serie';
}

/** Lo que ve la pantalla de un módulo. `cambio`: { cambiadoPor, cambiadoAt }. */
export function estadoDe(m, cambio = null, env = process.env) {
  let encendido = false;
  try { encendido = !!m.encendido(env); } catch { encendido = false; }
  const req = m.requiere ? PORCLAVE.get(m.requiere) : null;
  return {
    clave: m.clave,
    grupo: m.grupo,
    tipo: m.tipo,
    titulo: m.titulo,
    frase: m.frase,
    encendido,
    origen: origenDe(m, env),
    en_pantalla: valorEnPantalla(m.clave) ?? null,
    variable: m.clave,
    de_serie: m.tipo === 'pruebas' ? null : !!m.deSerie,
    // El permiso propio de este módulo, si lo tiene (CRM#1252); si no, el general.
    permiso: m.permiso || null,
    permiso_nombre: m.permiso ? nombreDelPermiso(m.permiso) : null,
    requiere: req ? { clave: req.clave, titulo: req.titulo } : null,
    // En producción, un 'pruebas' que el servidor no enciende solo se puede apagar (CRM#1299).
    solo_apagar: m.tipo === 'pruebas' && !encendibleDesdePantalla(m.clave, env),
    pantallas_al_compilar: !!m.pantallasAlCompilar,
    cambiado_por: cambio?.cambiadoPor || null,
    cambiado_at: cambio?.cambiadoAt || null,
  };
}
