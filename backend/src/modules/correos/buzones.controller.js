import * as model from './buzones.model.js';
import {
  crearBuzonSchema, cambiarBuzonSchema, probarBuzonSchema, probarEnvioSchema,
} from './buzones.validation.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import { campusParaRecortar, veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';
import {
  cifrarConexion, descifrarConexion, probarConexion,
} from '../../shared/services/correo-entrante.service.js';
import { destinoSeguro, PUERTOS_SMTP, MOTIVO_PUERTO_SMTP } from '../../shared/services/correo-destino.js';
import { conexionSalida, probarEnvio as probarEnvioSmtp } from '../../shared/services/correo-salida.service.js';
import * as lectura from './buzones.lectura.js';

/**
 * Los buzones de correo de la Bandeja (CRM#1032).
 *
 * Diego, 23/11: «conectar varios correos de Hostinger como hicimos en CEDIA».
 *
 * La conexión (servidor, puerto, usuario, contraseña) entra por aquí y se
 * guarda cifrada. NO vuelve a salir: ni al listar, ni al guardar, ni al probar.
 * Lo que la pantalla sabe de un buzón es su nombre, su dirección, su campus, su
 * empresa y si tiene credenciales guardadas.
 */

const validar = (schema, body) => {
  const r = schema.safeParse(body || {});
  if (!r.success) throw new AppError(r.error.errors[0].message, 400, 'VALIDATION_ERROR');
  return r.data;
};

/** Que el buzón sea de uno de sus campus (o de ninguno, si ve el CRM entero). 404 si no. */
async function buzonVisible(req, id) {
  const n = Number(id);
  const b = Number.isInteger(n) && n > 0 ? await model.uno(n) : null;
  if (!b) throw new AppError('Ese buzón no está', 404, 'NOT_FOUND');
  const campus = await campusParaRecortar(req);
  if (campus && b.project_id != null && !campus.includes(Number(b.project_id))) {
    throw new AppError('Ese buzón no está', 404, 'NOT_FOUND');
  }
  // Uno de ningún campus lo ve quien ve la Bandeja, pero solo lo toca quien ve
  // el CRM entero: es de todos.
  return b;
}

async function exigirTocable(req, b) {
  if (!veTodoElCrm(req.user) && b.project_id == null) {
    throw new AppError('Este buzón es de todo el CRM: solo lo cambia soporte o superadmin', 403, 'FORBIDDEN');
  }
}

/**
 * El campus y la empresa que se piden, comprobados. Quien no ve el CRM entero
 * tiene que elegir uno de SUS campus: un buzón sin campus lo verían todos.
 */
async function comprobarDestino(req, { projectId, empresaId, alCrear }) {
  if (!veTodoElCrm(req.user)) {
    if (alCrear && projectId == null) {
      throw new AppError('Elige el campus del buzón', 400, 'VALIDATION_ERROR');
    }
    if (projectId != null) {
      const mios = await campusDeLaPersona(req.user?.userId);
      if (!mios.includes(Number(projectId))) throw new AppError('No tienes acceso a ese campus', 403, 'FORBIDDEN');
    }
  }
  if (empresaId != null) {
    const e = await model.empresa(empresaId);
    if (!e || !e.activo) throw new AppError('Esa empresa no está', 400, 'VALIDATION_ERROR');
    if (!veTodoElCrm(req.user) && e.project_id != null) {
      const mios = await campusDeLaPersona(req.user?.userId);
      if (!mios.includes(Number(e.project_id))) throw new AppError('Esa empresa no está', 400, 'VALIDATION_ERROR');
    }
  }
}

/**
 * Si el buzón es de una empresa SIN correo de facturación, se ofrece ponerlo
 * (punto 4 de la CRM#1032): los avisos de «Han llegado N facturas» van a ese
 * correo y, vacío, no llegan a nadie. Solo a quien puede cambiar la empresa.
 */
async function ofertaDeCorreo(req, b) {
  if (!b?.empresa_id || !b.empresa_sin_correo) return null;
  if (!(await tienePermiso(req, 'facturas.configurar'))) return null;
  return { empresaId: b.empresa_id, empresa: b.empresa_nombre, direccion: b.direccion };
}

/**
 * Puerto e IP del servidor, antes de guardar o probar: 400 si no se permite
 * (ver `correo-destino.js`). El servicio lo vuelve a mirar justo antes de
 * conectar, que es lo que para el rebinding; esto es para decirlo a tiempo.
 */
async function exigirDestino(conexion, opciones) {
  const d = await destinoSeguro(conexion, opciones);
  if (!d.ok) throw new AppError(d.motivo, 400, 'DESTINO_NO_PERMITIDO');
}

