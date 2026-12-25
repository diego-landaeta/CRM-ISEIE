import * as model from './tutor.model.js';
import { previsualizar, avisar, cuentaDeLaFila } from './avisarTutor.js';
import * as userService from '../users/user.service.js';
import { adminSetPasswordSchema } from '../users/user.validation.js';
import * as dossierService from '../dossiers/dossier.service.js';
import { AppError } from '../../shared/utils/AppError.js';
import {
  altaTutorSchema, perfilSchema, colaboracionSchema,
  editarColaboracionSchema, ajustesSchema, calcularSchema, liquidarSchema,
  cobraDesdeSchema,
  busquedaDeTutorSchema, buscarTutoresSchema,
  empresaDelTutorSchema, campusDelTutorSchema, disponibleSchema,
  avisoTutorQuerySchema, avisarTutorSchema,
  supervisionTutorSchema, supervisionMiCampusSchema,
  remitenteAvisoSchema, empresaRemitenteSchema,
} from './tutor.validation.js';
import { empresasDelAviso, guardarRemitente, probarRemitente } from './avisoTutorRemitente.js';
import * as campusTutor from './tutor.campus.js';
import * as campusDeLaTutora from './tutor.micampus.js';
import { redaccionEnMoodle } from './tutor.redaccion.js';
// Corregir desde el CRM (#408, gemela de CRM#681): la tarea, el curso, el archivo y la nota.
import * as correccion from './tutor.correccion.js';
import * as administracion from './tutor.campusAdministracion.js';
// Supervisión de tutores (la dirección, 26/11/2026): ver a los tutores de sus campus, sin tocar nada.
import * as supervision from './tutor.supervision.js';
import { vistaPrevia as vistaPreviaDelResumen } from './tutor.supervisionResumen.js';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { avisarDisponibilidad } from '../consultas/consultas.plugin.js';
import {
  misCampus, exigirTutorDeMisCampus, exigirFormacionMia, exigirProyectoMio, exigirColaboracionMia,
  exigirComisionesMias, recortarProyectos,
} from './tutor.acceso.js';
// Se usaba en Comisiones y en Pagos sin formación sin importarla: las dos daban
// 500 «proyectosDelAmbito is not defined» (Manuel, 02/10). En MultiCRM sí estaba.
import { proyectosDelAmbito, veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';
import { noEscribirATutores } from '../../shared/config/frenoTutores.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
// El tutor redactor (CRM#708) ve lo suyo como un tutor.
import { ROLES_DE_TUTOR } from '../../shared/utils/roles.js';

// Quien manda aqui.
//
// Dar de alta tutores y tocar porcentajes lo puede hacer un administrador o
// quien tenga la casilla `gestor_colaboraciones`. Es el mismo patron que
// `factura_manager`, que en este repositorio SI funciona; el sistema de roles
// personalizados tiene un caso a medias y no conviene apoyarse en el.
//
// Liquidar comisiones NO entra aqui: eso mueve dinero y se queda en manos de un
// administrador, no de quien organiza las colaboraciones.
//
// La casilla se mira en la BASE, no en el token: el token dura quince minutos y
// solo lleva el rol, asi que si viajara ahi, quitarle el permiso a alguien no
// surtiria efecto hasta que caducara su sesion.
async function puedeGestionar(req) {
  // «Gestionar colaboraciones» del catálogo (#423). Antes: admin/superadmin o
  // la casilla; la casilla pasa a ser una excepción con la migración 222.
  return tienePermiso(req, 'tutores.gestionar');
}

async function exigirGestion(req) {
  if (!(await puedeGestionar(req))) {
    throw new AppError('No puedes gestionar colaboraciones', 403, 'FORBIDDEN');
  }
}

// Las guardas de «solo lo de tus campus» (#245) viven en `tutor.acceso.js`: la ficha de un
// tutor, una formación, una colaboración, unas comisiones. `exigirGestion` dice QUIÉN gestiona;
// ellas dicen DE QUÉ CAMPUS.

// Una fecha de la base, como «AAAA-MM-DD». Llegan como texto, pero un `Date`
// no puede acabar comparado como «Thu Oct 01…».
function diaDe(v) {
  if (!v) return null;
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
}

function valida(schema, datos) {
  const r = schema.safeParse(datos);
  if (!r.success) throw new AppError(r.error.issues[0]?.message || 'Datos invalidos', 400, 'VALIDATION_ERROR');
  return r.data;
}

// GET /api/tutores?projectId=&activos=
export async function listar(req, res, next) {
  try {
    await exigirGestion(req);
    res.json({ success: true, data: await model.listar({
      // Un proyecto, una sociedad entera o todos: lo resuelve el mismo helper
      // que usan Reportes y Ventas, para que las tres digan lo mismo (como en MultiCRM).
      ...(await proyectosDelAmbito(req)),
      activos: req.query.activos !== '0',
    })});
  } catch (err) { next(err); }
}

// GET /api/tutores/buscar?q= — el buscador (Ctrl K, #591). Quien gestiona
// colaboraciones, y solo los tutores de sus campus (super admin y soporte, todos).
export async function buscar(req, res, next) {
  try {
    await exigirGestion(req);
    const parsed = buscarTutoresSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const { q, projectIds, limit } = parsed.data;
    let campus = veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user.userId);
    if (projectIds?.length) campus = campus ? projectIds.filter((id) => campus.includes(id)) : projectIds;
    if (campus && !campus.length) campus = [-1];
    res.json({ success: true, data: await model.buscar({ q, campus, limit }) });
  } catch (err) { next(err); }
}

// GET /api/tutores/:id
export async function ficha(req, res, next) {
  try {
    // Un tutor puede ver SU ficha; el resto necesita permiso de gestion.
    const id = parseInt(req.params.id);
    if (req.user.userId !== id) await exigirGestion(req);
    await exigirTutorDeMisCampus(req, id);
    const t = await model.ficha(id);
    if (!t) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
    res.json({ success: true, data: t });
  } catch (err) { next(err); }
}

// POST /api/tutores  — alta completa: usuario + perfil.
export async function alta(req, res, next) {
  try {
    await exigirGestion(req);
    const d = valida(altaTutorSchema, req.body);

    // Con el freno de correos a tutores puesto, el alta SIN contraseña dejaria
    // a la persona sin forma de entrar: no le llega ningun correo para ponerla.
    // Diego, 01/10: «esa opción para tutores no debe de mandarse ni hacerse».
    if (noEscribirATutores() && !d.password) {
      throw new AppError('Ponle una contraseña: a los tutores no se les manda ningún correo.', 400, 'CONTRASENA_OBLIGATORIA');
    }

    // Se reutiliza el alta de usuarios tal cual: contraseña temporal, token de
    // 24 horas y correo de Brevo con el enlace para poner contraseña. No hay
    // que construir nada nuevo, y asi un tutor entra igual que cualquiera.
    const usuario = await userService.create({
      nombre: d.nombre,
      email: d.email,
      role: 'tutor',
      projectIds: d.projectIds,
    });

    // Si el alta trae contraseña, se le pone y se anula el token del correo:
    // asi puede entrar ya, sin depender de que Brevo este configurado.
    if (d.password) await model.ponerContrasena(usuario.id, d.password);

    const perfil = await model.guardarPerfil(usuario.id, d);

    // #187: al asignarle campus, se comprueba en cada uno que su correo es
    // usuario del campus. Si no lo es, queda pendiente de matrícula y se avisa.
    // Que el campus no conteste no puede tumbar el alta: ya está dado de alta.
    let avisosDelCampus = [];
    try {
      const { resultados } = await campusTutor.comprobarTutor(usuario.id);
      avisosDelCampus = avisosDeLaComprobacion(resultados, await campusTutor.campusDelTutor(usuario.id));
    } catch { /* se comprueba luego desde la ficha o en la vuelta diaria */ }

    res.status(201).json({ success: true, data: {
      ...usuario,
      perfil,
      // Que el frontal sepa si hay que enseñar el aviso del correo o no.
      entraYa: Boolean(d.password),
      avisosDelCampus,
    }});
  } catch (err) { next(err); }
}

