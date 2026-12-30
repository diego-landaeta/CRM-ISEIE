import { ImapFlow } from 'imapflow';
import net from 'net';
import { logger } from '../utils/logger.js';
import { destinoSeguro } from './correo-destino.js';
import { opcionesImap } from './correo-entrante.service.js';
/**
 * Copia en «Enviados» por buzón (CRM-ISEIE#1056, gemela de CRM#1274).
 *
 * CRM#1274 guarda la copia en UN solo buzón global (del `.env`). Aquí se
 * generaliza a CUALQUIER buzón de los que ya conecta el panel (migración
 * 335/380): cada llamada recibe la conexión YA DESCIFRADA de un buzón
 * concreto (host/puerto/usuario/clave de LECTURA — el `APPEND` es un
 * comando IMAP, no de envío) y guarda ahí la copia del correo que se acaba
 * de mandar por su SMTP.
 *
 * Es lo accesorio de un envío: nunca lanza y nunca hace que el envío en sí
 * se reporte como fallido. Si la copia no se puede guardar, solo se
 * registra el aviso.
 */

/** RFC822 exige la hora en GMT, no en UTC. */
function fechaRFC(d) {
  return d.toUTCString().replace('GMT', '+0000');
}

function comoAsunto(asunto) {
  // RFC 2047: si el asunto tiene algo que no sea ASCII, va codificado en
  // base64 dentro de `=?UTF-8?B?...?=`, o los clientes lo muestran roto.
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7F]*$/.test(asunto || '')) return asunto || '';
  return `=?UTF-8?B?${Buffer.from(asunto || '', 'utf8').toString('base64')}?=`;
}

/** Construye el mensaje RFC822 crudo que se deja en Enviados. */
function comoMensaje({ de, deNombre, para, asunto, html, fecha, messageId }) {
  const cabeceras = [
    `From: ${deNombre ? `"${deNombre}" <${de}>` : de}`,
    `To: ${para}`,
    `Subject: ${comoAsunto(asunto)}`,
    `Date: ${fechaRFC(fecha instanceof Date ? fecha : new Date(fecha))}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/html; charset=UTF-8`,
    `Content-Transfer-Encoding: 8bit`,
  ];
  // Se conserva el Message-ID del envío real para que el cliente de correo
  // pueda enlazar esta copia con la conversación, no con un mensaje suelto.
  if (messageId) cabeceras.push(`Message-ID: ${messageId}`);
  return `${cabeceras.join('\r\n')}\r\n\r\n${html || ''}`;
}

/** La carpeta de Enviados del buzón: la que esté marcada `\Sent`, nunca un nombre fijo. */
async function carpetaDeEnviados(cliente) {
  for (const buzon of await cliente.list()) {
    if (buzon.specialUse === '\\Sent' || /^(sent|enviados)$/i.test(buzon.name)) {
      return buzon.path;
    }
  }
  return null;
}

/**
 * Deja una copia del correo en la carpeta «Enviados» de ESTE buzón, por IMAP.
 *
 * `buzon` es la conexión ya descifrada (`descifrarConexion`): usa su
 * `host`/`puerto`/`usuario`/`clave` de LECTURA. Devuelve `true`/`false` y
 * nunca lanza.
 */
export async function guardarEnEnviadosDelBuzon(buzon, { de, deNombre, para, asunto, html, fecha, messageId } = {}) {
  if (!buzon?.host || !buzon?.usuario || !buzon?.clave) return false;

  // Puerto e IP, antes de conectar (ver `correo-destino.js`): la copia es un
  // IMAP más, y debe pasar la misma comprobación que ya hace la lectura.
  const destino = await destinoSeguro(buzon);
  if (!destino.ok) {
    logger.warn({ host: buzon.host, motivo: destino.motivo }, 'Copia en Enviados: destino no permitido');
    return false;
  }

  let cliente;
  try {
    // Se conecta a la IP ya comprobada, no al nombre (ver `correo-entrante.service.js`
    // :: nuevoCliente): resolverlo otra vez al conectar dejaría pasar un DNS
    // que cambia de respuesta entre la comprobación y la conexión.
    const servername = net.isIP(buzon.host) ? undefined : buzon.host;
    cliente = new ImapFlow(opcionesImap(
      { ...buzon, host: destino.ip },
      { ...(servername ? { servername } : {}), connectionTimeout: 15000, greetingTimeout: 10000, socketTimeout: 20000 },
    ));
    // El listener va ANTES de connect(): si la conexión se cae después,
    // ImapFlow emite 'error' y sin este listener tumba el proceso entero
    // por una copia que es lo accesorio de un envío.
    cliente.on('error', (err) => {
      logger.warn({ err: err?.message, host: buzon.host }, 'Copia en Enviados: la conexión IMAP se cortó');
    });

    await cliente.connect();

    const carpeta = await carpetaDeEnviados(cliente);
    if (!carpeta) {
      logger.warn({ host: buzon.host }, 'Copia en Enviados: el buzón no tiene una carpeta de Enviados reconocible');
      return false;
    }

    const cuando = fecha instanceof Date ? fecha : new Date(fecha || Date.now());
    await cliente.append(
      carpeta,
      comoMensaje({ de, deNombre, para, asunto, html, fecha: cuando, messageId }),
      ['\\Seen'],
      cuando,
    );
    return true;
  } catch (err) {
    logger.warn({ err: err.message, host: buzon?.host }, 'Copia en Enviados: no se pudo guardar');
    return false;
  } finally {
    try {
      await cliente?.logout();
    } catch {
      // Da igual: la copia ya se guardó o ya falló: cerrar la sesión es lo accesorio.
    }
  }
}