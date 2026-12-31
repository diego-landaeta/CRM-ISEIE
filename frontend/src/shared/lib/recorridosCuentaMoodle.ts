import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * EL RECORRIDO DE «CUENTA DE MOODLE POR CAMPUS» (CRM#1263 / CRM-ISEIE#882), dentro
 * de la ficha de una persona (Configuración › Usuarios). Diego, 01/12: «hay muchas
 * cosas que las gestoras no entienden»: para qué sirve enlazar la cuenta, cuándo
 * hace falta y qué cambia.
 *
 * El mismo modelo que `recorridosCobros.ts`, que es donde se registra. Solo
 * importa TIPOS de allí (sin ciclo de módulos). Se abre con «Ver recorrido» en el
 * propio bloque (la ficha tapa la cabecera) y no se abre solo. IGUAL EN LOS DOS CRM:
 * mismos ids, anclajes y textos.
 */

export type IdRecorridoCuentaMoodle = 'cuenta-moodle';

type RecorridoCuentaMoodle = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoCuentaMoodle };

export const RECORRIDOS_CUENTA_MOODLE: Record<IdRecorridoCuentaMoodle, RecorridoCuentaMoodle> = {
  'cuenta-moodle': {
    id: 'cuenta-moodle',
    rutas: [],
    titulo: 'La cuenta de Moodle de una persona',
    permiso: 'users.edit',
    pantalla: ['modules/moodle/components/CuentaMoodlePorCampus.tsx'],
    pasos: [
      {
        titulo: 'Para qué sirve',
        texto: 'Para que «Mi campus» enseñe a esa persona sus cursos, tareas y dudas, el CRM tiene que saber cuál es su cuenta en el Moodle de cada campus. Normalmente la encuentra sola por su correo. Son {pasos} pasos.',
      },
      {
        donde: anclaje('cuenta-moodle-estado'),
        titulo: 'Los tres estados',
        texto: 'Enlazada: el CRM ya sabe cuál es su cuenta. Pendiente: su correo del CRM no es usuario de ese campus. Sin cuenta: aún no se ha comprobado.',
      },
      {
        titulo: 'Cuándo hace falta tocarlo',
        texto: 'Solo si en Moodle usa otro correo distinto al del CRM, o si sale Pendiente o Sin cuenta y ya da clase en ese campus. Si está Enlazada y todo va bien, no hagas nada.',
      },
      {
        donde: anclaje('cuenta-moodle-buscar'),
        titulo: 'Buscar su cuenta',
        texto: 'Escribe su nombre, su usuario o el correo con el que entra a Moodle y pulsa «Buscar». Solo vale la cuenta con la que da clase en ese campus. Al pulsar «Enlazar», el CRM pide confirmar antes de guardar.',
      },
      {
        titulo: 'La cuenta de administración',
        texto: 'Si es la cuenta de administración del sitio, sale un aviso y solo se enlaza si marcas que lo confirmas. Responderá y corregirá desde Moodle; si activas «Que pueda responder y corregir desde el CRM», también desde aquí, en los cursos donde da clase.',
      },
      {
        donde: anclaje('cuenta-moodle-desenlazar'),
        titulo: 'Desenlazar',
        texto: 'Si la cuenta enlazada no es la suya, desenlázala: el CRM olvida esa cuenta y vuelve a buscar por su correo. Tanto enlazar como desenlazar quedan en el Registro, con quién y cuándo.',
      },
      { titulo: 'Y listo', texto: FINAL },
    ],
  },
};
