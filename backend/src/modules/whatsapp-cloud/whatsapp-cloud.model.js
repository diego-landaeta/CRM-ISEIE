import crypto from 'node:crypto';
import { query } from '../../shared/config/db.js';
import { saveLocal } from '../../shared/services/localStorage.service.js';
import { extensionDe, enUtf8 } from '../whatsapp/media.service.js';

/**
 * Guarda el fichero de un adjunto bajado de Meta y lo engancha al mensaje por su
 * wa_id. Se escribe en la misma carpeta que los adjuntos de Evolution
 * (whatsapp/<instancia>/…), para que el endpoint que ya los sirve valga igual.
 *
 * El nombre del fichero es imprevisible a propósito: se sirve con sesión, pero
 * si algún día se expone la carpeta, que no se pueda adivinar.
 */
export async function guardarAdjunto({ instancia, buffer, mime, nombreOriginal }) {
  const ext = extensionDe(mime, nombreOriginal);
  const nombre = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  const ruta = `whatsapp/${instancia}/${nombre}`;
  await saveLocal(ruta, buffer);
  return { ruta, nombre };
}

/** Engancha el adjunto ya guardado al mensaje (por wa_id). */
export async function adjuntarMedia(waId, { ruta, mime, nombreArchivo }) {
  if (!waId) return 0;
  const { rowCount } = await query(
    `UPDATE wa_mensajes
        SET media_url = $2,
            media_mime = COALESCE($3, media_mime),
            nombre_archivo = COALESCE($4, nombre_archivo)
      WHERE wa_id = $1 AND media_url IS NULL`,
    [waId, ruta, mime || null, nombreArchivo ? enUtf8(nombreArchivo) : null],
  );
  return rowCount;
}
