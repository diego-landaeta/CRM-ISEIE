import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * LAS DEL MENÚ QUE SEGUÍAN SIN RECORRIDO, SEGUNDA PARTE (#619, tanda K; gemela
 * de CRM#941). Tras la J quedaban estas, de las que se abren a diario o cuando
 * algo va mal:
 *
 *  · Feedback: por qué no compran los que no compran.
 *  · Mensajes: el chat del equipo.
 *  · Solicitudes de cambio: pedir un cambio y seguirlo.
 *  · Notificaciones: lo que avisa el CRM y cómo.
 *  · Registro: qué ha pasado y quién lo hizo.
 *  · Status: si algo está caído.
 *
 * El mismo modelo que `recorridosCobros.ts`, que es donde se registran: allí se
 * suman a `RECORRIDOS_COBROS`, y así `VerRecorrido`, el botón «Recorrido» de la
 * cabecera (por sus `rutas`) y las pruebas de siempre (la de los anclajes y la
 * de 375 px) los ven sin tocar nada más. Ninguno se abre solo (#681).
 *
 *  · Cada paso apunta a un `data-recorrido` de su pantalla; lo que no está en ese
 *    momento (no hay respuestas, no hay chat abierto, nada sin leer, los
 *    reportes de spam a quien no es superadmin, ninguna incidencia abierta) se
 *    salta solo.
 *  · El permiso de cada recorrido es el de la pantalla en el menú y en el
 *    servidor; el de un paso, el del bloque que explica.
 *
 * Solo importa TIPOS de `recorridosCobros` (se borran al compilar): así no hay un
 * ciclo de módulos entre los dos ficheros.
 *
 * PARIDAD: mismos ids y anclajes que en MultiCRM en Feedback, Mensajes,
 * Solicitudes de cambio y Notificaciones. Cambia lo que cada pantalla tiene
 * distinto:
 *  · Registro: aquí no va por el campus de arriba (allí sí), así que el primer
 *    paso no lo dice.
 *  · Status es otra pantalla en cada CRM. Aquí, el resumen, los componentes y
 *    las incidencias (que ve cualquiera: el servidor los da sin candado), más
 *    las piezas y los correos (con `status.view`); por eso el recorrido no pide
 *    permiso y cada paso lleva el suyo. Allí, las piezas, las credenciales del
 *    campus y los correos.
 *  · Feedback solo existe con el proceso en pruebas (como en el menú y en
 *    `App.jsx`): fuera de él la ruta lleva a Reportes y el recorrido no se ve.
 */

/** Lo único que cambia en los textos entre los dos CRM. */
const EN_ESTE_CRM = {
  notificaciones: 'Arriba, lo que pide que hagas algo; abajo, lo que solo hay que saber. Lo repetido va en una fila con su «×N». Pulsa una para ir a lo que avisa.',
  tipos: 'Abre «Para hacer» o «Para saber», apaga lo que no quieras recibir y pulsa «Guardar», que sale abajo al cambiar algo. Se guarda en tu cuenta: un aviso apagado aquí también lo está en «Mis avisos por correo».',
};

export type IdRecorridoGestoraI =
  | 'feedback'
  | 'mensajes'
  | 'solicitudes-cambio'
  | 'notificaciones'
  | 'registro'
  | 'status';

type RecorridoGestoraI = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoGestoraI };

/** Por el menú: Análisis y Sistema. */
export const RECORRIDOS_GESTORA_I: Record<IdRecorridoGestoraI, RecorridoGestoraI> = {
  // ─── Análisis › Feedback ───────────────────────────────────────────────────
  feedback: {
    id: 'feedback',
    rutas: ['/informes/feedback'],
    titulo: 'Feedback',
    permiso: 'feedback.view',
    pantalla: ['modules/feedback/pages/FeedbackPanelPage.tsx'],
    pasos: [
      {
        titulo: 'Lo que contestan',
        texto: 'A quien no compra le llega un correo: «¿por qué has desistido?». Aquí está lo que contestan: cuántos lo recibieron, cuántos respondieron y por qué. Son {pasos} pasos.',
      },
      {
        donde: anclaje('feedback-ambito'),
        titulo: 'De quién y desde cuándo',
        texto: 'Con un campus elegido arriba ves toda su empresa; «Solo …» lo deja en ese campus. Las fechas empiezan en «Desde siempre», porque las respuestas llegan poco a poco. Si arriba te sale «Exportar CSV», baja justo eso en una hoja, sin datos de contacto.',
      },
      {
        donde: anclaje('feedback-cifras'),
        titulo: 'Enviados y respondidos',
        texto: 'Cuántos correos salieron, cuántos contestaron y la tasa. Pulsa un número para ver las personas que hay detrás. Lo que no llegó a salir va debajo y no cuenta.',
      },
      {
        donde: anclaje('feedback-motivos'),
        titulo: 'Por qué no compran',
        texto: 'Cada motivo, con cuántos lo eligieron. «No me contestaron a tiempo» va resaltado: es el único que depende de nosotros. Pulsa uno para ver quiénes.',
      },
      {
        donde: anclaje('feedback-preguntas'),
        titulo: 'Pregunta a pregunta',
        texto: 'Las demás preguntas del correo, con sus barras, y lo que escribieron con sus palabras. El nombre de cada uno abre su ficha.',
      },
      {
        donde: anclaje('feedback-desglose'),
        titulo: 'El desglose',
        texto: 'Por empresa, por campus, por gestora o por cuándo se envió. «Por gestora» suma su nota de atención y a cuántos no les contestaron a tiempo. Cada número abre quiénes son.',
      },
      {
        donde: anclaje('feedback-meses'),
        titulo: 'Mes a mes',
        texto: 'Enviados y respondidos de cada mes, dentro de las fechas de arriba. También aquí, cada número abre las personas.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Sistema › Mensajes ────────────────────────────────────────────────────
  mensajes: {
    id: 'mensajes',
    rutas: ['/mensajes'],
    titulo: 'Mensajes',
    permiso: 'mensajes.usar',
    pantalla: [
      'modules/messages/pages/MessagesPage.tsx',
      'modules/messages/components/ConversationList.tsx',
      'modules/messages/components/ChatPanel.tsx',
    ],
    pasos: [
      {
        titulo: 'Los mensajes del equipo',
        texto: 'Un chat entre las personas del CRM: para preguntar algo, pasar un prospecto o avisar. Cada conversación la ven solo los dos que hablan. Son {pasos} pasos.',
      },
      {
        donde: anclaje('mensajes-nuevo'),
        titulo: 'Empezar un chat',
        texto: 'El «+» abre la lista del equipo: elige a quién escribir y se abre la conversación.',
      },
      {
        donde: anclaje('mensajes-buscar'),
        titulo: 'Buscar',
        texto: 'Encuentra una conversación por el nombre de la persona con la que hablas.',
      },
      {
        donde: anclaje('mensajes-lista'),
        titulo: 'Tus conversaciones',
        texto: 'La más reciente arriba, con lo último que se dijo y, en verde, cuántos mensajes no has leído. El punto verde en la foto: esa persona está conectada ahora.',
      },
      {
        donde: anclaje('mensajes-chat'),
        titulo: 'La conversación',
        texto: 'Lo que os habéis dicho, por días. Si la otra persona está escribiendo, lo verás arriba. Un mensaje tuyo se puede borrar desde el propio mensaje.',
      },
      {
        donde: anclaje('mensajes-escribir'),
        titulo: 'Escribir',
        texto: 'Escribe y pulsa Intro para enviar (Mayús + Intro, otra línea). El clip adjunta un prospecto o un producto: le llega como una tarjeta que se abre.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Sistema › Solicitudes de cambio ───────────────────────────────────────
  'solicitudes-cambio': {
    id: 'solicitudes-cambio',
    rutas: ['/solicitudes-cambio'],
    titulo: 'Solicitudes de cambio',
    permiso: 'change_requests.view',
    pantalla: ['modules/change-requests/pages/ChangeRequestsPage.tsx'],
    pasos: [
      {
        titulo: 'Pedir un cambio',
        texto: 'Aquí se pide un cambio en el CRM, en una web o en un campus, y se sigue hasta que se decide. Ves las tuyas; quien dirige, todas. Son {pasos} pasos.',
      },
      {
        donde: anclaje('solicitudes-nueva'),
        titulo: 'Una solicitud nueva',
        texto: 'Elige a qué campus va («General» si es de toda la plataforma), escribe un título corto y pulsa «Crear». Se abre la solicitud para contar el resto.',
      },
      {
        donde: anclaje('solicitudes-buscar'),
        titulo: 'Buscar',
        texto: 'Por el código (RFC-…), por el título o por quién la pidió.',
      },
      {
        donde: anclaje('solicitudes-estado'),
        titulo: 'Por estado',
        texto: 'Propuesta, en análisis, enviada al CEO, aprobada (ahora o para después), rechazada o diferida. Elige uno para ver solo esas.',
      },
      {
        donde: anclaje('solicitudes-lista'),
        titulo: 'Cada solicitud',
        texto: 'Su código, su estado, quién la pidió, de qué campus y cuándo. Pulsa una para abrirla: ahí se completa la parte técnica, se adjunta lo que haga falta y se aprueba.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Sistema › Notificaciones ──────────────────────────────────────────────
  notificaciones: {
    id: 'notificaciones',
    rutas: ['/notificaciones'],
    titulo: 'Notificaciones',
    pantalla: [
      'modules/notificaciones/pages/NotificacionesPage.tsx',
      'modules/notificaciones/components/NotificationsList.tsx',
      'modules/notificaciones/components/SpamReportsSection.tsx',
    ],
    pasos: [
      {
        titulo: 'Tus notificaciones',
        texto: 'Lo que el CRM te ha avisado (lo mismo que la campana de arriba, entero) y cómo quieres que te avise. Son {pasos} pasos.',
      },
      {
        donde: anclaje('notificaciones-lista'),
        titulo: 'Todas las notificaciones',
        texto: EN_ESTE_CRM.notificaciones,
      },
      {
        donde: anclaje('notificaciones-marcar'),
        titulo: 'Marcar como leídas',
        texto: 'Deja todas como leídas de una vez, y el globo de la campana se vacía. Solo sale si hay alguna sin leer.',
      },
      {
        donde: anclaje('notificaciones-spam'),
        titulo: 'Reportes de spam',
        texto: 'Los prospectos que una gestora ha marcado como spam esperan aquí tu decisión: confirmarlo (se quita) o descartarlo (se queda).',
      },
      {
        donde: anclaje('notificaciones-navegador'),
        titulo: 'Avisos del navegador',
        texto: 'Para que el navegador te avise aunque no estés mirando el CRM: actívalos aquí y acepta el permiso. Ya activos, «No molestar» los calla hasta que lo quites.',
      },
      {
        donde: anclaje('notificaciones-tipos'),
        titulo: 'Qué avisos quieres',
        texto: EN_ESTE_CRM.tipos,
      },
      {
        donde: anclaje('notificaciones-probar'),
        titulo: 'Probar',
        texto: 'Manda una notificación de prueba a este navegador, para ver que llega. Funciona con los avisos del navegador activados.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Sistema › Registro ────────────────────────────────────────────────────
  registro: {
    id: 'registro',
    rutas: ['/registro'],
    titulo: 'Registro',
    permiso: 'registro.view',
    pantalla: ['modules/registro/pages/RegistroPage.tsx'],
    pasos: [
      {
        titulo: 'Qué ha pasado',
        texto: 'Todo lo que deja rastro en el CRM y quién lo hizo: cambios en fichas, documentos, accesos y, si quieres, lo del propio sistema. Son {pasos} pasos.',
      },
      {
        donde: anclaje('registro-vistas'),
        titulo: 'General o todos',
        texto: '«General» es lo que hizo una persona. «Todos» suma lo del sistema: tareas programadas, webhooks y errores. Para saber por qué falló algo, «Todos».',
      },
      {
        donde: anclaje('registro-filtros'),
        titulo: 'Filtrar',
        texto: 'Por fechas, por quién lo hizo o por una palabra: un nombre, un campo, un error. «Quitar filtros» lo deja como al entrar.',
      },
      {
        donde: anclaje('registro-fuentes'),
        titulo: 'De dónde',
        texto: 'Al lado, un botón por cada sitio: fichas, documentos, usuarios… Pulsa uno o varios para ver solo eso. Uno tachado es que falta su migración y no se está mirando.',
      },
      {
        donde: anclaje('registro-lista'),
        titulo: 'Cada suceso',
        texto: 'Cuándo, dónde, quién y qué pasó; lo que falló lleva un aspa roja. La «i» abre el detalle y la flecha lleva a la ficha. Se ven los más recientes primero.',
      },
      {
        donde: anclaje('registro-descargar'),
        titulo: 'Actualizar y descargar',
        texto: 'La flecha circular lo vuelve a leer. «Descargar CSV» baja lo que ves, con los filtros puestos: si hay más de los que caben, afina o descárgalo.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Sistema › Status ──────────────────────────────────────────────────────
  // Sin permiso: como en el menú, la pantalla es de todos y el resumen, los
  // componentes y las incidencias salen sin candado en el servidor. Las piezas
  // y los correos piden `status.view`, y su paso también.
  status: {
    id: 'status',
    rutas: ['/status'],
    titulo: 'Status',
    pantalla: ['shared/pages/StatusPage.jsx'],
    pasos: [
      {
        titulo: 'Si algo está caído',
        texto: 'Lo primero que mirar cuando algo no va: si el CRM y lo que lo rodea funcionan, y si los correos salen. Son {pasos} pasos.',
      },
      {
        donde: anclaje('status-resumen'),
        titulo: 'De un vistazo',
        texto: '«Todos los sistemas operativos» si ningún componente falla y no hay incidencias abiertas; si no, «Hay incidencias activas». Debajo, la hora a la que se miró.',
      },
      {
        donde: anclaje('status-componentes'),
        titulo: 'Los componentes',
        texto: 'Cada servicio del CRM con su estado: operativo, degradado, parcial, caído o en mantenimiento.',
      },
      {
        donde: anclaje('status-incidencias'),
        titulo: 'Incidencias activas',
        texto: 'Lo que está fallando ahora y se está atendiendo: qué pasa, su gravedad y en qué punto está. Solo sale si hay alguna abierta.',
      },
      {
        donde: anclaje('status-piezas'),
        titulo: 'Cómo está ahora mismo',
        texto: 'Cada pieza del sistema con «Funciona», «Atención» o «Caída», desde cuándo y, si falla, por qué. Se comprueba sola cada minuto; «Comprobar» lo hace ahora.',
        permiso: 'status.view',
      },
      {
        donde: anclaje('status-correos'),
        titulo: 'Los correos',
        texto: 'Los últimos que ha mandado el CRM: si salieron, no salieron o se frenaron, y por qué. Lo primero que mirar cuando a alguien no le llega uno.',
        permiso: 'status.view',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },
};