// PATCH /api/tutores/:id/perfil
export async function guardarPerfil(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (req.user.userId !== id) await exigirGestion(req);
    await exigirTutorDeMisCampus(req, id);
    const d = valida(perfilSchema, req.body);

    // El correo, si viene y es otro. Va antes que el perfil: si el correo choca
    // con el de otro usuario, no se guarda nada — mejor que dejar el IBAN
    // puesto y el correo no, que es como se pierde la pista de lo que paso.
    //
    // Solo el super admin, y solo de un TUTOR (#248). Antes lo cambiaba quien
    // gestiona colaboraciones, el propio tutor, y por este camino también el de
    // cualquier usuario, super admin incluido, con su identificador.
    let correo = null;
    if (d.email) {
      if (!(await tienePermiso(req, 'tutores.cambiar_correo'))) {
        throw new AppError('Solo un superadmin puede cambiar el correo', 403, 'FORBIDDEN');
      }
      if (!(await model.ficha(id))) throw new AppError('Ese tutor no existe', 404, 'NOT_FOUND');
      correo = await userService.cambiarCorreo(id, d.email, {
        reenviarEnlace: d.reenviarEnlace === true, porUserId: req.user.userId, ip: req.ip,
      });
    }

    // El nombre va aparte del perfil: es de `users`, no de `tutor_profiles`.
    if (d.nombre) await model.renombrarTutor(id, d.nombre);

    const perfil = await model.guardarPerfil(id, d);
    res.json({ success: true, data: { ...perfil, correo } });
  } catch (err) { next(err); }
}

// ── Colaboraciones ──────────────────────────────────────────────────────────

// GET /api/tutores/colaboraciones?tutorId=&productId=&activas=
export async function colaboraciones(req, res, next) {
  try {
    // Un tutor solo ve las suyas, ignorando lo que pida por query.
    const esTutor = ROLES_DE_TUTOR.includes(req.user.role);
    if (!esTutor) await exigirGestion(req);
    res.json({ success: true, data: await model.colaboraciones({
      tutorId: esTutor ? req.user.userId : (req.query.tutorId ? parseInt(req.query.tutorId) : null),
      productId: req.query.productId ? parseInt(req.query.productId) : null,
      soloActivas: req.query.activas === '1',
      // Quien gestiona ve las de SUS campus; el tutor, las suyas (ya filtradas por su id).
      projectIds: esTutor ? null : await misCampus(req),
    })});
  } catch (err) { next(err); }
}

// POST /api/tutores/colaboraciones
export async function crearColaboracion(req, res, next) {
  try {
    await exigirGestion(req);
    const d = valida(colaboracionSchema, req.body);

    // La formacion tiene que ser de una marca en la que el profesor da clase.
    // Puede estar en varias —eso es lo normal en el MultiCRM— pero no en una
    // que no es suya: cobraria de un proyecto donde no ha dado ni una clase.
    const suyo = await model.formacionEsDeSuProyecto(d.tutorId, d.productId);
    if (!suyo.projectId) throw new AppError('Esa formación no existe', 404, 'NOT_FOUND');
    if (!suyo.ok) {
      const campus = { projectId: suyo.projectId, proyecto: suyo.proyecto };
      // Antes esto era un «no» sin salida: «añádelo a ese proyecto primero», y
      // quien lleva las colaboraciones no puede dar de alta a nadie en un
      // campus. Diego (#223, gemela de MultiCRM #384): «a Vanessa no le deja
      // agregar formaciones de otro campus a una tutora [...] debe de salir
      // "¿deseas añadirla a este campus?"». El 409 lleva el campus para que la
      // pantalla lo pregunte.
      if (!d.anadirAlCampus) {
        throw new AppError(
          `Esa formación es de ${suyo.proyecto || 'otro campus'} y el tutor no está dado de alta ahí.`
          + ' Puedes añadirlo a ese campus al asignársela.',
          409, 'OTRO_PROYECTO', campus
        );
      }
      // Con la respuesta, solo sobre un campus que vea quien lo pide: el mismo
      // ámbito que el resto del CRM (#245). Y solo a un tutor que ya comparta
      // algún campus con él, el que ve en su lista.
      if (!veTodoElCrm(req.user) && !(await campusDeLaPersona(req.user.userId)).includes(suyo.projectId)) {
        throw new AppError(
          `Esa formación es de ${suyo.proyecto || 'otro campus'}, y tú no tienes acceso a ese campus:`
          + ' no puedes dar de alta a nadie ahí. Pídeselo a quien lleve ese campus.',
          403, 'CAMPUS_AJENO', campus
        );
      }
      await exigirTutorDeMisCampus(req, d.tutorId);
      const colab = await model.crearColaboracionEnOtroCampus({
        ...d, projectId: suyo.projectId, createdBy: req.user.userId,
      });
      if (!colab) throw new AppError('Ese tutor no existe', 404, 'NOT_FOUND');
      return res.status(201).json({ success: true, data: { ...colab, campusAnadido: campus } });
    }

    // Camino normal: la formación es del campus del tutor. Y ese campus, y ese tutor, tienen
    // que ser de quien lo pide: sin esto, un admin de otra empresa le abría una colaboración
    // —un porcentaje de comisión— a un tutor ajeno.
    await exigirProyectoMio(req, suyo.projectId);
    await exigirTutorDeMisCampus(req, d.tutorId);

    // Dos tramos del mismo tutor y formacion no pueden solaparse: no habria
    // forma de saber que porcentaje aplicar a un pago de esas fechas.
    const choques = await model.haySolape(d);
    if (choques.length) {
      const c = choques[0];
      throw new AppError(
        `Ya hay una colaboracion suya en esa formacion del ${String(c.vigente_desde).slice(0, 10)}`
        + `${c.vigente_hasta ? ' al ' + String(c.vigente_hasta).slice(0, 10) : ' en adelante'}.`
        + ' Ciérrala antes de abrir otra.',
        409, 'SOLAPE'
      );
    }

    res.status(201).json({ success: true, data: await model.crearColaboracion({
      ...d, createdBy: req.user.userId,
    })});
  } catch (err) { next(err); }
}

