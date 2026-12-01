import { query } from '../../shared/config/db.js';
/*
  Factura automática con formulario de datos fiscales (#452) · el interruptor.

  APAGADO DE SERIE. Sin FACTURA_AUTOMATICA_ACTIVA=1 nada de este módulo hace
  nada: no se crea ninguna fila, no sale ningún correo y el cobro sigue el
  camino de hoy (en el 360, a la cola; en ISEIE, lo que ya hacía).

    FACTURA_AUTOMATICA_ACTIVA     1/true para encenderlo.
    FACTURA_AUTOMATICA_CAMPUS     ids o slugs de los campus en los que va,
                                  separados por comas («3,iseih»). Vacío = en
                                  todos. Así se puede probar en uno solo.
    FACTURA_AUTOMATICA_DIAS       días que tiene el alumno para contestar (7).
    FACTURA_AUTOMATICA_INTENTOS   envíos con errores que admite el enlace (5).
    FACTURA_AUTOMATICA_ENVIAR_PDF 0 para que la factura se emita pero NO se le
                                  mande en PDF al alumno (por defecto sí).

  Se leen en cada llamada, no al cargar el módulo: las pruebas los cambian y
  un `pm2 restart --update-env` no tiene que adivinar nada.
*/

const si = (v) => ['1', 'true', 'si', 'sí', 'yes'].includes(String(v || '').trim().toLowerCase());

export const activa = () => si(process.env.FACTURA_AUTOMATICA_ACTIVA);

function campusDeLaLista() {
  return String(process.env.FACTURA_AUTOMATICA_CAMPUS || '')
    .split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
}

/**
 * ¿Va la factura automática en este campus? `proyecto` es `{ id, slug }` (o
 * solo el id). Con el interruptor apagado, nunca.
 */
export function activaEn(proyecto) {
  if (!activa()) return false;
  const lista = campusDeLaLista();
  if (!lista.length) return true;
  const id = typeof proyecto === 'object' ? proyecto?.id : proyecto;
  const slug = typeof proyecto === 'object' ? String(proyecto?.slug || '').toLowerCase() : '';
  return lista.includes(String(id)) || (slug && lista.includes(slug));
}

const entero = (v, def, min, max) => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};

export const diasDePlazo = () => entero(process.env.FACTURA_AUTOMATICA_DIAS, 7, 1, 60);
export const intentosMaximos = () => entero(process.env.FACTURA_AUTOMATICA_INTENTOS, 5, 1, 50);
/**
 * FACTURA_ENVIO_REVISION_ADMIN=1 (Diego, 25/11, ISEIE): la factura automática
 * NO se le manda al alumno ni se le pide el formulario. Sale con los datos que
 * cargó la gestora en la ficha y queda «Por enviar» en Facturación, para que
 * administración la verifique y la envíe. Apagado (de serie), como hasta hoy.
 */
export const revisionAdmin = () => si(process.env.FACTURA_ENVIO_REVISION_ADMIN);

export const enviarPdf = () => String(process.env.FACTURA_AUTOMATICA_ENVIAR_PDF ?? '1').trim() !== '0';


// ── Con ajuste desde la pantalla (#835, gemela de CRM#1202): la base de datos manda si hay
// fila/columna guardada; si no, se usa exactamente la lógica de arriba (el
// .env o el valor de serie). Se lee fresco en cada llamada, igual que el resto.

async function filaCampus(projectId) {
  const { rows } = await query(
    `SELECT activo FROM factura_automatica_campus WHERE project_id = $1`,
    [projectId]
  );
  return rows[0] || null;
}

async function ajustesGlobales() {
  const { rows } = await query(
    `SELECT dias, enviar_pdf, revision_admin FROM ajustes_facturacion WHERE id = 1`
  );
  return rows[0] || {};
}

/** Como activaEn(), pero mira primero el interruptor por campus guardado desde la pantalla. */
export async function activaEnConDb(proyecto) {
  const id = typeof proyecto === 'object' ? proyecto?.id : proyecto;
  const fila = id ? await filaCampus(id) : null;
  if (fila) return fila.activo;
  return activaEn(proyecto);
}

export async function diasDePlazoConDb() {
  const { dias } = await ajustesGlobales();
  return dias ?? diasDePlazo();
}

export async function enviarPdfConDb() {
  const { enviar_pdf: enviarPdfGuardado } = await ajustesGlobales();
  return enviarPdfGuardado ?? enviarPdf();
}

export async function revisionAdminConDb() {
  const { revision_admin: revisionAdminGuardado } = await ajustesGlobales();
  return revisionAdminGuardado ?? revisionAdmin();
}

