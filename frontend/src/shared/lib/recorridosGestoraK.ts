import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * LAS DEL MENÚ QUE SEGUÍAN SIN RECORRIDO, CUARTA Y ÚLTIMA PARTE (#619, tanda M;
 * gemela de CRM#941, parte de #815). Tras la L quedaban:
 *
 *  · Las dos guías: el Manual del CRM y «Cómo se usa» de WhatsApp.
 *  · Pregunta a tus datos, la única pantalla de IA que ISEIE tiene. Chat IA y
 *    Análisis IA aquí no existen: sus direcciones llevan al inicio.
 *  · Dos que solo tiene ISEIE: el Árbol de productos (Productos › Árbol) y
 *    Actividad (Reportes, para quien no administra).
 *
 * PREGUNTA A TUS DATOS ESTÁ APAGADA (`VITE_PANTALLAS_IA`, Diego 10/11: se usa
 * Claude por el MCP), como en MultiCRM. Su recorrido se deja hecho para cuando
 * se encienda: con la bandera apagada su dirección lleva al inicio, así que ni
 * el botón «Recorrido» de la cabecera ni «Ver recorrido» llegan a salir. La
 * prueba la pinta con la bandera encendida.
 *
 * El mismo modelo que `recorridosCobros.ts`, que es donde se registran: allí se
 * suman a `RECORRIDOS_COBROS`, y así `VerRecorrido`, el botón «Recorrido» de la
 * cabecera (por sus `rutas`) y las pruebas de siempre (la de los anclajes y la
 * de 375 px) los ven sin tocar nada más. Ninguno se abre solo (#681).
 *
 *  · Cada paso apunta a un `data-recorrido` de su pantalla; lo que no está en ese
 *    momento (el índice del Manual en pantallas estrechas, la respuesta antes de
 *    preguntar, la tabla del árbol sin productos, la lista de Actividad vacía)
 *    se salta solo.
 *  · El permiso de cada recorrido es el de la pantalla en el menú y en el
 *    servidor; el de un paso, el del bloque o el botón que explica.
 *
 * Solo importa TIPOS de `recorridosCobros` (se borran al compilar): así no hay un
 * ciclo de módulos entre los dos ficheros.
 *
 * PARIDAD: mismos ids y anclajes que en MultiCRM en el Manual, «Cómo se usa» de
 * WhatsApp y Pregunta a tus datos. Cambia lo que aquí es distinto:
 *  · Aquí siempre hay un campus elegido arriba (no hay «Todos» ni empresa):
 *    Pregunta a tus datos contesta con los de ese campus.
 *  · El Manual, en «Qué ve cada rol»: aquí los módulos no se apagan por campus;
 *    lo que no sale en el menú es por el rol o por un permiso.
 *  · Chat IA y Análisis IA solo existen en MultiCRM; el Árbol de productos y
 *    Actividad, solo aquí.
 */

export type IdRecorridoGestoraK =
  | 'manual'
  | 'whatsapp-ayuda'
  | 'preguntar'
  | 'productos-arbol'
  | 'actividad';

type RecorridoGestoraK = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoGestoraK };

/** Por el menú: las guías, Pregunta a tus datos (cuando se encienda) y las dos de ISEIE. */
export const RECORRIDOS_GESTORA_K: Record<IdRecorridoGestoraK, RecorridoGestoraK> = {
  // ─── Sistema › Manual del CRM (también en el menú de tu usuario) ───────────
  manual: {
    id: 'manual',
    rutas: ['/manual'],
    titulo: 'Manual del CRM',
    // De todos, como en el menú.
    pantalla: ['modules/manual/pages/ManualPage.tsx'],
    pasos: [
      {
        titulo: 'El manual',
        texto: 'Cómo se usa cada parte del CRM, en una sola página que se lee de arriba abajo. Son {pasos} pasos.',
      },
      {
        donde: anclaje('manual-indice'),
        titulo: 'El índice',
        texto: 'Las secciones, en seis grupos: Empezar, Operación, Campus y tutores, Cobros, Análisis y Sistema. Pulsa una para bajar hasta ella; la que estás leyendo queda marcada. En el móvil es el desplegable de arriba.',
      },
      {
        donde: anclaje('manual-accesos'),
        titulo: 'Lo más buscado',
        texto: 'Atajos a lo que más se consulta: empezar con prospectos, las facturas, un link de pago, enlazar WhatsApp, crear un usuario y los atajos de teclado. Pulsa uno y baja hasta allí.',
      },
      {
        // El buscador (#1584).
        donde: anclaje('manual-buscador'),
        titulo: 'Buscar en el manual',
        texto: 'Escribe lo que buscas («link de pago», «disputa», «suspensión»…) y salen las secciones que lo explican, con tildes o sin ellas. Pulsa una y baja hasta allí.',
      },
      {
        donde: anclaje('manual-roles'),
        titulo: 'Qué ve cada rol',
        texto: 'Lo que puede hacer un superadmin, un admin y un gestor. Si no ves una sección en el menú, tu rol no la tiene o no te han dado ese permiso.',
      },
      {
        donde: anclaje('manual-atajos'),
        titulo: 'Atajos de teclado',
        texto: 'Ctrl+K busca cualquier pantalla o ficha, Ctrl+B pliega el menú y «?» enseña todos los atajos. Mientras escribes en un campo, los de una sola tecla no se disparan.',
      },
      {
        donde: anclaje('manual-fin'),
        titulo: '¿Falta algo?',
        texto: 'Si algo no cuadra con lo que ves en pantalla, díselo al equipo: el manual cambia con el CRM. «Volver al inicio» te sube arriba del todo.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── WhatsApp › Cómo se usa ────────────────────────────────────────────────
  'whatsapp-ayuda': {
    id: 'whatsapp-ayuda',
    rutas: ['/whatsapp/ayuda'],
    titulo: 'Cómo se usa el WhatsApp',
    // De todos, como en el menú: la guía es para quien vaya a usarlo.
    pantalla: ['modules/whatsapp/pages/AyudaPage.tsx'],
    pasos: [
      {
        titulo: 'La guía del WhatsApp',
        texto: 'Lo que hay que saber para escribir a los prospectos desde el CRM sin que bloqueen tu número. «Ver el recorrido por el chat», arriba, te enseña el chat sobre la pantalla de verdad. Son {pasos} pasos.',
      },
      {
        donde: anclaje('whatsapp-ayuda-enlazar'),
        titulo: 'Enlazar tu número',
        texto: 'Se hace una vez, con el móvil en la mano: en Conexión, marca el aviso, elige qué traerte («Empezar de cero» casi siempre) y escanea el código desde Dispositivos vinculados.',
      },
      {
        donde: anclaje('whatsapp-ayuda-desconecta'),
        titulo: 'Si se desconecta',
        texto: 'Cómo se nota y qué hacer: volver a enlazar en Conexión. Lo guardado no se pierde; lo que llegó mientras estaba desconectado no vuelve a entrar.',
      },
      {
        donde: anclaje('whatsapp-ayuda-dia'),
        titulo: 'El día a día',
        texto: 'Escribir a un prospecto, responder a un mensaje concreto, mandar archivos y notas de voz, y qué hacer con un mensaje que no salió. Debajo, las plantillas y tu cola de prospectos.',
      },
      {
        donde: anclaje('whatsapp-ayuda-llamadas'),
        titulo: 'Llamadas',
        texto: 'Se cogen y se hacen en el móvil, no aquí. El CRM avisa mientras suena y apunta las perdidas en el chat y en la ficha del prospecto.',
      },
      {
        donde: anclaje('whatsapp-ayuda-bloqueo'),
        titulo: 'Que no bloqueen tu número',
        texto: 'Lo que lleva a que te reporten y los topes que pone el CRM: 6 mensajes por minuto, 60 por hora y 300 al día por número. Si sale «vas muy rápido», espera.',
      },
      {
        donde: anclaje('whatsapp-ayuda-privacidad'),
        titulo: 'Quién ve tus conversaciones',
        texto: 'Tus compañeros no; la administración de tus campus sí, y la pantalla dice siempre de quién es lo que se ve. Puedes desvincular el número cuando quieras.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Reportes › Pregunta a tus datos (apagada: `VITE_PANTALLAS_IA`) ────────
  preguntar: {
    id: 'preguntar',
    rutas: ['/informes/preguntar'],
    titulo: 'Pregunta a tus datos',
    // Como el menú y el servidor (`POST /ia-analisis/preguntar`).
    permiso: 'reports_ia.generar',
    pantalla: ['modules/ia-analisis/pages/PreguntarPage.tsx'],
    pasos: [
      {
        titulo: 'Preguntar con IA',
        texto: 'Le preguntas en castellano y contesta con los datos del campus elegido arriba, enseñando de dónde sale cada cifra. Son {pasos} pasos.',
      },
      {
        donde: anclaje('preguntar-caja'),
        titulo: 'Tu pregunta',
        texto: 'Escríbela aquí, de 3 a 500 caracteres. «Preguntar» o Ctrl+Enter la manda.',
      },
      {
        donde: anclaje('preguntar-ejemplos'),
        titulo: 'Ejemplos',
        texto: 'Pulsa uno para ponerlo en la caja y cámbialo a tu gusto antes de mandarlo.',
      },
      {
        donde: anclaje('preguntar-respuesta'),
        titulo: 'La respuesta',
        texto: 'Si cada cifra sale de los datos, lo dice en verde; si alguna no, te dice cuál para que la compruebes. Si te acercas al tope de gasto en IA del mes, también avisa.',
      },
      {
        donde: anclaje('preguntar-desglose'),
        titulo: 'De dónde sale',
        texto: 'Cada consulta que se hizo a la base, con sus parámetros y sus filas. Ábrela para comprobar la respuesta a mano.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Productos › Árbol (solo en ISEIE) ─────────────────────────────────────
  'productos-arbol': {
    id: 'productos-arbol',
    rutas: ['/products/tree'],
    titulo: 'Productos por categoría',
    // Como el servidor (`GET /product-categories/tree` y `GET /products`).
    permiso: 'products.view',
    pantalla: ['modules/products/pages/ProductsTreePage.tsx'],
    pasos: [
      {
        titulo: 'El catálogo por categorías',
        texto: 'Los productos del campus elegido arriba, ordenados por sus categorías. Aquí solo se miran: se cambian en Más › Productos, y las categorías, en su pestaña «Árbol de categorías». Son {pasos} pasos.',
      },
      {
        donde: anclaje('productos-arbol-categorias'),
        titulo: 'Las categorías',
        texto: 'Con sus niveles: la flecha abre o cierra las de debajo y el número dice cuántos productos tiene cada una. Pulsa una para ver solo los suyos; «Todos los productos» o «Quitar filtro» los vuelve a enseñar todos. En el móvil, toca «Categorías» para abrirlas.',
      },
      {
        donde: anclaje('productos-arbol-buscar-categoria'),
        titulo: 'Buscar una categoría',
        texto: 'Escribe parte del nombre: se quedan las que coinciden y las de encima, para que veas de dónde cuelgan.',
      },
      {
        donde: anclaje('productos-arbol-buscar'),
        titulo: 'Buscar un producto',
        texto: 'Por nombre o SKU, entre los que se ven. Debajo del título dice cuántos son y cuántos coinciden.',
      },
      {
        donde: anclaje('productos-arbol-lista'),
        titulo: 'Los productos',
        texto: 'Cada uno con su SKU, su categoría y su precio. En el móvil, el SKU y la categoría van debajo del nombre.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Reportes › Actividad (solo en ISEIE; Reportes de quien no administra) ──
  actividad: {
    id: 'actividad',
    rutas: ['/activity'],
    titulo: 'Actividad',
    // Como el servidor (`GET /users/activity-log`).
    permiso: 'users.view',
    pantalla: ['shared/pages/ActivityPage.jsx'],
    pasos: [
      {
        titulo: 'Quién hizo qué',
        texto: 'Lo que hace la gente en el CRM: entradas y salidas, lo que crea, cambia y borra, con quién y cuándo. No depende del campus de arriba: ves lo de la gente de tus campus (si llevas un equipo, lo tuyo y lo de tu equipo). Son {pasos} pasos.',
      },
      {
        donde: anclaje('actividad-buscar'),
        titulo: 'Buscar',
        texto: 'Por persona, acción o recurso. Salen las 200 últimas que casan.',
      },
      {
        donde: anclaje('actividad-tipos'),
        titulo: 'Por tipo',
        texto: 'Sesiones, Creaciones, Cambios o Eliminaciones: se queda con las de ese tipo; «Todas» las junta.',
      },
      {
        donde: anclaje('actividad-actualizar'),
        titulo: 'Actualizar',
        texto: 'La flecha circular vuelve a pedir la lista, por si alguien acaba de hacer algo.',
      },
      {
        donde: anclaje('actividad-lista'),
        titulo: 'Cada acción',
        texto: 'Quién la hizo, el código de la acción, hasta tres datos de lo que cambió, la IP y hace cuánto; pasa el ratón por la hora para ver la fecha exacta. En el móvil, sin la IP.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },
};
