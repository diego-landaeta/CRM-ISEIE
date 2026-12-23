import { conPantalla } from '../../shared/config/modulosPantalla.js';
import { enPantallaDeCentro, enPantallaDeCampus } from './diploma-confirmacion.campus.js';
/*
  Confirmación de datos del diploma (#768) · el interruptor.

  APAGADO DE SERIE. Sin DIPLOMA_CONFIRMACION_ACTIVA=1 nada de este módulo hace
  nada: no se crea ninguna fila, no sale ningún correo, los enlaces no abren y
  la emisión de diplomas sigue exactamente como hoy.

    DIPLOMA_CONFIRMACION_ACTIVA          1/true para encenderlo.
    DIPLOMA_CONFIRMACION_CENTROS         campus de Certifex en los que va
                                         («ISEIH,PSIKO»), separados por comas.
                                         Vacío = en todos. Así se prueba en uno.
    DIPLOMA_CONFIRMACION_DIAS            días que tiene el alumno (7, decidido).
    DIPLOMA_CONFIRMACION_INTENTOS        envíos con errores que admite el enlace (5).
    DIPLOMA_CONFIRMACION_ENVIAR_CORREO   1 para que el correo salga DE VERDAD.
                                         Por defecto NO: se arma, se apunta como
                                         simulado y a quien lo pidió se le da el
                                         enlace para probarlo. Encender solo cuando
                                         Manuel/Diego den el OK a que salga solo.
    DIPLOMA_CONFIRMACION_AUTO            1 para pedirla SOLA cuando Moodle avisa de
                                         que el alumno terminó el curso con todo
                                         corregido (plugin local_crm 1.14.0, paso 1).
                                         Sin él, se pide a mano como hasta ahora.

  Encendido en un campus, ese campus ya no emite sin la confirmación del alumno
  (o sin que hayan pasado los 7 días): lo mira `prepararEmision` de Certifex.

  Se leen en cada llamada, no al cargar el módulo: las pruebas los cambian y un
  `pm2 restart --update-env` no tiene que adivinar nada.
*/

const si = (v) => ['1', 'true', 'si', 'sí', 'yes'].includes(String(v || '').trim().toLowerCase());

/** Lo de la pantalla para ese campus de Certifex si hay; si no, `delServidor()`. */
const deCentro = (centro, columna, delServidor) => {
  const v = centro ? enPantallaDeCentro(centro, columna) : undefined;
  return v !== undefined ? v : delServidor();
};

export const activa = () => conPantalla('DIPLOMA_CONFIRMACION_ACTIVA', () => si(process.env.DIPLOMA_CONFIRMACION_ACTIVA));

/** `DIPLOMA_CONFIRMACION_AUTO` del servidor (el valor de serie de «va sola»). */
export const automaticaDelServidor = () => si(process.env.DIPLOMA_CONFIRMACION_AUTO);

/**
 * ¿Se pide sola cuando Moodle avisa de que terminó? Además hace falta `activa()`.
 * Con `projectId` (el campus del CRM del aviso), lo de su bloque «Diplomas».
 */
export const automatica = (projectId = null) => {
  if (!activa()) return false;
  const v = projectId ? enPantallaDeCampus(projectId, 'automatica') : undefined;
  return v !== undefined ? v : automaticaDelServidor();
};

const compacto = (s) => String(s || '').trim().toUpperCase();

/** Los campus de Certifex de DIPLOMA_CONFIRMACION_CENTROS (vacía = en todos). */
export function centrosDeLaLista() {
  return String(process.env.DIPLOMA_CONFIRMACION_CENTROS || '')
    .split(',').map(compacto).filter(Boolean);
}

/** Lo que dice el servidor para ese campus de Certifex: en la lista, o en todos si está vacía. */
function activaEnDelServidor(centro) {
  const lista = centrosDeLaLista();
  if (!lista.length) return true;
  return lista.includes(compacto(centro));
}

/**
 * ¿Va la confirmación en este campus de Certifex? Con el interruptor apagado,
 * nunca. Si no, lo de su bloque «Diplomas»; y si no hay, la lista del `.env`.
 */
export function activaEn(centro) {
  if (!activa()) return false;
  return deCentro(centro, 'confirmacion', () => activaEnDelServidor(centro));
}

export const entero = (v, def, min, max) => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};

/** Los de siempre y sus límites (los mismos que comprueba la pantalla). */
export const POR_DEFECTO = Object.freeze({ dias: 7, intentos: 5 });
export const LIMITES = Object.freeze({ dias: [1, 60], intentos: [1, 50] });

export const diasDelServidor = () => entero(process.env.DIPLOMA_CONFIRMACION_DIAS, null, ...LIMITES.dias);
export const intentosDelServidor = () => entero(process.env.DIPLOMA_CONFIRMACION_INTENTOS, null, ...LIMITES.intentos);
export const enviarCorreoDelServidor = () => si(process.env.DIPLOMA_CONFIRMACION_ENVIAR_CORREO);

export const diasDePlazo = (centro = null) => deCentro(centro, 'dias', () => diasDelServidor() ?? POR_DEFECTO.dias);
export const intentosMaximos = (centro = null) => deCentro(centro, 'intentos', () => intentosDelServidor() ?? POR_DEFECTO.intentos);
export const enviarCorreo = (centro = null) => deCentro(centro, 'enviar_correo', enviarCorreoDelServidor);
