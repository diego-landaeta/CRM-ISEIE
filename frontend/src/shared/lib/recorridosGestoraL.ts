import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * DIPLOMAS Y TUTORAS (#619, tanda O; gemela de CRM#941, del plan de CRM#1584).
 * Las pantallas que se cerraron en los últimos 60 días sin recorrido:
 *
 *  · Diplomas y Certificaciones (Matrículas, de Certifex). Su botón va
 *    en la cabecera de Matrículas, que es la que las pinta.
 *  · Corregir tarea y Curso completo, de «Mi campus» de las tutoras.
 *  · La lista de Formaciones (Productos), con la marca «Otros días en Moodle».
 *  · La ficha de un producto del catálogo, con su dossier.
 *
 * El mismo modelo que `recorridosCobros.ts`, que es donde se registran: allí se
 * suman a `RECORRIDOS_COBROS`, y así `VerRecorrido`, el botón «Recorrido» de la
 * cabecera (por sus `rutas`) y las pruebas de siempre (la de los anclajes y la
 * de 375 px) los ven sin tocar nada más. Ninguno se abre solo (#1012).
 *
 *  · Cada paso apunta a un `data-recorrido` de su pantalla; lo que no está en ese
 *    momento (lo que espera a enviarse sin nada emitido, los alumnos de un campus
 *    sin campus elegido, la nota en una tarea que se corrige en Moodle, la marca
 *    de Moodle sin diferencias) se salta solo.
 *  · El permiso de cada recorrido es el de la pantalla en el menú y en el
 *    servidor; el de un paso, el del bloque o el botón que explica.
 *
 * Solo importa TIPOS de `recorridosCobros` (se borran al compilar): así no hay un
 * ciclo de módulos entre los dos ficheros.
 *
 * PARIDAD: mismos ids, pasos y anclajes que el 360 (allí las rutas son
 * `/clientes/matriculas/…` y `/productos/…`).
 */

export type IdRecorridoGestoraL =
  | 'diplomas'
  | 'certificaciones'
  | 'corregir-tarea'
  | 'curso-completo'
  | 'formaciones'
  | 'ficha-producto';

type RecorridoGestoraL = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoGestoraL };

/** Las tutoras corrigen y miran su curso con lo mismo que pide el servidor (`MIS_CURSOS`). */
const MIS_CURSOS: RecorridoCobros['permiso'] = ['tutores.mis_cursos', 'tutores.campus_administracion'];

export const RECORRIDOS_GESTORA_L: Record<IdRecorridoGestoraL, RecorridoGestoraL> = {
  // ─── Matrículas › Diplomas (Certifex) ──────────────────────────────────────
  diplomas: {
    id: 'diplomas',
    rutas: ['/matriculas/diplomas'],
    titulo: 'Diplomas',
    // Como el menú y el servidor (`verDiplomas`): verlos o emitirlos.
    permiso: ['diplomas.view', 'diplomas.emit'],
    pantalla: ['modules/matriculas/pages/MatriculasPage.tsx', 'modules/certifex/pages/CertifexDiplomasPage.tsx'],
    pasos: [
      {
        titulo: 'Los diplomas',
        texto: 'Lo que piden los alumnos al terminar en Moodle y los diplomas que emite Certifex: aquí se revisan, se aprueban, se emiten y se envían. Son {pasos} pasos.',
      },
      {
        donde: anclaje('diplomas-acciones'),
        titulo: 'Conexión, Actualizar y Excel',
        texto: 'Si el CRM está conectado con Certifex. «Actualizar» vuelve a leerlo todo y «Exportar a Excel» baja lo de la pestaña en la que estás, con sus filtros. Emitir no avisa al alumno: el correo sale solo cuando lo envías.',
      },
      {
        donde: anclaje('diplomas-nuevo'),
        // Como el servidor (`POST /certifex/diplomas/nuevo`).
        permiso: 'diplomas.emit',
        titulo: 'Nuevo diploma',
        texto: 'Para hacer uno sin que el alumno lo pida desde Moodle: campus, cliente, formación del catálogo y el nombre que se imprimirá. Queda en «Por decidir», como los demás.',
      },
      {
        donde: anclaje('diplomas-cifras'),
        titulo: 'Las cifras',
        texto: 'Por decidir, por enviar al alumno, vigentes, rechazadas y revocados: del campus elegido en el filtro o de todos.',
      },
      {
        donde: anclaje('diplomas-pestanas'),
        titulo: 'Las pestañas',
        texto: 'Pendientes: lo que han pedido. Terminaron sin pedir: Moodle los da por terminados y aún no lo han pedido. Emitidos, Rechazados, Revocados y, si los hay, Revertidos: los anulados para corregirlos.',
      },
      {
        donde: anclaje('diplomas-filtros'),
        titulo: 'Filtrar y buscar',
        texto: 'Por campus y, con un campus elegido, por formación; por fechas, salvo en «Terminaron sin pedir»; y por nombre o correo (en Emitidos, también por nº de expediente). «Limpiar filtros» lo quita todo.',
      },
      {
        donde: anclaje('diplomas-por-enviar'),
        titulo: 'Emitidos sin enviar',
        texto: 'Ya tienen diploma y el alumno aún no sabe nada. Se revisa el PDF de cada uno y, al enviarlo, le llega el correo con su diploma.',
      },
      {
        donde: anclaje('diplomas-por-decidir'),
        titulo: 'Por decidir',
        texto: 'Cada solicitud con el nombre que se imprimirá, la formación y su programa, la nota y si compró en el CRM. Revisa el nombre antes de aprobar; sin DNI no se emite.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Matrículas › Certificaciones (Certifex) ───────────────────────────────
  certificaciones: {
    id: 'certificaciones',
    rutas: ['/matriculas/certificaciones'],
    titulo: 'Certificaciones',
    // Como el servidor (`GET /certifex/consultas`); las emisiones, en sus pasos.
    permiso: 'certifex_consultas.view',
    pantalla: [
      'modules/matriculas/pages/MatriculasPage.tsx',
      'modules/certifex/pages/CertifexEmisionesPage.tsx',
      'modules/certifex/pages/CertifexConsultasPage.tsx',
    ],
    pasos: [
      {
        titulo: 'Certificaciones',
        texto: 'Quien termina una formación se aprueba aquí, y Certifex emite su título: no emite nada que no se apruebe en el CRM. Son {pasos} pasos.',
      },
      {
        donde: anclaje('certificaciones-vistas'),
        // Como el servidor (`GET /certifex/emisiones`).
        permiso: 'diplomas.view_emisiones',
        titulo: 'Emisiones o consultas',
        texto: '«Emisiones»: los alumnos de cada campus y su título. «Consultas de la web»: lo que escriben desde el formulario de contacto de Certifex.',
      },
      {
        donde: anclaje('certificaciones-cifras'),
        permiso: 'diplomas.view_emisiones',
        titulo: 'Las cifras',
        texto: 'Por decidir, listas para emitir, rechazadas y con título, de todos los campus de este CRM.',
      },
      {
        donde: anclaje('certificaciones-campus'),
        permiso: 'diplomas.view_emisiones',
        titulo: 'Los campus',
        texto: 'Cada campus de Certifex con lo que tiene por decidir y por emitir, y cuántos tienen ya título. Pulsa uno para ver sus alumnos debajo; de entrada sale el que tiene algo pendiente.',
      },
      {
        donde: anclaje('certificaciones-curso'),
        permiso: 'diplomas.view_emisiones',
        titulo: 'El curso',
        texto: 'Elige el curso en el desplegable. Si hay aprobadas sin título, «Emitir todo lo aprobado» las emite de una vez.',
      },
      {
        donde: anclaje('certificaciones-alumnos'),
        permiso: 'diplomas.view_emisiones',
        titulo: 'Los alumnos',
        texto: 'Por decidir, Aprobadas, Rechazadas o Todas, y el buscador por nombre o correo. Pulsa un alumno para ver su ficha; marca varios y abajo salen Aprobar, Rechazar y Emitir.',
      },
      {
        donde: anclaje('certificaciones-consultas'),
        titulo: 'Consultas de la web',
        texto: 'Centros que quieren inscribir su campus y otras consultas, por estado. Pulsa una para leerla, cambiar su estado y dejar una nota interna.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Mi campus › Corregir una tarea (tutoras) ──────────────────────────────
  'corregir-tarea': {
    id: 'corregir-tarea',
    rutas: ['/mis-cursos/campus/tarea/:projectId/:cursoId/:tareaId'],
    titulo: 'Corregir una tarea',
    // Como el servidor (`/tutores/mi-campus/tareas/*`).
    permiso: MIS_CURSOS,
    pantalla: ['modules/tutores/pages/CorregirTareaPage.tsx'],
    pasos: [
      {
        titulo: 'Corregir sin salir del CRM',
        texto: 'A la izquierda los alumnos, en el centro lo que ha entregado el elegido y la nota junto a la entrega. La nota queda en Moodle a tu nombre. Son {pasos} pasos.',
      },
      {
        donde: anclaje('corregir-cabecera'),
        titulo: 'La tarea',
        texto: 'Cuántos hay por corregir y calificados, y sobre cuánto es la nota. «Abrir en Moodle» la abre allí; la flecha vuelve a Mi campus.',
      },
      {
        donde: anclaje('corregir-filtros'),
        titulo: 'Pendientes, Calificadas o Todos',
        texto: 'Con cuántos hay en cada uno. De entrada, los pendientes; si no queda ninguno, todos.',
      },
      {
        donde: anclaje('corregir-alumnos'),
        titulo: 'Los alumnos',
        texto: 'Cada uno con su estado (la nota, «Por corregir» o «Sin entregar») y su último mensaje. Pulsa uno para ver su entrega.',
      },
      {
        donde: anclaje('corregir-entrega'),
        titulo: 'La entrega',
        texto: 'El texto y los archivos que entregó: se abren o se descargan. Si la tarea tiene enunciado, su pestaña lo enseña. Las flechas pasan al alumno anterior o al siguiente.',
      },
      {
        donde: anclaje('corregir-nota'),
        titulo: 'La nota',
        texto: 'Pon la nota y, si quieres, un comentario. «Guardar y siguiente» la deja en Moodle y pasa al siguiente por corregir; el alumno la ve en su campus. Si ya tenía nota, la cambias.',
      },
      {
        donde: anclaje('corregir-en-moodle'),
        titulo: 'Esta se corrige en Moodle',
        texto: 'Si la tarea es en grupo o con escala, o aquí aún no se pone la nota desde el CRM, se corrige en el campus: «Corregir en Moodle» la abre allí.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Mi campus › El curso completo (tutoras) ───────────────────────────────
  'curso-completo': {
    id: 'curso-completo',
    rutas: ['/mis-cursos/campus/curso/:projectId/:cursoId'],
    titulo: 'El curso completo',
    // Como el servidor (`GET /tutores/mi-campus/cursos/:projectId/:cursoId`).
    permiso: MIS_CURSOS,
    pantalla: ['modules/tutores/pages/CursoCompletoPage.tsx'],
    pasos: [
      {
        titulo: 'Tu curso, como en Moodle',
        texto: 'Los temas en orden y, en cada uno, sus actividades y recursos, sin salir del CRM. Las tareas se corrigen aquí; lo demás se abre en Moodle. Son {pasos} pasos.',
      },
      {
        donde: anclaje('curso-resumen'),
        titulo: 'El curso de un vistazo',
        texto: 'Cuántos temas, actividades y alumnos tiene, cuánto queda por corregir y cuántas actividades están ocultas. El botón de la derecha lo abre en Moodle.',
      },
      {
        donde: anclaje('curso-tema'),
        titulo: 'Los temas',
        texto: 'Cada tema de Moodle con sus actividades. Pulsa el título para plegarlo o desplegarlo; si está oculto para los alumnos, lo dice.',
      },
      {
        donde: anclaje('curso-por-corregir'),
        titulo: 'Por corregir',
        texto: 'Los temas con alguna entrega sin nota llevan esta marca: ábrelos primero.',
      },
      {
        donde: anclaje('curso-actividades'),
        titulo: 'Las actividades',
        texto: 'Cada una con su tipo y sus fechas, y si está oculta o con restricciones. En las tareas, cuántas hay por corregir: «Corregir» o «Ver» la abre aquí. Lo demás, «Moodle».',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Productos › Formaciones (la lista) ────────────────────────────────────
  formaciones: {
    id: 'formaciones',
    rutas: ['/products/formaciones'],
    titulo: 'Formaciones',
    // El de la pantalla (`SIN_ENTRADA` del menú): editar o crear productos.
    permiso: ['products.edit', 'products.create'],
    pantalla: [
      'modules/products/pages/FormacionesPage.tsx',
      'modules/products/components/ModulosFueraDeOrden.tsx',
      'modules/products/components/AccesoAlumnosCampus.tsx',
    ],
    pasos: [
      {
        titulo: 'Las formaciones',
        texto: 'Las formaciones del catálogo de un campus, con sus módulos, horas, precio y tutoras: los módulos son los que imprime el diploma. Son {pasos} pasos.',
      },
      {
        donde: anclaje('formaciones-nueva'),
        permiso: 'products.create',
        titulo: 'Nueva formación',
        texto: 'Crea una en el campus elegido y abre su ficha para ponerle los datos, los módulos y las tutoras.',
      },
      {
        donde: anclaje('formaciones-fuera-de-orden'),
        permiso: 'products.ordenar_modulos',
        titulo: 'Módulos fuera de orden',
        texto: 'Las formaciones de tus campus con los módulos numerados como antes. «Ordenar 1…n» los renumera sin cambiar qué módulo va antes de cuál.',
      },
      {
        donde: anclaje('formaciones-acceso'),
        permiso: 'products.edit',
        titulo: 'Tiempo de acceso',
        texto: 'Cuántos meses tienen acceso los alumnos de cada tipo de formación cuando la formación no tiene fecha de fin ni duración. Vacío: el de serie.',
      },
      {
        donde: anclaje('formaciones-cifras'),
        permiso: 'products.alumnos',
        titulo: 'Los alumnos',
        texto: 'Los activos, con impago y de baja del campus. «Ordenar» pone primero las formaciones con más activos o con más impagos.',
      },
      {
        donde: anclaje('formaciones-lista'),
        titulo: 'La lista',
        texto: 'Cada formación con sus horas, módulos, modalidad y precio; búscala por nombre en la caja de arriba. Pulsa una para abrir su ficha.',
      },
      {
        donde: anclaje('formaciones-desbloqueo'),
        // Como el servidor (`GET /products/formaciones/desbloqueo`).
        permiso: 'moodle.crear_cursos',
        titulo: 'Otros días en Moodle',
        texto: 'Algún módulo se desbloquea en Moodle otros días que en su ficha, según lo último leído. En la ficha eliges: «Llevar a Moodle» lo del CRM o «Traer lo de Moodle».',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Productos › la ficha de un producto ───────────────────────────────────
  'ficha-producto': {
    id: 'ficha-producto',
    rutas: ['/products/:id'],
    titulo: 'Ficha del producto',
    // Como el menú y el servidor (`GET /products/:id`).
    permiso: 'products.view',
    pantalla: ['modules/products/pages/ProductDetailPage.tsx', 'modules/products/components/DossierPanel.tsx'],
    pasos: [
      {
        titulo: 'La ficha del producto',
        texto: 'Lo que hay que saber de un curso antes de ofrecerlo: sus datos, las plazas, la web y el dossier. Son {pasos} pasos.',
      },
      {
        donde: anclaje('producto-datos'),
        titulo: 'Los datos',
        texto: 'Precio, duración, horas, módulos, modalidad y fecha de inicio, si los tiene.',
      },
      {
        donde: anclaje('producto-convocatoria'),
        titulo: 'Convocatoria',
        texto: 'Las plazas libres y el cierre. Míralo antes de cada envío: las ocupadas salen de las ventas y en rojo avisa si está llena o cerrada.',
      },
      {
        donde: anclaje('producto-landing'),
        titulo: 'La web del curso',
        texto: 'La página pública del curso, para mandársela al alumno.',
      },
      {
        donde: anclaje('producto-secciones'),
        titulo: 'Lo que cuenta la web',
        texto: 'Presentación, objetivos, temario, profesorado y lo demás, traído de la web. Si no hay nada, dice dónde configurarlo.',
      },
      {
        donde: anclaje('producto-dossier'),
        // Como el servidor (`GET /dossiers/product/:productId/history`).
        permiso: 'dossiers.view',
        titulo: 'El dossier',
        texto: 'El PDF del curso: «Ver» lo abre aquí y «Descargar» lo baja. Las versiones anteriores quedan en el historial; nunca se borran.',
      },
      {
        donde: anclaje('producto-subir'),
        permiso: 'dossiers.upload',
        titulo: 'Subir uno nuevo',
        texto: 'Arrastra aquí el PDF (hasta 20 MB) y pulsa «Subir»: pasa a ser el activo y el anterior queda en el historial.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },
};
