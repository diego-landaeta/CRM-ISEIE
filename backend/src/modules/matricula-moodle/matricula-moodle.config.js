/*
  Matrícula automática en Moodle (#767) · el interruptor.

  APAGADO DE SERIE. Sin MATRICULA_MOODLE_ACTIVA=1 nada de este módulo hace
  nada: un cobro no programa ninguna matrícula, borrar una venta no toca
  ninguna tabla nueva y el trabajo de cada hora no arranca. Por eso se puede
  desplegar el código antes que la migración 311 (289 en el 360); encenderlo, NO.

    MATRICULA_MOODLE_ACTIVA     1/true para encenderlo.
    MATRICULA_MOODLE_CAMPUS     ids o slugs de los campus en los que va,
                                separados por comas («3,iseih»). Vacío = en
                                todos. Así se puede probar en uno solo.
    MATRICULA_MOODLE_INTENTOS   vueltas con fallo antes de darla por fallida
                                y avisar a administración (5).
    MATRICULA_MOODLE_HORA       hora de Madrid a la que se programa el día
                                anterior al inicio (8 → 08:00).

  Se leen en cada llamada, no al cargar el módulo: las pruebas los cambian y
  un `pm2 restart --update-env` no tiene que adivinar nada.

  FASE 1: el trabajo NO llama a Moodle. Comprueba que la matrícula se puede
  hacer (alumno con correo, curso de Moodle en el producto), la deja «lista» y
  avisa por la campana para que administración la haga a mano. Crear el
  usuario y matricular con el plugin `local_crm` es la fase 2
  (`matricula-moodle.service.js`, `hacerEnMoodle`).
*/

/*
  CRM-ISEIE#840 (gemela de CRM#1207): desde la pantalla, campus a campus
  (Integraciones › Moodle › «Ajustes del campus», `moodleAjustesCampus.js`).
  Lo puesto allí manda; si un campus no tiene nada, el `.env` de arriba, como
  antes (queda de reserva); y si tampoco, apagado. Se sigue leyendo en cada
  llamada: un cambio en la pantalla vale en la siguiente vuelta, sin reiniciar.
*/
import {
  ajusteDelCampus, campusConAjuste, listaDeCampusDelServidor, siNo,
} from '../../shared/config/moodleAjustesCampus.js';

/** ¿El `.env` enciende la matrícula (en los campus de su lista)? */
export const activaEnElServidor = (env = process.env) => siNo(env.MATRICULA_MOODLE_ACTIVA) === true;

/**
 * ¿Hay matrícula automática en ALGÚN campus? La preguntan el cobro y la vuelta
 * de cada hora antes de hacer ninguna consulta: apagada en el `.env` y en todos
 * los campus de la pantalla, no se hace nada (ni una consulta de más).
 */
export const activa = (env = process.env) => activaEnElServidor(env)
  || campusConAjuste('MATRICULA_MOODLE_ACTIVA').some(([, v]) => v === true);

/** ¿Va en ESE campus (`{ id, slug }` o un id)? Pantalla → `.env` (con su lista) → no. */
export const activaEnCampus = (campus, env = process.env) => ajusteDelCampus('MATRICULA_MOODLE_ACTIVA', campus, env) === true;

/** La lista de campus del interruptor del `.env`, en minúsculas. Vacía = todos. */
export function campusDeLaLista(env = process.env) {
  return listaDeCampusDelServidor(env);
}

/** Lo que dice la pantalla: los campus encendidos y los apagados en ella (ids). El resto, el `.env`. */
export function campusEnPantalla() {
  const filas = campusConAjuste('MATRICULA_MOODLE_ACTIVA');
  return {
    encendidos: filas.filter(([, v]) => v === true).map(([id]) => id),
    apagados: filas.filter(([, v]) => v === false).map(([id]) => id),
  };
}

const entero = (v, def, min, max) => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};

export const intentosMaximos = () => entero(process.env.MATRICULA_MOODLE_INTENTOS, 5, 1, 50);
/** La hora del servidor (`.env` o las 8). La de cada campus, con `horaDelCampus`. */
export const horaDelDiaAnterior = () => entero(process.env.MATRICULA_MOODLE_HORA, 8, 0, 23);

/** La hora de ESE campus: pantalla → `.env` → las 8. */
export const horaDelCampus = (campus, env = process.env) => ajusteDelCampus('MATRICULA_MOODLE_HORA', campus, env);

/** Los campus con su hora puesta en la pantalla: [[projectId, hora], …], enteros 0-23 (van dentro del SQL). */
export const horasEnPantalla = () => campusConAjuste('MATRICULA_MOODLE_HORA')
  .filter(([id, h]) => Number.isInteger(id) && Number.isInteger(h) && h >= 0 && h <= 23);

/** Zona de la oficina, como en Ventas (#693). Validada: va dentro del SQL. */
export const ZONA = /^[A-Za-z_+\-/]+$/.test(process.env.APP_TIMEZONE || '')
  ? process.env.APP_TIMEZONE : 'Europe/Madrid';

/*
  FASE 2 (#455): el trabajo SÍ llama a Moodle (`local_crm_matricular`, plugin
  1.12.0) cuando el campus tiene el plugin conectado, y el CRM manda al alumno
  su correo de bienvenida (decisión de Diego, 23/11). Sin plugin conectado,
  como en la fase 1: «lista» y aviso para hacerla a mano.

    MATRICULA_MOODLE_CORREO_EXISTENTES  1/true para mandar también el correo a
                                        quien YA tenía cuenta en el campus (sus
                                        cursos nuevos y «¿Has olvidado tu
                                        contraseña?»). APAGADO de serie: está
                                        por decidir (pregunta 3 de la #455). Al
                                        alumno nuevo se le manda siempre: sin
                                        ese correo no puede entrar.
*/
// Desde la #840, por campus: pantalla → `.env` → apagado.
export const correoExistentes = (campus = null, env = process.env) => ajusteDelCampus('MATRICULA_MOODLE_CORREO_EXISTENTES', campus, env) === true;