// PATCH /api/tutores/colaboraciones/:id
export async function editarColaboracion(req, res, next) {
  try {
    await exigirGestion(req);
    const id = parseInt(req.params.id);
    const d = valida(editarColaboracionSchema, req.body);

    const actual = await exigirColaboracionMia(req, id);

    // «Hasta» anterior a «Desde». Al crear lo para el esquema; aquí no puede,
    // porque suele llegar una sola fecha y la otra es la guardada. Sin esto la
    // actualización llegaba a la base, saltaba la restricción de la tabla
    // (migración 124) y la gestora recibía un 500 con el texto de PostgreSQL.
    if (d.desde || d.hasta !== undefined) {
      const desde = d.desde || diaDe(actual.vigente_desde);
      const hasta = d.hasta !== undefined ? d.hasta : diaDe(actual.vigente_hasta);
      if (hasta && desde && hasta < desde) {
        throw new AppError(
          '«Hasta» no puede ser anterior a «Desde». Déjalo en blanco si sigue en adelante.',
          400, 'FECHAS_AL_REVES',
        );
      }
    }

    // Si se mueven las fechas, hay que volver a comprobar el solape con las
    // demas de ese tutor en esa formacion —excluyendo esta, que si no choca
    // consigo misma—.
    if (d.desde || d.hasta !== undefined) {
      const choques = await model.haySolape({
        tutorId: actual.tutor_id,
        productId: actual.product_id,
        desde: d.desde || String(actual.vigente_desde).slice(0, 10),
        hasta: d.hasta !== undefined ? d.hasta
          : (actual.vigente_hasta && String(actual.vigente_hasta).slice(0, 10)),
        excluirId: id,
      });
      if (choques.length) throw new AppError('Esas fechas se solapan con otra colaboracion suya', 409, 'SOLAPE');
    }

    res.json({ success: true, data: await model.actualizarColaboracion(id, d) });
  } catch (err) { next(err); }
}

// PATCH /api/tutores/:id/cobra-desde
//
// La misma fecha de inicio para todas sus colaboraciones activas. Diego, 13/10:
// «ni me deja poner la fecha de inicio del tutor». Mismos permisos que editar
// una colaboracion, mas el recorte por campus de su ficha (#245): mover fechas
// es mover dinero.
//
// Va aparte de /perfil a proposito: el perfil lo puede tocar el propio tutor,
// y la fecha desde la que cobra no.
//
// No genera comisiones: eso sigue siendo «Calcular» en Comisiones.
export async function cambiarCobraDesde(req, res, next) {
  try {
    await exigirGestion(req);
    const id = parseInt(req.params.id);
    if (!Number.isInteger(id)) throw new AppError('Tutor no valido', 400, 'VALIDATION_ERROR');
    await exigirTutorDeMisCampus(req, id);
    const d = valida(cobraDesdeSchema, req.body);
    res.json({ success: true, data: await model.cambiarCobraDesde(id, d.desde) });
  } catch (err) { next(err); }
}