/**
 * La contraseña guardada solo va al servidor y al puerto con los que se guardó.
 * Si llega otro servidor u otro puerto, hay que escribirla: si no, quien tenga
 * `correos.buzones` pondría un IMAP suyo y la recibiría en el LOGIN, al probar
 * o en la lectura programada (revisión de Diego en CRM#1058, 24/11).
 */
function exigirClaveSiCambiaServidor(d, guardada) {
  const cambiaHost = Boolean(d.host)
    && d.host.toLowerCase() !== String(guardada.host || '').toLowerCase();
  const cambiaPuerto = d.puerto != null && Number(d.puerto) !== Number(guardada.puerto);
  if ((cambiaHost || cambiaPuerto) && !d.clave) {
    throw new AppError(
      'Si cambias el servidor o el puerto, escribe también la contraseña del buzón',
      400,
      'CLAVE_OBLIGATORIA',
    );
  }
  // Lo mismo para el servidor de SALIDA (CRM-ISEIE#1056): si cambia, hay que
  // escribir con qué contraseña se va a mandar por él —la propia, o si no
  // tiene, la del buzón, que es la que de verdad se usaría—, para no mandar
  // una contraseña guardada a un servidor nuevo sin que quien lo cambia lo note.
  const cambiaSmtpHost = Boolean(d.smtpHost)
    && d.smtpHost.toLowerCase() !== String(guardada.smtpHost || '').toLowerCase();
  const cambiaSmtpPuerto = d.smtpPuerto != null && Number(d.smtpPuerto) !== Number(guardada.smtpPuerto);
  if ((cambiaSmtpHost || cambiaSmtpPuerto) && !d.smtpClave && !d.clave) {
    throw new AppError(
      'Si cambias el servidor de salida o el puerto, escribe también su contraseña',
      400,
      'CLAVE_OBLIGATORIA',
    );
  }
}

/** El error de la base por dirección repetida, en palabras. */
function siRepetido(err) {
  if (err?.code === '23505') {
    return new AppError('Ese buzón ya está conectado', 409, 'BUZON_REPETIDO');
  }
  return err;
}

export async function listar(req, res, next) {
  try {
    res.json({ success: true, data: await model.listar(await campusParaRecortar(req)) });
  } catch (e) { next(e); }
}

export async function crear(req, res, next) {
  try {
    const d = validar(crearBuzonSchema, req.body);
    await comprobarDestino(req, { projectId: d.project_id, empresaId: d.empresa_id, alCrear: true });
    await exigirDestino({ host: d.host, puerto: d.puerto });
    if (d.smtpHost) {
      await exigirDestino({ host: d.smtpHost, puerto: d.smtpPuerto || 465 }, { puertos: PUERTOS_SMTP, motivoPuerto: MOTIVO_PUERTO_SMTP });
    }
    const cifrado = cifrarConexion({
      host: d.host, puerto: d.puerto, usuario: d.usuario || d.direccion, clave: d.clave,
      smtpHost: d.smtpHost || undefined, smtpPuerto: d.smtpPuerto || undefined, smtpSeguridad: d.smtpSeguridad || undefined,
      smtpUsuario: d.smtpUsuario || undefined, smtpClave: d.smtpClave || undefined,
    });
    let b;
    try {
      b = await model.crear({
        nombre: d.nombre, direccion: d.direccion, projectId: d.project_id, empresaId: d.empresa_id,
        cifrado, copiaEnEnviados: d.copiaEnEnviados, mandaPorSiMismo: Boolean(d.smtpHost), userId: req.user?.userId,
      });
    } catch (err) { throw siRepetido(err); }
    logger.info({ buzon: b.id, por: req.user?.userId }, 'Buzón de correo conectado');
    res.status(201).json({ success: true, data: b, ofrecerCorreoEmpresa: await ofertaDeCorreo(req, b) });
  } catch (e) { next(e); }
}

