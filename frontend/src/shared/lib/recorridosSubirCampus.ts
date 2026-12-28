import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * EL RECORRIDO DE «SUBIR AL CAMPUS» (Diego, 14/12: «créale su tutorial», para las
 * tutoras redactoras como José Bolaños). Cómo se elige el curso y el módulo, qué
 * se puede subir y qué ve el alumno.
 *
 * Los módulos y el formulario solo salen al elegir un curso, así que esos pasos
 * van centrados (sin anclaje): se explican aunque aún no se haya elegido nada.
 * IGUAL EN LOS DOS CRM: mismos ids, anclajes, textos y ruta (/moodle/subir).
 */

export type IdRecorridoSubirCampus = 'subir-campus';

type RecorridoSubirCampus = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoSubirCampus };

export const RECORRIDOS_SUBIR_CAMPUS: Record<IdRecorridoSubirCampus, RecorridoSubirCampus> = {
  'subir-campus': {
    id: 'subir-campus',
    rutas: ['/moodle/subir'],
    titulo: 'Subir al campus',
    permiso: 'moodle.subir_contenido',
    pantalla: ['modules/moodle/pages/SubirContenidoPage.tsx'],
    pasos: [
      {
        titulo: 'Qué es esta pantalla',
        texto: 'Desde aquí se monta el contenido de los cursos de Moodle sin entrar en el campus: archivos, vídeos, tareas y más, cada cosa en su módulo. Son {pasos} pasos.',
      },
      {
        donde: anclaje('subir-campus-curso'),
        titulo: 'Elige el campus y el curso',
        texto: 'Primero el campus (solo salen los que tienen su Moodle conectado). Luego escribe parte del nombre del curso y púlsalo. Salen también los cursos ocultos.',
      },
      {
        titulo: 'Los módulos del curso',
        texto: 'Al pulsar el curso salen sus módulos, en orden, con lo que ya tiene cada uno. En el módulo donde va lo nuevo, pulsa «Añadir». Con «Cambiar de curso» vuelves a la lista.',
      },
      {
        titulo: 'Qué se puede subir',
        texto: 'Archivo (PDF, Word, PowerPoint…), Vídeo (un archivo o un enlace de YouTube o Vimeo), Enlace, Página (un texto para leer en el campus), Tarea (el alumno entrega algo, con fecha si quieres), H5P y SCORM.',
      },
      {
        titulo: 'Nombre, descripción y archivo',
        texto: 'Ponle el nombre que verá el alumno. En una tarea, las instrucciones dicen qué tiene que entregar. Un vídeo largo pesa mucho: si ya está en YouTube o Vimeo, mejor el enlace.',
      },
      {
        titulo: 'Visible ya u oculto',
        texto: '«Visible para los alumnos ya»: lo ven en cuanto se sube. Si lo desmarcas, queda oculto hasta que lo revise quien lleva el curso. Pulsa «Subir al campus» y espera a que termine la barra.',
      },
      {
        titulo: 'Lo subido desde el CRM',
        texto: 'Debajo de los módulos, «Subido desde el CRM» lista lo último que se ha subido a ese curso desde aquí: qué, a qué módulo, quién y cuándo.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },
};