// DELETE /api/tutores/colaboraciones/:id
export async function borrarColaboracion(req, res, next) {
  try {
    await exigirGestion(req);
    const id = parseInt(req.params.id);
    await exigirColaboracionMia(req, id);
    const r = await model.borrarColaboracion(id);
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

// ── Ajustes ─────────────────────────────────────────────────────────────────

export async function ajustes(req, res, next) {
  try {
    await exigirGestion(req);
    // `correos_a_tutores`: si el CRM les escribe. Con el freno puesto, la
    // pantalla no ofrece nada que dependa de un correo (alta sin contraseña,
    // «mandarle el enlace») ni dice que se le vaya a mandar.
    res.json({ success: true, data: { ...(await model.ajustes()), correos_a_tutores: !noEscribirATutores() } });
  } catch (err) { next(err); }
}

export async function guardarAjustes(req, res, next) {
  try {
    // Mover la fecha desde la que se paga cambia lo que cobra todo el mundo.
    // Eso no lo toca quien organiza colaboraciones: solo un administrador.
    if (!(await tienePermiso(req, 'tutores.ajustes'))) {
      throw new AppError('Solo un administrador cambia estos ajustes', 403, 'FORBIDDEN');
    }
    const d = valida(ajustesSchema, req.body);
    res.json({ success: true, data: await model.guardarAjustes({ ...d, updatedBy: req.user.userId }) });
  } catch (err) { next(err); }
}

// ── El remitente del aviso al tutor, por empresa (CRM#1251 / CRM-ISEIE#869) ─────────────────
//
// Norma del 27/11: el buzón de facturación y el nombre del remitente se ponen
// en la pantalla, no en AVISO_TUTOR_FROM / AVISO_TUTOR_FROM_NAME del `.env`
// (que quedan de respaldo). Verlo, con gestionar colaboraciones; cambiarlo y
// probarlo, con `tutores.ajustes`. Siempre de las empresas de sus campus.

// GET /api/tutores/ajustes/remitentes
export async function remitentesDelAviso(req, res, next) {
  try {
    await exigirGestion(req);
    res.json({ success: true, data: await empresasDelAviso(req) });
  } catch (err) { next(err); }
}

// PUT /api/tutores/ajustes/remitentes/:issuerId — { email, nombre }; los dos vacíos = quitarlo.
export async function guardarRemitenteDelAviso(req, res, next) {
  try {
    const { issuerId } = valida(empresaRemitenteSchema, req.params);
    const d = valida(remitenteAvisoSchema, req.body || {});
    res.json({ success: true, data: await guardarRemitente(req, issuerId, d) });
  } catch (err) { next(err); }
}

// POST /api/tutores/ajustes/remitentes/:issuerId/probar — a quien pulsa; { email, nombre } sin guardar, opcionales.
export async function probarRemitenteDelAviso(req, res, next) {
  try {
    const { issuerId } = valida(empresaRemitenteSchema, req.params);
    const d = valida(remitenteAvisoSchema, req.body || {});
    res.json({ success: true, data: await probarRemitente(req, issuerId, d) });
  } catch (err) { next(err); }
}

// GET /api/tutores/simulacion?desde=&hasta=&tutorId=
//
// Lo que se pagaria si el calculo estuviera encendido. No crea nada: sirve para
// revisar las colaboraciones antes de que generen dinero de verdad.
export async function simulacion(req, res, next) {
  try {
    const esTutor = ROLES_DE_TUTOR.includes(req.user.role);
    if (!esTutor) await exigirGestion(req);
    const hoy = new Date().toISOString().slice(0, 10);
    res.json({ success: true, data: await model.simular({
      desde: req.query.desde || hoy.slice(0, 8) + '01',
      hasta: req.query.hasta || hoy,
      tutorId: esTutor ? req.user.userId : (req.query.tutorId ? parseInt(req.query.tutorId) : null),
      // Un profesor puede dar clase en varias marcas. Con un proyecto elegido
      // arriba se ve SOLO lo de esa marca; en «todos los proyectos» sale todo,
      // y cada linea dice de cual es.
      //
      // El tutor no filtra: el ve sus cursos, esten donde esten. Lo suyo es
      // suyo aunque esté repartido entre dos marcas.
      projectId: esTutor ? null : (req.query.projectId ? parseInt(req.query.projectId) : null),
    })});
  } catch (err) { next(err); }
}

// ── Comisiones de verdad ────────────────────────────────────────────────────

// POST /api/tutores/comisiones/calcular
// Crea las comisiones que falten. Se puede pulsar las veces que haga falta: el
// indice unico de la base impide que se duplique nada.
export async function calcular(req, res, next) {
  try {
    await exigirGestion(req);
    const d = valida(calcularSchema, req.body || {});
    // Recortado a mis campus: «calcular» sin campus era calcular los de todas las empresas.
    const ambito = await recortarProyectos(req, {
      projectId: d.projectId || null,
      projectIds: (d.projectIds && d.projectIds.length) ? d.projectIds : null,
    });
    const r = await model.reconciliar({
      desde: d.desde || null,
      hasta: d.hasta || null,
      ...ambito,
    });
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

/*
  «Avisar al tutor» desde Comisiones (CRM#165 / CRM-ISEIE#188).

  Quién: `tutores.avisar` en la ruta y, además, gestionar colaboraciones
  (`exigirGestion`), como el resto de Comisiones. De qué tutor: uno de mis
  campus. Con qué cifra: la del recorte de la pantalla (campus o empresa),
  dentro de mis campus (`proyectosDelAmbito`), la misma que pinta la fila.
*/
async function ambitoDelAviso(req, d) {
  // `proyectosDelAmbito` lee el campus y la empresa de la URL; en el POST
  // llegan en el cuerpo, ya validados.
  return proyectosDelAmbito({
    user: req.user,
    query: { projectId: d.projectId || undefined, issuerId: d.issuerId || undefined },
  });
}

/**
 * GET /api/tutores/comisiones/aviso — lo que se le va a mandar, sin mandarlo.
 *
 * Separado del envío porque un correo no se manda a ciegas: la pantalla enseña
 * el correo, la cuenta y si ya se le mandó el de ese mes; solo entonces se envía.
 */
export async function previoDelAviso(req, res, next) {
  try {
    await exigirGestion(req);
    const d = valida(avisoTutorQuerySchema, req.query || {});
    await exigirTutorDeMisCampus(req, d.tutorId);
    const datos = await previsualizar({ tutorId: d.tutorId, periodo: d.periodo, ...(await ambitoDelAviso(req, d)) });
    res.json({ success: true, data: datos });
  } catch (e) { next(e); }
}

/**
 * POST /api/tutores/comisiones/avisar — lo manda y anota quién y cuándo.
 * Si ya se le mandó el de ese mes, 409 `YA_AVISADO` salvo con `repetir: true`.
 */
export async function avisarTutor(req, res, next) {
  try {
    await exigirGestion(req);
    const d = valida(avisarTutorSchema, req.body || {});
    await exigirTutorDeMisCampus(req, d.tutorId);
    const r = await avisar({
      tutorId: d.tutorId,
      periodo: d.periodo,
      userId: req.user?.userId,
      ...(await ambitoDelAviso(req, d)),
      asunto: d.asunto || null,
      nota: d.nota || null,
      repetir: d.repetir === true,
    });
    res.json({ success: true, data: r });
  } catch (e) { next(e); }
}

// PATCH /api/tutores/comisiones/:id/estado
// Solo entre pendiente, notificada y falta_factura: pagar y revertir tienen
// sus propias puertas porque mueven dinero y dejan rastro.
export async function cambiarEstadoComision(req, res, next) {
  try {
    await exigirGestion(req);
    await exigirComisionesMias(req, [parseInt(req.params.id)]);
    const estado = String(req.body?.estado || '');
    const c = await model.cambiarEstadoComision(parseInt(req.params.id), estado);
    if (!c) {
      throw new AppError(
        'Ese estado no vale aqui, o la comision ya esta pagada o revertida',
        409, 'ESTADO_NO_PERMITIDO'
      );
    }
    res.json({ success: true, data: c });
  } catch (err) { next(err); }
}

// GET /api/tutores/comisiones?periodo=&tutorId=&estado=&projectId=
export async function listarComisiones(req, res, next) {
  try {
    // Un tutor ve las SUYAS y nada mas: se le fuerza su identificador y se
    // ignora lo que pida por la URL.
    const esTutor = ROLES_DE_TUTOR.includes(req.user.role);
    if (!esTutor) await exigirGestion(req);
    res.json({ success: true, data: await model.comisiones({
      periodo: /^\d{4}-\d{2}$/.test(req.query.periodo || '') ? req.query.periodo : null,
      tutorId: esTutor ? req.user.userId : (req.query.tutorId ? parseInt(req.query.tutorId) : null),
      estado: ['pendiente', 'notificada', 'falta_factura', 'pagada', 'revertida'].includes(req.query.estado)
        ? req.query.estado : null,
      // El ámbito de siempre (campus, empresa o todos) recortado a los campus de quien pide:
      // antes, `?projectId=` cualquiera enseñaba las comisiones de otra empresa.
      ...(esTutor ? { projectId: null, projectIds: null } : await proyectosDelAmbito(req)),
    })});
  } catch (err) { next(err); }
}

// GET /api/tutores/comisiones/resumen — una fila por tutor y mes.
export async function resumenComisiones(req, res, next) {
  try {
    const esTutor = ROLES_DE_TUTOR.includes(req.user.role);
    if (!esTutor) await exigirGestion(req);
    const filas = await model.resumenComisiones({
      periodo: /^\d{4}-\d{2}$/.test(req.query.periodo || '') ? req.query.periodo : null,
      tutorId: esTutor ? req.user.userId : (req.query.tutorId ? parseInt(req.query.tutorId) : null),
      // Con una EMPRESA elegida son SUS campus, no «todos». Diego, 14/09:
      // «puse empresa y tuve que entrar a un campus si o si».
      ...(esTutor ? { projectId: null, projectIds: null } : await proyectosDelAmbito(req)),
    });
    // Lo que el tutor tiene que facturar, hecho aquí y no en el frontal
    // (CRM#164): la misma cuenta que lleva el correo de «Avisar al tutor».
    res.json({ success: true, data: filas.map((f) => ({ ...f, cuenta: cuentaDeLaFila(f) })) });
  } catch (err) { next(err); }
}

// POST /api/tutores/comisiones/liquidar
//
// Liquidar mueve dinero, asi que NO basta con gestionar colaboraciones: lo hace
// un administrador. Es la misma linea que separa organizar de pagar.
export async function liquidar(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'tutores.liquidar'))) {
      throw new AppError('Solo un administrador marca comisiones como pagadas', 403, 'FORBIDDEN');
    }
    const d = valida(liquidarSchema, req.body || {});
    if (!d.ids?.length && !(d.periodo && d.tutorId)) {
      throw new AppError('Dime qué liquidar: unas líneas concretas, o un tutor y un mes.', 400, 'NADA_QUE_LIQUIDAR');
    }
    // Unas líneas concretas: todas de mis campus. Un tutor y un mes: un tutor mío, y solo sus
    // líneas de mis campus (si da clase en varias empresas, no se le paga entero).
    if (d.ids?.length) await exigirComisionesMias(req, d.ids);
    if (d.tutorId) await exigirTutorDeMisCampus(req, d.tutorId);
    const r = await model.liquidar({
      ids: d.ids || null, periodo: d.periodo || null, tutorId: d.tutorId || null, userId: req.user.userId,
      projectIds: await misCampus(req),
    });
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

// POST /api/tutores/comisiones/:id/revertir
export async function revertirComision(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'tutores.liquidar'))) {
      throw new AppError('Solo un administrador revierte una comisión', 403, 'FORBIDDEN');
    }
    await exigirComisionesMias(req, [parseInt(req.params.id)]);
    const c = await model.revertirComision(parseInt(req.params.id), {
      userId: req.user.userId, motivo: String(req.body?.motivo || '').slice(0, 200),
    });
    if (!c) throw new AppError('Esa comisión no existe', 404, 'NOT_FOUND');
    res.json({ success: true, data: c });
  } catch (err) { next(err); }
}

