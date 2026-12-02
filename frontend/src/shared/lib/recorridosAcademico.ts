import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * LOS RECORRIDOS DEL ÁREA ACADÉMICA QUE PIDIÓ LA PRUEBA DE UX DEL 28/11 (CRM-ISEIE#885,
 * gemela de CRM#1266): dos pantallas nuevas que no se entendían solas. Mismos pasos
 * y mismo texto que en el 360; solo cambia la ruta de la ficha (`/products/...`).
 *
 *  · Supervisión de tutores (#823): la pestaña de «Mi campus» de quien tiene
 *    `tutores.supervisar`. Solo para mirar: responder y corregir sigue siendo de
 *    cada tutora. Se ofrece en la misma ruta que «Mi campus» (la pestaña va en
 *    `?vista=supervision`), y la pantalla enseña su «Ver recorrido» en esa pestaña.
 *  · La ficha de una formación (#767 / #812): datos, módulos, «se
 *    desbloquea a los X días», tutoras y alumnos, y su curso de Moodle.
 *
 * DE DÓNDE CUENTAN LOS DÍAS DEL DESBLOQUEO. El CRM manda cada sección con `dias` y
 * sin `desde` (backend `formacion.moodle.js`, `datosDelCurso`), y el plugin
 * local_crm pone entonces la «Fecha relativa» (`availability_relativedate`) con
 * `s = 1`: desde la FECHA DE INICIO DEL CURSO en Moodle, no desde la matrícula de
 * cada alumno (`s = 3`, que el CRM nunca manda). Esa fecha de inicio es el «Inicio»
 * de la ficha (`inicio: marcaDeDia(formacion.fecha_inicio)`); sin él, el curso
 * nuevo empieza el día en que se crea y el que ya existe se queda con la suya.
 * «Guardar» lo deja en el CRM; a Moodle llega con «Crear / Actualizar en Moodle».
 *
 * El mismo modelo que `recorridosCobros.ts`, que es donde se registran. Solo
 * importa TIPOS de `recorridosCobros` (se borran al compilar): sin ciclo.
 */

export type IdRecorridoAcademico =
  | 'supervision-tutores'
  | 'ficha-formacion';

type RecorridoAcademico = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoAcademico };

export const RECORRIDOS_ACADEMICO: Record<IdRecorridoAcademico, RecorridoAcademico> = {
  // ─── Mi campus › Supervisión de tutores ─────────────────────────────────────
  'supervision-tutores': {
    id: 'supervision-tutores',
    rutas: ['/mis-cursos/campus'],
    titulo: 'Supervisión de tutores',
    permiso: 'tutores.supervisar',
    pantalla: ['modules/tutores/pages/MiCampusPage.tsx', 'modules/tutores/components/SupervisionTutores.tsx'],
    pasos: [
      {
        titulo: 'Supervisión de tutores',
        texto: 'Aquí ves a los tutores de tus campus y lo que tienen entre manos, sin tocar nada. Está en «Mi campus», en la pestaña «Supervisión de tutores». Son {pasos} pasos.',
      },
      {
        donde: anclaje('supervision-lista'),
        titulo: 'Los tutores',
        texto: 'Cada tutor con sus consultas abiertas, sus tareas y lo que le falta por desarrollar. Si son más de seis, arriba puedes buscar por nombre, correo o campus. Pulsa uno para ver lo suyo.',
      },
      {
        donde: anclaje('supervision-elegido'),
        titulo: 'El tutor elegido',
        texto: 'Su carga, sus consultas y alumnos y, en «Su campus», lo que tiene por responder y por corregir, leído de Moodle. «Actualizar» lo vuelve a leer.',
      },
      {
        donde: anclaje('supervision-secciones'),
        titulo: 'Su campus y sus tareas',
        texto: '«Su campus»: sus cursos y lo que prepara en Moodle. «Sus tareas»: lo que tiene abierto en su tablero, con lo que vence y el último comentario.',
      },
      {
        donde: anclaje('supervision-solo-lectura'),
        titulo: 'Solo para mirar',
        texto: 'Responder y corregir sigue siendo de cada tutora: desde aquí solo se mira. Lo que abras en Moodle se abre con tu propia cuenta.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },

  // ─── Productos › Formaciones › la ficha ─────────────────────────────────────
  'ficha-formacion': {
    id: 'ficha-formacion',
    rutas: ['/products/formaciones/:id'],
    titulo: 'Ficha de la formación',
    // El de la pantalla (`SIN_ENTRADA` del menú): editar o crear productos.
    permiso: ['products.edit', 'products.create'],
    pantalla: ['modules/products/pages/FormacionEditorPage.tsx'],
    pasos: [
      {
        titulo: 'La ficha de la formación',
        texto: 'Sus datos, sus módulos, quién la imparte y su curso de Moodle, en una pantalla. «Guardar», arriba, lo deja todo en el CRM. Son {pasos} pasos.',
      },
      {
        donde: anclaje('formacion-datos'),
        titulo: 'Datos',
        texto: 'Nombre, tipo, horas, modalidad, precio y fechas. Horas vacías: las de la regla del tipo. El tipo «propuesto por el nombre» se graba al guardar. El «Inicio» es también el inicio del curso en Moodle.',
      },
      {
        donde: anclaje('formacion-modulos'),
        titulo: 'Módulos',
        texto: 'Los que imprime el diploma y, en Moodle, una sección por módulo. Se ordenan con las flechas; la papelera lo quita.',
      },
      {
        donde: anclaje('formacion-desbloqueo'),
        titulo: 'Se desbloquea a los X días',
        texto: 'Cuándo puede abrir el alumno ese módulo: los días cuentan desde el inicio del curso en Moodle, que es el «Inicio» de arriba, no desde la matrícula de cada alumno. Vacío: abierto desde el principio. Llega a Moodle con «Actualizar en Moodle», abajo.',
      },
      {
        donde: anclaje('formacion-tutoras'),
        titulo: 'Tutoras y alumnos',
        texto: 'Quién la imparte: con «Gestionar colaboraciones» se añaden y se quitan aquí (quitar una con comisiones la cierra con fecha, no la borra). Debajo, sus alumnos.',
      },
      {
        donde: anclaje('formacion-moodle'),
        titulo: 'Curso de Moodle',
        texto: 'El curso unido. «Crear en Moodle» o «Actualizar en Moodle» manda lo guardado: nombre, fechas y una sección por módulo con sus días. Antes enseña qué cambiará y si en Moodle tocaron los días a mano. También se une a mano en «Cursos de Moodle».',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },
};