export async function cambiar(req, res, next) {
  try {
    const actual = await buzonVisible(req, req.params.id);
    await exigirTocable(req, actual);
    const d = validar(cambiarBuzonSchema, req.body);
    await comprobarDestino(req, { projectId: d.project_id, empresaId: d.empresa_id, alCrear: false });
    if (!veTodoElCrm(req.user) && d.project_id === null) {
      throw new AppError('Elige el campus del buzón', 400, 'VALIDATION_ERROR');
    }

    // La conexión solo se toca si viene algo de ella. Lo que no viene se queda
    // como estaba: para eso se descifra la guardada, aquí y en ningún otro sitio.
    let cifrado = null;
    let mandaPorSiMismo;
    const cambiaDireccion = Boolean(d.direccion && d.direccion !== actual.direccion);
    const tocaConexion = Boolean(
      d.clave || d.host || d.usuario || d.puerto || cambiaDireccion
      || d.smtpHost || d.smtpPuerto || d.smtpSeguridad || d.smtpUsuario || d.smtpClave,
    );
    if (tocaConexion) {
      const fila = await model.conexionCifrada(actual.id);
      const antes = descifrarConexion(fila);
      // Con Hostinger el usuario es la dirección: si cambia la dirección y el
      // usuario era la dirección de antes, cambia con ella.
      const usuarioEraLaDireccion = (antes.usuario || '').toLowerCase() === actual.direccion;
      exigirClaveSiCambiaServidor(d, antes);
      if (d.host || d.puerto) {
        await exigirDestino({ host: d.host || antes.host, puerto: d.puerto || antes.puerto });
      }
      const smtpHost = d.smtpHost || antes.smtpHost;
      const smtpPuerto = d.smtpPuerto || antes.smtpPuerto;
      if (smtpHost && (d.smtpHost || d.smtpPuerto)) {
        await exigirDestino({ host: smtpHost, puerto: smtpPuerto || 465 }, { puertos: PUERTOS_SMTP, motivoPuerto: MOTIVO_PUERTO_SMTP });
      }
      cifrado = cifrarConexion({
        host: d.host || antes.host,
        puerto: d.puerto || antes.puerto,
        usuario: d.usuario || (cambiaDireccion && usuarioEraLaDireccion ? d.direccion : antes.usuario),
        clave: d.clave || antes.clave,
        smtpHost: smtpHost || undefined,
        smtpPuerto: smtpPuerto || undefined,
        smtpSeguridad: d.smtpSeguridad || antes.smtpSeguridad || undefined,
        smtpUsuario: d.smtpUsuario || antes.smtpUsuario || undefined,
        smtpClave: d.smtpClave || antes.smtpClave || undefined,
      });
      mandaPorSiMismo = Boolean(smtpHost);
    }
    let b;
    try {
      b = await model.cambiar(actual.id, {
        nombre: d.nombre, direccion: d.direccion, projectId: d.project_id, empresaId: d.empresa_id,
        cifrado, copiaEnEnviados: d.copiaEnEnviados, mandaPorSiMismo, userId: req.user?.userId,
      });
    } catch (err) { throw siRepetido(err); }
    res.json({ success: true, data: b, ofrecerCorreoEmpresa: await ofertaDeCorreo(req, b) });
  } catch (e) { next(e); }
}

export async function quitar(req, res, next) {
  try {
    const b = await buzonVisible(req, req.params.id);
    await exigirTocable(req, b);
    await model.quitar(b.id, req.user?.userId);
    // Un buzón quitado ya no se lee: su aviso de «no se puede leer» sobra (CRM-ISEIE#879).
    await lectura.retirarAvisos(b.id, 'buzon_quitado')
      .catch((err) => logger.warn({ err: err.message, buzon: b.id }, 'No se pudo retirar el aviso del buzón quitado'));
    logger.info({ buzon: b.id, por: req.user?.userId }, 'Buzón de correo quitado');
    res.json({ success: true });
  } catch (e) { next(e); }
}

/**
 * «Probar conexión» con lo que hay en el formulario, sin guardar. Para un buzón
 * ya guardado (`/:id/probar`), lo que no se escriba se toma de lo guardado: así
 * se prueba una contraseña nueva sin volver a escribir lo demás. La guardada,
 * en cambio, solo se usa contra su propio servidor y puerto, y solo la prueba
 * quien puede cambiar el buzón (CRM#1058).
 */
export async function probar(req, res, next) {
  try {
    const d = validar(probarBuzonSchema, req.body);
    let base = { host: 'imap.hostinger.com', puerto: 993, usuario: '', clave: '' };
    let guardado = null;
    if (req.params.id) {
      guardado = await buzonVisible(req, req.params.id);
      await exigirTocable(req, guardado);
      base = descifrarConexion(await model.conexionCifrada(guardado.id));
      exigirClaveSiCambiaServidor(d, base);
    }
    const conexion = {
      host: d.host || base.host,
      puerto: d.puerto || base.puerto,
      usuario: d.usuario || d.direccion || base.usuario,
      clave: d.clave || base.clave,
    };
    if (!conexion.usuario || !conexion.clave) {
      throw new AppError('Faltan el usuario o la contraseña del buzón', 400, 'VALIDATION_ERROR');
    }
    await exigirDestino(conexion);
    const r = await probarConexion(conexion);
    // Un buzón que fallaba y ahora entra con LO GUARDADO (nada escrito encima): la
    // lectura programada deja de esperar y lo lee en el siguiente pase (CRM-ISEIE#879).
    const conLoGuardado = !d.clave && !d.host && !d.puerto && !d.usuario && !d.direccion;
    if (guardado && r.ok && conLoGuardado) await lectura.quitarEspera(guardado.id);
    res.json({ success: true, data: r });
  } catch (e) { next(e); }
}