// GET /api/tutores/formaciones-sin-tutor?projectId=
//
// Las que ya venden y no tienen a quien pagarle. Lo mira quien gestiona las
// colaboraciones: es su lista de trabajo, no un informe.
export async function formacionesSinTutor(req, res, next) {
  try {
    await exigirGestion(req);
    const projectId = req.query.projectId ? parseInt(req.query.projectId) : null;
    // ?todas=1 saca tambien las de antes del corte de comisiones.
    res.json({ success: true, data: await model.formacionesSinTutor({
      projectId, desdeElCorte: req.query.todas !== '1',
    }) });
  } catch (err) { next(err); }
}

// PUT /api/tutores/formaciones/:productId/busqueda
//
// «Se busca tutor para esta formacion», y con que anuncio de Meta si lo hay.
// Lo pidio Diego como columna META en «Formaciones sin tutor»: el CRM tiene la
// publicidad sincronizada pero NADIE ha dicho nunca que anuncio va con que
// formacion, asi que esto es lo unico que puede saberlo.
export async function marcarBusqueda(req, res, next) {
  try {
    await exigirGestion(req);
    const productId = parseInt(req.params.productId, 10);
    if (!Number.isInteger(productId)) throw new AppError('Formacion no valida', 400, 'VALIDATION_ERROR');
    await exigirFormacionMia(req, productId);
    const d = valida(busquedaDeTutorSchema, req.body || {});
    const b = await model.marcarBusquedaDeTutor({
      productId,
      buscando: d.buscando,
      adsetId: d.adsetId || null,
      campaignId: d.campaignId || null,
      nota: d.nota || null,
      userId: req.user.userId,
    });
    if (!b) throw new AppError('Esa formacion no existe', 404, 'NOT_FOUND');
    res.json({ success: true, data: b });
  } catch (err) { next(err); }
}

// GET /api/tutores/anuncios?projectId=
// Los anuncios de Meta que se pueden enganchar a una formacion.
export async function anunciosDeTutores(req, res, next) {
  try {
    await exigirGestion(req);
    res.json({ success: true, data: await model.anunciosDeTutores({
      projectId: req.query.projectId ? parseInt(req.query.projectId, 10) : null,
    }) });
  } catch (err) { next(err); }
}

// GET /api/tutores/pagos-sin-formacion?desde=&hasta=
// El dinero que no se puede atribuir a ningun tutor porque su venta no dice de
// que formacion es. Se enseña en vez de esconderse.
export async function pagosSinFormacion(req, res, next) {
  try {
    await exigirGestion(req);
    const hoy = new Date().toISOString().slice(0, 10);
    res.json({ success: true, data: await model.pagosSinFormacion({
      desde: /^\d{4}-\d{2}-\d{2}$/.test(req.query.desde || '') ? req.query.desde : hoy.slice(0, 8) + '01',
      hasta: /^\d{4}-\d{2}-\d{2}$/.test(req.query.hasta || '') ? req.query.hasta : hoy,
      ...(await proyectosDelAmbito(req)),
    })});
  } catch (err) { next(err); }
}

// GET /api/tutores/curso/:productId — la ficha del curso, en solo lectura.
export async function cursoDetalle(req, res, next) {
  try {
    const productId = parseInt(req.params.productId);
    // Un profesor solo ve la ficha de lo que IMPARTE. Estar en la marca no
    // basta: el temario de un curso que no da no es asunto suyo.
    if (ROLES_DE_TUTOR.includes(req.user.role)) {
      if (!(await model.imparteEsteCurso(req.user.userId, productId))) {
        throw new AppError('Ese curso no es tuyo', 403, 'FORBIDDEN');
      }
    } else {
      await exigirGestion(req);
      await exigirFormacionMia(req, productId);
    }
    const c = await model.cursoDetalle(productId);
    if (!c) throw new AppError('Curso no encontrado', 404, 'NOT_FOUND');
    // Se dice si hay brochure y cual, pero NO su enlace: ese se pide aparte y
    // caduca, para que no acabe una direccion permanente reenviada por ahi.
    c.brochure = await model.brochureDelCurso(productId);
    res.json({ success: true, data: c });
  } catch (err) { next(err); }
}

// GET /api/tutores/mi-campus — «Mi campus» (#408, gemela de CRM#681): sus cursos de Moodle con
// los alumnos (último acceso y % hecho), sus dudas abiertas y las entregas sin corregir, y lo
// que tiene por desarrollar. Solo lo suyo: el id sale de la sesión, nunca de la URL.
// Aquí no se corrige desde el CRM (eso va con el plugin de Moodle, #406): cada entrega lleva
// su enlace al calificador de Moodle.
export async function miCampus(req, res, next) {
  try {
    const refrescar = req.query.refrescar === '1';
    // ?campus=3,7: solo esos campus suyos (el selector de Mi campus). Lo que no es un id, fuera.
    const campus = String(req.query.campus || '').split(',').map((x) => parseInt(x, 10))
      .filter((n) => Number.isInteger(n) && n > 0).slice(0, 50);
    res.json({ success: true, data: await campusDeLaTutora.miCampus(req.user.userId, { refrescar, campus }) });
  } catch (err) { next(err); }
}

// GET /api/tutores/mi-campus/administracion?campus=ID — «Mi campus» de administración (25/11):
// todo el campus elegido, leído con el token del campus. Solo lee.
export async function campusAdministracion(req, res, next) {
  try {
    const campus = parseInt(req.query.campus, 10);
    res.json({ success: true, data: await administracion.campusAdministracion(req, {
      campus: Number.isInteger(campus) && campus > 0 ? campus : null,
      refrescar: req.query.refrescar === '1',
    }) });
  } catch (err) { next(err); }
}

const entero = (v) => { const n = parseInt(v); if (!Number.isInteger(n) || n <= 0) throw new AppError('Dato no válido', 400, 'VALIDATION_ERROR'); return n; };

