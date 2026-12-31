import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * LOS RECORRIDOS DE IMPAGOS (CRM-ISEIE#1028, gemela de CRM#1439, tablero #1394). Diego, 09/12:
 * «no se entiende del todo, tampoco hay tutorial». Dos:
 *
 *  · `impagos`: Finanzas › Impagos y suspensiones. Qué hace el CRM con una cuota
 *    sin pagar, cada campus aparte y qué es cada lista.
 *  · `impago-ficha`: la tarjeta «Pagos y acceso al campus» de la ficha del alumno.
 *    Se abre con «Ver recorrido» en la propia tarjeta.
 *
 * El mismo modelo que `recorridosCobros.ts`, que es donde se registran. Solo
 * importa TIPOS de allí (sin ciclo de módulos). No se abren solos. IGUAL EN LOS
 * DOS CRM: mismos ids, anclajes y textos (en ISEIE la ruta es /accounting/impagos).
 */

export type IdRecorridoImpagos = 'impagos' | 'impago-ficha';

type RecorridoImpagos = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoImpagos };

export const RECORRIDOS_IMPAGOS: Record<IdRecorridoImpagos, RecorridoImpagos> = {
  impagos: {
    id: 'impagos',
    rutas: ['/accounting/impagos'],
    titulo: 'Impagos y suspensiones',
    permiso: 'impagos.view',
    pantalla: ['modules/impagos/pages/ImpagosPage.tsx'],
    pasos: [
      {
        titulo: 'Para qué sirve',
        texto: 'Para no perseguir a mano las cuotas sin pagar. El CRM avisa a la comercial el día que vence una cuota, suspende el acceso al campus si pasan unos días sin pago ni acuerdo, y lo devuelve en cuanto paga. Son {pasos} pasos.',
      },
      {
        donde: anclaje('impagos-como'),
        titulo: 'Los tres momentos',
        texto: 'Vence la cuota y no está pagada: aviso a su comercial. Pasan los días de margen sin pago ni acuerdo: se suspende su cuenta del campus (no entra, pero no se desmatricula ni se borra nada) y le llega un correo. Paga o se acuerda otra fecha: vuelve a entrar sola, en menos de una hora.',
      },
      {
        donde: anclaje('impagos-campus'),
        titulo: 'Cada campus va aparte',
        texto: 'Todo empieza apagado: si un campus está apagado, no se avisa ni se suspende a nadie de ese campus. Se puede dejar en «Solo avisos» (avisa, pero nunca suspende) o en «Suspender en Moodle». Aquí también se eligen los días de margen.',
      },
      {
        donde: anclaje('impagos-campus'),
        titulo: 'Antes de encender la suspensión',
        texto: 'El CRM pide confirmarlo, y solo cuentan las cuotas que venzan desde ese día: nadie se queda sin acceso por deudas antiguas. Si Make ya suspende en ese campus, apágalo allí para que no lo hagan los dos.',
        permiso: 'impagos.ajustes',
      },
      {
        donde: anclaje('impagos-vencen-hoy'),
        titulo: 'Hoy y mañana',
        texto: '«Vencen hoy sin pagar»: su comercial ya tiene el aviso. «Se suspenden mañana»: es la última oportunidad, llama hoy. Si promete pagar más tarde, en su ficha acuerda otra fecha y no se suspende.',
      },
      {
        donde: anclaje('impagos-suspendidos'),
        titulo: 'Suspendidos y reactivados',
        texto: 'Quién está sin acceso por impago, desde cuándo y por qué cuota. Cuando paga, pasa a «Reactivados» él solo; no hay que hacer nada en Moodle.',
      },
      {
        donde: anclaje('impagos-sin-suspender'),
        titulo: 'Lo que el CRM no se atreve a hacer',
        texto: 'Si algo no cuadra, no suspende y lo deja aquí con el motivo: un pago de Stripe sin asociar que puede ser suyo, una fecha anterior a la venta, un error del campus o el máximo del día. Míralo; si está bien, «Volver a revisar» y entra en la siguiente vuelta.',
      },
      {
        titulo: 'Desde la ficha del alumno',
        texto: 'En la ficha, la tarjeta «Pagos y acceso al campus» enseña sus cuotas vencidas, si está suspendido y el historial. Ahí se acuerda otra fecha y, si tienes permiso, se suspende una cuota vencida de antes con «Suspender ahora».',
      },
      { titulo: 'Y listo', texto: FINAL },
    ],
  },

  'impago-ficha': {
    id: 'impago-ficha',
    rutas: [],
    titulo: 'Pagos y acceso al campus',
    permiso: 'leads.view',
    pantalla: ['modules/impagos/components/ImpagoFichaCard.tsx'],
    pasos: [
      {
        titulo: 'Para qué sirve',
        texto: 'Esta tarjeta solo sale si el alumno tiene cuotas vencidas o que vencen esta semana, o si ha estado suspendido. Son {pasos} pasos.',
      },
      {
        donde: anclaje('impago-cuota'),
        titulo: 'Cada cuota',
        texto: 'Cuánto es, de qué formación, cuándo vencía y cuántos días lleva vencida. Si el campus suspende, dice qué día se suspende si no paga.',
      },
      {
        donde: anclaje('impago-suspender'),
        titulo: 'Suspender ahora',
        texto: 'Para las cuotas vencidas de antes. Te pide confirmar: no se le da de baja ni se borra nada, y al pagar vuelve a entrar.',
        permiso: 'impagos.gestionar',
      },
      {
        donde: anclaje('impago-acordar'),
        titulo: 'Acordar otra fecha',
        texto: 'Si el alumno promete pagar más tarde, pon el día y lo que se habló. La cuota pasa a vencer ese día: hasta entonces no hay aviso ni suspensión, y si estaba suspendido y no debe otra, vuelve a entrar. Se puede cambiar o quitar.',
        permiso: 'impagos.acuerdo',
      },
      {
        donde: anclaje('impago-historial'),
        titulo: 'El historial',
        texto: 'Cada aviso, acuerdo, suspensión y reactivación, con el día y quién lo hizo.',
      },
      { titulo: 'Y listo', texto: FINAL },
    ],
  },
};