/**
 * «Probar envío» (CRM-ISEIE#1056): manda un correo de prueba a sí mismo por el
 * servidor de salida del buzón (propio, o el del `.env` de respaldo). Igual que
 * `probar`: con `:id`, lo que no se escriba en el formulario se toma de lo
 * guardado, y la contraseña guardada solo se usa contra su propio servidor.
 */
export async function probarEnvio(req, res, next) {
  try {
    const d = validar(probarEnvioSchema, req.body);
    let base = {
      host: 'imap.hostinger.com', puerto: 993, usuario: '', clave: '',
      smtpHost: null, smtpPuerto: null, smtpSeguridad: null, smtpUsuario: null, smtpClave: null,
    };
    let buzonId = null;
    let buzonProjectId = null;
    let copiaEnEnviados = Boolean(d.copiaEnEnviados);
    if (req.params.id) {
      const b = await buzonVisible(req, req.params.id);
      await exigirTocable(req, b);
      base = descifrarConexion(await model.conexionCifrada(b.id));
      exigirClaveSiCambiaServidor(d, base);
      buzonId = b.id;
      buzonProjectId = b.project_id;
      copiaEnEnviados = d.copiaEnEnviados ?? b.copia_en_enviados;
    }
    const conexion = {
      host: d.host || base.host,
      puerto: d.puerto || base.puerto,
      usuario: d.usuario || d.direccion || base.usuario,
      clave: d.clave || base.clave,
      smtpHost: d.smtpHost || base.smtpHost,
      smtpPuerto: d.smtpPuerto || base.smtpPuerto,
      smtpSeguridad: d.smtpSeguridad || base.smtpSeguridad,
      smtpUsuario: d.smtpUsuario || base.smtpUsuario,
      smtpClave: d.smtpClave || base.smtpClave,
      // El propio campus del buzón: «Probar envío» siempre se pregunta a sí
      // mismo, así que nunca lo bloquea; deja el candado listo para cuando
      // algo automático pida un buzón ajeno (CRM-ISEIE#1056, paridad CRM#1274).
      projectId: buzonProjectId,
    };
    if (!conexion.usuario || !conexion.clave) {
      throw new AppError('Faltan el usuario o la contraseña del buzón', 400, 'VALIDATION_ERROR');
    }
    const salida = conexionSalida(conexion, conexion.projectId);
    if (!salida) {
      throw new AppError(
        'Este buzón no tiene servidor de salida configurado ni en la pantalla ni en el servidor',
        400,
        'SIN_SALIDA',
      );
    }
    await exigirDestino({ host: salida.host, puerto: salida.puerto }, { puertos: PUERTOS_SMTP, motivoPuerto: MOTIVO_PUERTO_SMTP });
    const resultado = await probarEnvioSmtp(conexion, { copiaEnEnviados, projectId: buzonProjectId });
    if (buzonId) {
      await model.registrarPruebaEnvio(buzonId, { ok: resultado.ok, error: resultado.motivo });
    }
    res.json({ success: true, data: resultado });
  } catch (e) { next(e); }
}

/** Poner la dirección del buzón como correo de facturación de su empresa, si no tiene. */
export async function usarComoCorreoDeEmpresa(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) {
      throw new AppError('Cambiar el correo de una empresa es de quien configura la facturación', 403, 'FORBIDDEN');
    }
    const b = await buzonVisible(req, req.params.id);
    if (!b.empresa_id) throw new AppError('Este buzón no es de ninguna empresa', 400, 'SIN_EMPRESA');
    const e = await model.usarComoCorreoDeEmpresa(b.id);
    if (!e) {
      return res.json({ success: true, data: null, motivo: 'YA_TIENE_CORREO' });
    }
    logger.info({ buzon: b.id, empresa: e.id, por: req.user?.userId }, 'Buzón puesto como correo de facturación');
    res.json({ success: true, data: e });
  } catch (e) { next(e); }
}

/** Para el controlador de la Bandeja: que el buzón pedido se pueda leer. */
export { buzonVisible };