// GET /api/tutores/mi-campus/tareas/:projectId/:cursoId/:tareaId — la tarea con sus entregas (#681)
export async function verTarea(req, res, next) {
  try {
    const { projectId, cursoId, tareaId } = req.params;
    res.json({ success: true, data: await correccion.verTarea(req.user.userId, entero(projectId), entero(cursoId), entero(tareaId)) });
  } catch (err) { next(err); }
}

// GET /api/tutores/mi-campus/cursos/:projectId/:cursoId — el curso entero: temas y actividades
export async function verCurso(req, res, next) {
  try {
    const { projectId, cursoId } = req.params;
    res.json({ success: true, data: await correccion.verCurso(req.user.userId, entero(projectId), entero(cursoId)) });
  } catch (err) { next(err); }
}

// GET /api/tutores/mi-campus/administracion/cursos/:projectId/:cursoId — un curso del campus
// al abrirlo: profesoras, alumnos con su % hecho y sus tareas. Solo lee.
export async function cursoAdministracion(req, res, next) {
  try {
    const { projectId, cursoId } = req.params;
    res.json({ success: true, data: await administracion.cursoDeAdministracion(req, entero(projectId), entero(cursoId), {
      refrescar: req.query.refrescar === '1',
    }) });
  } catch (err) { next(err); }
}

// POST /api/tutores/mi-campus/tareas/:projectId/:cursoId/:tareaId/calificar — { alumnoId, nota, comentario }
// ESCRIBE en Moodle: la ruta solo se monta con el plugin aprobado (PLUGIN_MOODLE_EN_PRODUCCION).
export async function calificar(req, res, next) {
  try {
    const { projectId, cursoId, tareaId } = req.params;
    const { alumnoId, nota, comentario } = req.body || {};
    const n = Number(nota);
    if (!Number.isFinite(n) || n < 0) throw new AppError('La nota tiene que ser un número de 0 en adelante', 400, 'VALIDATION_ERROR');
    if (comentario != null && (typeof comentario !== 'string' || comentario.length > 20000)) throw new AppError('Comentario no válido', 400, 'VALIDATION_ERROR');
    res.json({ success: true, data: await correccion.calificar(req.user.userId, entero(projectId), entero(cursoId), entero(tareaId), { alumnoId: entero(alumnoId), nota: n, comentario: comentario || '' }) });
  } catch (err) { next(err); }
}

// GET /api/tutores/mi-campus/tareas/:projectId/:cursoId/:tareaId/archivo?alumnoId=&n= — un archivo
// entregado, sin enseñar el token del campus. Lo que no es PDF, imagen o texto se descarga:
// un HTML o un SVG que suba un alumno nunca se ejecuta con la sesión de la tutora.
export async function archivoEntregado(req, res, next) {
  try {
    const { projectId, cursoId, tareaId } = req.params;
    const n = Number(req.query.n);
    if (!Number.isInteger(n) || n < 0 || n > 1000) throw new AppError('Dato no válido', 400, 'VALIDATION_ERROR');
    const a = await correccion.archivo(req.user.userId, entero(projectId), entero(cursoId), entero(tareaId), entero(req.query.alumnoId), n);
    res.setHeader('Content-Type', a.tipo);
    res.setHeader('Content-Disposition', `${a.enLinea ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nombre)}`);
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(a.cuerpo);
  } catch (err) { next(err); }
}

// GET /api/tutores/curso/:productId/brochure — enlace temporal al PDF del curso.
//
// El enlace caduca: no se le da al profesor una direccion permanente que pueda
// acabar reenviada por ahi. Es el mismo mecanismo que usa el resto del CRM.
export async function brochureDelCurso(req, res, next) {
  try {
    const productId = parseInt(req.params.productId);
    if (ROLES_DE_TUTOR.includes(req.user.role)) {
      if (!(await model.imparteEsteCurso(req.user.userId, productId))) {
        throw new AppError('Ese curso no es tuyo', 403, 'FORBIDDEN');
      }
    } else {
      await exigirGestion(req);
      await exigirFormacionMia(req, productId);
    }
    const d = await model.brochureDelCurso(productId);
    if (!d) throw new AppError('Este curso todavía no tiene brochure subido', 404, 'SIN_BROCHURE');
    const { url } = await dossierService.getPresignedUrl(d.id, (await model.cursoDetalle(productId)).project_id);
    res.json({ success: true, data: { url, filename: d.filename_original, version: d.version } });
  } catch (err) { next(err); }
}

// POST /api/tutores/:id/contrasena — ponerle una contraseña nueva.
//
// Solo el super admin (#248, Diego 06/10: «que el superadmin pueda cambiar el
// correo y contraseña de todos los usuarios, tutores, gestores, todo»). Antes la
// ponía también quien gestiona colaboraciones.
//
// Con las mismas reglas que «Establece tu contraseña», repetida, y cerrando las
// sesiones abiertas del tutor: es el mismo cambio que desde Usuarios.
//
// Solo vale para TUTORES: por aqui no se le puede cambiar la clave a una
// gestora ni a un administrador, aunque se pruebe con su identificador.
// Desde el 09/10 también el admin, a los tutores de sus campus (Diego, #246: «sí, y
// admin»). Quien solo gestiona colaboraciones, no.
export async function cambiarContrasena(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'tutores.contrasena'))) {
      throw new AppError('Solo un superadmin o un admin puede cambiar la contraseña', 403, 'FORBIDDEN');
    }
    const id = parseInt(req.params.id);
    await exigirTutorDeMisCampus(req, id);
    const t = await model.ficha(id);
    if (!t) throw new AppError('Ese tutor no existe', 404, 'NOT_FOUND');
    const { password } = valida(adminSetPasswordSchema, req.body);
    await userService.setPassword(id, password, { porUserId: req.user.userId, ip: req.ip });
    res.json({ success: true, data: { id, nombre: t.nombre, email: t.email } });
  } catch (err) { next(err); }
}

