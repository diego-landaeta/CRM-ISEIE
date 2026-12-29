import { query } from '../../shared/config/db.js';
import { getLocal } from '../../shared/services/localStorage.service.js';
import { obtenerArchivo } from './admision.archivos.js';
import { generarContrato, PLANTILLAS } from './admision.contrato.pdf.js';
import { guardarDocumento } from './admision.service.js';

/**
 * El contrato no se guarda: se guarda con qué se hace (`contrato_generado`: la plantilla, la
 * fecha y lo que rellenó el alumno) y se monta al abrirlo. Solo si sale IGUAL que el que
 * mandó la web, palabra por palabra. Si no (la web cambió las cláusulas, otro idioma), el
 * PDF que llegó se queda como documento: el CRM no enseña un contrato distinto del firmado.
 */
const CAMPOS = { nombre: 'form_nombre', apellidos: 'apellidos', docTipo: 'doctipo', docNumero: 'docnumero',
  direccion: 'form_direccion', ciudad: 'ciudad', pais: 'form_pais', cp: 'cp', programa: 'programa' };

// La web manda la firma como `data:application/octet-stream` (28/12/2026): lo que dice si es
// una imagen son sus primeros bytes, no el tipo que declara.
const enImagen = (v) => {
  const r = typeof v === 'string' && /^data:[^,]{0,100};base64,(.+)$/is.exec(v.trim());
  const b = r ? Buffer.from(r[1], 'base64') : null;
  return b && ['89504e47', 'ffd8ff'].some((inicio) => b.toString('hex', 0, 4).startsWith(inicio)) ? b : null;
};

async function textoDelPdf(buffer) {
  const { default: leer } = await import('pdf-parse/lib/pdf-parse.js');
  return (await leer(buffer)).text.replace(/\s+/g, '');
}

/** Con qué se rehace ese contrato, o null si no sale igual. */
export async function reconocerContrato(envio, pdf) {
  const firma = enImagen(envio?.firma);
  if (!firma) return null;
  const campos = Object.fromEntries(Object.entries(envio).map(([k, v]) => [k.toLowerCase(), v]));
  const datos = Object.fromEntries(Object.entries(CAMPOS).map(([a, de]) => [a, String(campos[de] ?? '')]));
  try {
    const original = await textoDelPdf(pdf);
    const f = /EnValenciaa(\d\d)de(\p{L}+)de(\d{4})/u.exec(original);
    if (!f) return null;
    for (const { clave, meses } of Object.values(PLANTILLAS)) {
      const mes = meses.indexOf(f[2]) + 1;
      if (!mes) continue;
      const hecho = { plantilla: clave, fecha: `${f[3]}-${String(mes).padStart(2, '0')}-${f[1]}`, datos };
      if (await textoDelPdf(await generarContrato({ ...hecho, firma })) === original) return hecho;
    }
  } catch { /* un PDF que no se lee o una letra que no cabe en la fuente: se queda el que llegó */ }
  return null;
}

/** El PDF del contrato de una matrícula, con la firma que mandó el alumno. */
export async function contratoAlMomento(m) {
  const firma = enImagen(m.datos_admision?.firma) || (m.firma_key ? (await getLocal(m.firma_key)).buffer : null);
  return generarContrato({ ...m.contrato_generado, firma });
}

/**
 * Los contratos que llegaron antes (28/12/2026) y siguen como PDF en `datos_admision`.
 * Lo usa scripts/contratos-de-admision.mjs. `aplicar`: los apunta, sin borrar nada.
 * `quitarPdf`: además quita el PDF del envío, solo en los que salen iguales.
 */
export async function pasarContratos({ aplicar = false, quitarPdf = false, projectId = null } = {}) {
  const { rows } = await query(
    `SELECT id FROM matriculas
      WHERE contrato_key IS NULL AND datos_admision->>'contrato' LIKE 'data:%'
        AND ($1::int IS NULL OR project_id = $1)
      ORDER BY id`, [projectId]);
  const iguales = [];
  const distintos = [];
  const fallidos = [];
  for (const { id } of rows) {
    try {
      // De una en una: cada contrato puede pesar 10 MB en texto.
      const { rows: [m] } = await query('SELECT id, project_id, datos_admision FROM matriculas WHERE id = $1 AND contrato_key IS NULL', [id]);
      if (!m) continue;
      const archivo = await obtenerArchivo(m.datos_admision.contrato);
      const hecho = archivo.ext === 'pdf' ? await reconocerContrato(m.datos_admision, archivo.buffer) : null;
      if (hecho && aplicar) {
        await query(
          `UPDATE matriculas SET contrato_generado = $2${quitarPdf ? ", datos_admision = datos_admision - 'contrato'" : ''}
            WHERE id = $1`, [id, JSON.stringify(hecho)]);
      }
      if (!hecho && aplicar) await guardarDocumento(m, 'contrato', archivo);
      (hecho ? iguales : distintos).push(id);
    } catch (err) {
      fallidos.push({ id, motivo: err.isOperational ? err.message : `Fallo al pasarlo: ${err.message}` });
    }
  }
  return { encontrados: rows.length, iguales, distintos, fallidos };
}