// DELETE /api/tutores/:id — retirar a un profesor.
//
// No borra nada: lo desactiva y cierra sus cursos a dia de hoy. Sus comisiones
// se quedan donde estan —son dinero devengado— y si tiene algo pendiente de
// pagar se avisa en la respuesta, para que nadie lo retire creyendo que no
// debia nada.
export async function retirarTutor(req, res, next) {
  try {
    await exigirGestion(req);
    const id = parseInt(req.params.id);
    await exigirTutorDeMisCampus(req, id);
    const r = await model.retirarTutor(id);
    if (!r) throw new AppError('Ese tutor no existe', 404, 'NOT_FOUND');
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

// POST /api/tutores/:id/reactivar
export async function reactivarTutor(req, res, next) {
  try {
    await exigirGestion(req);
    const id = parseInt(req.params.id);
    await exigirTutorDeMisCampus(req, id);
    const r = await model.reactivarTutor(id);
    if (!r) throw new AppError('Ese tutor no existe', 404, 'NOT_FOUND');
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

// ─── Consultas de alumnos, fase 1 (#187): campus, empresas y matrícula ──────

/**
 * Lo que pasó al comprobar, dicho para la pantalla: un aviso por cada campus en
 * el que el tutor no está matriculado o que no se ha podido comprobar.
 */
export function avisosDeLaComprobacion(resultados, campus) {
  const nombre = (id) => campus.find((c) => c.project_id === id)?.campus || `el campus ${id}`;
  const avisos = [];
  for (const r of resultados || []) {
    if (r.error) {
      avisos.push(`${nombre(r.project_id)}: no se ha podido comprobar. ${r.error}`);
    } else if (r.estado === 'pendiente') {
      avisos.push(`${nombre(r.project_id)}: su correo no es usuario del campus. Queda pendiente de matrícula y no recibirá consultas de ese campus hasta que lo den de alta allí.`);
    } else if (r.estado === 'baja') {
      avisos.push(`${nombre(r.project_id)}: está de baja en el campus. No recibirá consultas de ese campus.`);
    } else if (r.sin_cursos) {
      // #1394: la cuenta existe, pero no da clase en ningún curso.
      avisos.push(`${nombre(r.project_id)}: sin cursos. ${campusTutor.AVISO_SIN_CURSOS}`);
    }
  }
  return avisos;
}

/**
 * Lo que enseña la ficha: campus, empresas, disponibilidad y avisos.
 *
 * Cada campus dice si es de quien mira (`gestionable`): sus vínculos con Moodle solo
 * los toca quien gestiona tutores en esa empresa (punto 2 de la revisión de la #689).
 * De un campus de otra empresa se ve que lo tiene y su estado, pero no su error, que
 * habla de la cuenta vinculada allí. La propia tutora y super admin/soporte, todo.
 */
async function panelDelTutor(req, id, avisos = []) {
  const [campusTodos, empresas, disp, mios] = await Promise.all([
    campusTutor.campusDelTutor(id),
    campusTutor.empresasDelTutor(id),
    campusTutor.disponibilidad(id),
    (veTodoElCrm(req.user) || req.user?.userId === id) ? null : campusDeLaPersona(req.user?.userId),
  ]);
  const campus = campusTodos.map((c) => (mios === null || mios.includes(c.project_id)
    ? { ...c, gestionable: true }
    : { ...c, gestionable: false, error: null }));
  return {
    campus,
    empresas,
    disponible: disp ? disp.consultas_disponible !== false : true,
    motivo_no_disponible: disp?.consultas_no_disponible_motivo || null,
    no_disponible_desde: disp?.consultas_no_disponible_desde || null,
    avisos,
  };
}

/** Lo común a todo lo de abajo: gestionar tutores, que sea de mis campus y que sea tutor. */
async function exigirTutorGestionable(req) {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
  await exigirGestion(req);
  await exigirTutorDeMisCampus(req, id);
  if (!(await campusTutor.esTutor(id))) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
  return id;
}

/**
 * Que el campus sea de quien pide (#245): poner un campus y vincular, buscar o
 * desvincular una cuenta de Moodle, solo en los campus de tu empresa (punto 2 de la
 * revisión de la #689). Super admin y soporte, en cualquiera. Un 403, como siempre
 * ha contestado «Asignar campus»: que la tutora existe ya lo sabe quien la gestiona.
 */
async function exigirCampusMio(req, projectId) {
  if (veTodoElCrm(req.user)) return;
  const mios = await campusDeLaPersona(req.user.userId);
  if (!mios.includes(Number(projectId))) throw new AppError('No tienes acceso a ese campus', 403, 'FORBIDDEN');
}

/** El `:projectId` de la ruta, o un 400. */
function campusDeLaRuta(req) {
  const projectId = parseInt(req.params.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0) throw new AppError('Campus no válido', 400, 'VALIDATION_ERROR');
  return projectId;
}

// GET /api/tutores/:id/campus
export async function campusDelTutor(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    // Como la ficha: el tutor ve lo suyo; el resto necesita gestionar.
    if (req.user.userId !== id) {
      await exigirTutorGestionable(req);
    }
    // Lo de ahora, sin pulsar el botón: si la última comprobación es vieja, se
    // repite. Si el campus no contesta, se enseña lo guardado (no falla la ficha).
    const { resultados, campus } = await campusTutor.comprobarSiHaceFalta(id)
      .catch(() => ({ resultados: [], campus: null }));
    res.json({ success: true, data: await panelDelTutor(req, id, campus ? avisosDeLaComprobacion(resultados, campus) : []) });
  } catch (err) { next(err); }
}

// POST /api/tutores/:id/empresas  { issuerId }
export async function asignarEmpresa(req, res, next) {
  try {
    const id = await exigirTutorGestionable(req);
    const { issuerId } = valida(empresaDelTutorSchema, req.body);
    if (!(await campusTutor.existeEmpresa(issuerId))) throw new AppError('Esa empresa no existe', 404, 'NOT_FOUND');
    const deLaEmpresa = await campusTutor.campusDeLaEmpresa(issuerId);
    // Una empresa entera da también sus campus futuros: solo quien ve todo el
    // CRM, o quien ya lleva todos los campus de esa empresa, puede darla. Si no,
    // se estaría dando acceso a campus que quien asigna no tiene (#245).
    if (!veTodoElCrm(req.user)) {
      const mios = await campusDeLaPersona(req.user.userId);
      if (!deLaEmpresa.length || deLaEmpresa.some((p) => !mios.includes(p))) {
        throw new AppError('Solo puedes dar una empresa entera si llevas todos sus campus. Asígnale los campus uno a uno.', 403, 'FORBIDDEN');
      }
    }
    await campusTutor.asignarEmpresa(id, issuerId, req.user.userId);
    const { resultados, campus } = await campusTutor.comprobarTutor(id, { soloProyectos: deLaEmpresa });
    res.json({ success: true, data: await panelDelTutor(req, id, avisosDeLaComprobacion(resultados, campus)) });
  } catch (err) { next(err); }
}

// DELETE /api/tutores/:id/empresas/:issuerId
export async function quitarEmpresa(req, res, next) {
  try {
    const id = await exigirTutorGestionable(req);
    const { issuerId } = valida(empresaDelTutorSchema, { issuerId: req.params.issuerId });
    if (!veTodoElCrm(req.user)) {
      const mios = await campusDeLaPersona(req.user.userId);
      const deLaEmpresa = await campusTutor.campusDeLaEmpresa(issuerId);
      if (deLaEmpresa.some((p) => !mios.includes(p))) {
        throw new AppError('Solo puede quitar la empresa entera quien lleva todos sus campus.', 403, 'FORBIDDEN');
      }
    }
    await campusTutor.quitarEmpresa(id, issuerId);
    res.json({ success: true, data: await panelDelTutor(req, id) });
  } catch (err) { next(err); }
}

// POST /api/tutores/:id/campus  { projectId }
export async function asignarCampus(req, res, next) {
  try {
    const id = await exigirTutorGestionable(req);
    const { projectId } = valida(campusDelTutorSchema, req.body);
    await exigirCampusMio(req, projectId);
    await campusTutor.asignarCampus(id, projectId);
    const { resultados, campus } = await campusTutor.comprobarTutor(id, { soloProyectos: [projectId] });
    res.json({ success: true, data: await panelDelTutor(req, id, avisosDeLaComprobacion(resultados, campus)) });
  } catch (err) { next(err); }
}

// POST /api/tutores/:id/campus/comprobar
export async function comprobarCampus(req, res, next) {
  try {
    const id = await exigirTutorGestionable(req);
    // Al pulsar el botón, también sus cursos, aunque se hayan contado hace poco (#1394).
    const { resultados, campus } = await campusTutor.comprobarTutor(id, { recontar: true });
    res.json({ success: true, data: await panelDelTutor(req, id, avisosDeLaComprobacion(resultados, campus)) });
  } catch (err) { next(err); }
}

// Su cuenta de Moodle en un campus (#679; punto 2 de la revisión de la #689). Las tres,
// en este orden: la tutora es de mis campus, el campus es mío (403 si no) y la tutora
// tiene ese campus (409 si no). El vínculo de otra empresa no se ve ni se toca.

// POST /api/tutores/:id/campus/:projectId/desvincular — olvida su cuenta de Moodle en ese campus y la busca de nuevo
export async function desvincularCuenta(req, res, next) {
  try {
    const id = await exigirTutorGestionable(req);
    const projectId = campusDeLaRuta(req);
    await exigirCampusMio(req, projectId);
    const { resultados, campus } = await campusTutor.desvincularCuenta(id, projectId);
    res.json({ success: true, data: await panelDelTutor(req, id, avisosDeLaComprobacion(resultados, campus)) });
  } catch (err) { next(err); }
}

// GET /api/tutores/:id/campus/:projectId/buscar-cuenta?q= — su cuenta de Moodle por su correo de Moodle
export async function buscarCuentaMoodle(req, res, next) {
  try {
    const id = await exigirTutorGestionable(req);
    const projectId = campusDeLaRuta(req);
    await exigirCampusMio(req, projectId);
    const cuenta = await campusTutor.buscarCuentaMoodle(id, projectId, req.query.q);
    res.json({ success: true, data: cuenta ? { id: cuenta.id, nombre: cuenta.nombre, email: cuenta.email, suspendido: cuenta.suspendido } : null });
  } catch (err) { next(err); }
}

// POST /api/tutores/:id/campus/:projectId/vincular  { moodleUserId, excepcionAdminDelSitio? } — vincular a mano esa cuenta
// `excepcionAdminDelSitio: true` (Diego, 24/11): enlazar igual la cuenta de administración del
// sitio porque ella da clase con ella. Solo `true` de verdad cuenta como confirmación; la ruta ya
// pide `tutores.gestionar`, y queda anotado quién lo confirmó.
export async function vincularCuentaMoodle(req, res, next) {
  try {
    const id = await exigirTutorGestionable(req);
    const projectId = campusDeLaRuta(req);
    const moodleUserId = parseInt(req.body?.moodleUserId);
    if (!Number.isInteger(moodleUserId) || moodleUserId <= 0) throw new AppError('Cuenta de Moodle no válida', 400, 'VALIDATION_ERROR');
    await exigirCampusMio(req, projectId);
    const cuenta = await campusTutor.vincularAMano(id, projectId, moodleUserId, {
      excepcionAdminDelSitio: req.body?.excepcionAdminDelSitio === true,
      porQuien: Number.isInteger(req.user?.userId) && req.user.userId > 0 ? req.user.userId : null,
    });
    res.json({ success: true, data: { ...(await panelDelTutor(req, id, [])), admin_del_sitio: Boolean(cuenta?.adminDelSitio) } });
  } catch (err) { next(err); }
}

// GET /api/tutores/:id/redaccion-moodle — la redactora en Moodle (CRM#1026): su cuenta de cada
// campus y si es profesora de los cursos que redacta. Solo lee. Solo los campus de quien mira.
export async function redaccionMoodle(req, res, next) {
  try {
    const id = await exigirTutorGestionable(req);
    const campusVisibles = veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user.userId);
    const data = await redaccionEnMoodle(id, { campusVisibles });
    if (!data) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// GET /api/tutores/mi-campus/redaccion-moodle — lo mismo, para la propia redactora en «Mi
// campus» (CRM#1026, Diego en CRM#1059). Siempre con el id del token: la ruta no recibe ninguno.
export async function miRedaccionMoodle(req, res, next) {
  try {
    const data = await redaccionEnMoodle(req.user.userId, { ella: true });
    if (!data) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// ─── Supervisión de tutores (la dirección, 26/11/2026) ─────────────────────────────
// Todo de lectura y recortado a los campus de quien mira (`tutor.supervision.js`).

// GET /api/tutores/supervision
export async function supervisionLista(req, res, next) {
  try {
    res.json({ success: true, data: await supervision.lista(req) });
  } catch (err) { next(err); }
}

// GET /api/tutores/supervision/resumen-semanal — la vista previa del correo de los lunes (#877).
export async function supervisionResumenSemanal(req, res, next) {
  try {
    res.json({ success: true, data: await vistaPreviaDelResumen(req) });
  } catch (err) { next(err); }
}

// GET /api/tutores/supervision/:id/mi-campus[?refrescar=1]
export async function supervisionMiCampus(req, res, next) {
  try {
    const { id, refrescar } = valida(supervisionMiCampusSchema, { ...req.params, ...req.query });
    res.json({ success: true, data: await supervision.miCampusDe(req, id, { refrescar }) });
  } catch (err) { next(err); }
}

// GET /api/tutores/supervision/:id/tareas
export async function supervisionTareas(req, res, next) {
  try {
    const { id } = valida(supervisionTutorSchema, req.params);
    res.json({ success: true, data: await supervision.tareasDe(req, id) });
  } catch (err) { next(err); }
}

// GET /api/tutores/supervision/:id/redaccion-moodle
export async function supervisionRedaccion(req, res, next) {
  try {
    const { id } = valida(supervisionTutorSchema, req.params);
    res.json({ success: true, data: await supervision.redaccionDe(req, id) });
  } catch (err) { next(err); }
}

// PATCH /api/tutores/:id/disponible  { disponible, motivo }
export async function cambiarDisponible(req, res, next) {
  try {
    const id = await exigirTutorGestionable(req);
    const { disponible, motivo } = valida(disponibleSchema, req.body);
    await campusTutor.ponerDisponible(id, disponible, motivo);
    // El chat directo de los campus con el plugin del CRM (#679) deja de llevarle alumnos
    // (o vuelve a hacerlo). Sin esperar: un campus que no contesta no frena la ficha.
    query('SELECT project_id FROM tutor_campus WHERE tutor_id = $1', [id])
      .then(({ rows }) => avisarDisponibilidad(rows.map((r) => Number(r.project_id))))
      .catch((err) => logger.warn({ tutorId: id, err: err.message }, 'tutores: no se ha avisado a los campus de la disponibilidad'));
    res.json({ success: true, data: await panelDelTutor(req, id) });
  } catch (err) { next(err); }
}
