import { idDeFicha } from '../../shared/utils/idDeFicha.js';
import * as leadService from '../leads/lead.service.js';
import { condicionDeCompartidas } from '../conversions/compartidas.js';
// La parte de cada gestora en una venta compartida: UNA sola forma (#875).
import { esDeLaGestora, pesoDeLaGestora } from '../conversions/parteDeGestora.js';
import * as conversionService from '../conversions/conversion.service.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { query, getClient } from '../../shared/config/db.js';
import { esRolDeGestora, alcanceComercial, dentroDelAlcance } from '../../shared/utils/roles.js';
import { comoLista, SIN_PRUEBAS } from '../../shared/utils/ambito.js';
// El país de entrada del prospecto de cada venta (#221).
import { sqlPaisDeLaVenta, sqlPaisDelLead } from '../leads/pais.js';
// Lo facturado tiene UNA definición y vive en los informes (#224).
import { IMPORTE_FACTURADO, FACTURA_QUE_CUENTA } from '../reports/report.model.js';
import { buscarVentaRepetida, errorVentaYaExiste } from '../conversions/venta-repetida.js';
import { findFichasParecidasConVentaOCobro, errorFichaParecida } from '../leads/lead.model.js';

/**
 * Registra una venta — flujo orquestado:
 *   1. Crea lead manual (round-robin asigna gestor, o se autoasigna al creador si es gestor/admin).
 *   2. Cambia status a 'convertido'.
 *   3. Crea conversion con fecha_conversion = fecha_pago indicada.
 *   4. Si importe_pagado > 0 → registra el pago (la conversion ya admite importe_pagado en create).
 *
 * Por la fecha el sistema marca internamente si es retroactiva (informativo).
 */
/*
 * `opciones.comprobarRepetida` (CRM#898), por defecto sí. Solo la apaga la
 * compra directa de la web (Stripe): la crea el CRM sin nadie delante que
 * pueda elegir entre apuntar el cobro o crear otra, y un 409 dejaría el cargo
 * sin venta. Si repite, sale en «Posibles repetidas».
 */
export async function createSale(data, requestUser, { comprobarRepetida: mirarRepetida = true } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const isRetroactive = data.fecha_pago < today;
  const importePagado = data.importe_pagado ?? data.importe_total;
  if (importePagado > data.importe_total) {
    throw new AppError('importe_pagado no puede ser mayor que importe_total', 400, 'INVALID_AMOUNT');
  }

  let leadId;
  let leadResult = { duplicado: false, duplicado_de: null };

  // ¿ESTE ALUMNO YA TIENE ESTE PROGRAMA? (CRM#898). Se mira ANTES de tocar
  // nada: con cliente nuevo, el alta crea el prospecto, y un 409 después
  // dejaría una ficha suelta. Sin `forzar`, 409 con la venta que existe.
  const forzar = Boolean(data.forzar);
  let repetida = null;
  const comprobarRepetida = async (quien) => {
    if (!mirarRepetida || !data.producto_interes_id) return;
    repetida = await buscarVentaRepetida({ projectId: data.project_id, productoId: data.producto_interes_id, ...quien });
    if (repetida && !forzar) throw errorVentaYaExiste(repetida);
  };

  // FICHA PARECIDA CON VENTA O COBRO (#1021/#1430). Se mira ANTES de crear
  // nada, igual que «venta repetida»: con `forzar_ficha_parecida` se crea
  // igualmente. Sin nadie delante (Stripe, `mirarRepetida` apagado) no se
  // pregunta: no hay quien conteste.
  const forzarFichaParecida = Boolean(data.forzar_ficha_parecida);
  let fichasParecidas = [];
  const comprobarFichaParecida = async ({ leadId: fpLeadId = null, nombre, email, telefono }) => {
    if (!mirarRepetida) return;
    const encontradas = await findFichasParecidasConVentaOCobro({
      projectId: data.project_id,
      leadId: fpLeadId,
      nombre,
      email,
      telefono,
      productoInteresId: data.producto_interes_id,
    });
    if (!encontradas.length) return;
    // Correo y teléfono de una ficha que quien vende no puede abrir no se
    // enseñan: solo el nombre y que es de otra gestora (misma regla que
    // decide si puede abrir un prospecto).
    const alcance = await alcanceComercial(requestUser);
    fichasParecidas = encontradas.map(({ responsable_id, ...f }) => (
      dentroDelAlcance(alcance, responsable_id)
        ? f
        : { ...f, email: null, telefono: null, de_otra_gestora: true }
    ));
    if (!forzarFichaParecida) throw errorFichaParecida(fichasParecidas);
  };

  if (data.lead_id) {
    // Modo "cliente existente": usar el lead seleccionado tal cual.
    const existing = await query(`SELECT id, nombre, email, telefono, project_id FROM leads WHERE id = $1 AND deleted_at IS NULL`, [data.lead_id]);
    if (!existing.rows[0]) throw new AppError('Cliente no encontrado', 404, 'LEAD_NOT_FOUND');
    if (existing.rows[0].project_id !== data.project_id) {
      throw new AppError('El cliente no pertenece al proyecto seleccionado', 400, 'WRONG_PROJECT');
    }
    leadId = existing.rows[0].id;
    // «Asignármela y registrar la venta» (CRM-ISEIE#951, gemela de CRM#1337):
    // el prospecto es de otra gestora (o de una que ya no está) y quien
    // registra se lo queda. Si la venta es repetida, tiene que salir 409
    // ANTES de tocar nada — igual que con cliente nuevo — porque si no, el
    // prospecto quedaría reasignado aunque la venta nunca se cree. Por eso
    // comprobarRepetida va primero, y reassign() justo antes de crear la
    // conversion — con el destino siempre quien registra, no hace falta el
    // permiso de reasignar prospectos de cualquiera. Si falla (la gestora que
    // registra está desactivada, caso que no debería darse), que suba: mejor
    // un 400 claro que una venta a medias.
    await comprobarRepetida({ leadId });
    await comprobarFichaParecida({ leadId, nombre: existing.rows[0].nombre, email: existing.rows[0].email, telefono: existing.rows[0].telefono });
    if (data.tomar_prospecto && requestUser?.userId) {
      await leadService.reassign(leadId, requestUser.userId, requestUser.userId);
    }
  } else {
    await comprobarRepetida({ email: data.email || null, nombre: data.nombre || null });
    await comprobarFichaParecida({ nombre: data.nombre || null, email: data.email || null, telefono: data.telefono || null });
    // Modo "cliente nuevo": crear lead manual con canal=directo.
    // createManualLead detecta duplicados: si existe lead con mismo email/tel, lo reusa.
    // Si quien registra es admin/superadmin → dejamos round-robin (no se auto-asignan ventas).
    // Si es gestor → se le asigna a sí mismo (es su venta).
    // Con «sin gestora» no se pasa creador NI se reparte: la venta no es de
    // nadie a proposito. Sin esto, un gestor se la queda (el creador se queda
    // el lead) y un admin se la encaja al round-robin, que se la da a alguien
    // que no ha vendido nada. Las dos cosas acaban en el mismo sitio: un
    // informe que atribuye una venta a quien solo la apunto.
    const sinGestora = Boolean(data.sin_gestora);
    const passCreator = !sinGestora && requestUser && esRolDeGestora(requestUser.role) ? requestUser : null;
    try {
      leadResult = await leadService.createManualLead(
        {
          project_id: data.project_id,
          nombre: data.nombre,
          email: data.email || null,
          telefono: data.telefono || null,
          producto_interes_id: data.producto_interes_id,
          canal: 'directo',
          notas: isRetroactive
            ? `[Venta histórica registrada el ${today} con fecha de pago ${data.fecha_pago}]${data.notas ? '\n' + data.notas : ''}`
            : (data.notas || null),
          custom_fields: undefined,
        },
        { creatorUser: passCreator, sinResponsable: sinGestora }
      );
    } catch (err) {
      logger.error({ err: err.message, data }, 'createSale: createManualLead failed');
      throw err;
    }
    leadId = leadResult.lead_id;

    // UNA VENTA DEL PASADO CON CLIENTE NUEVO: la ficha entra el dia de la venta.
    //
    // Ana, 28/09: registrar la venta del 22/09 de una clienta nueva daba «la
    // fecha de la venta es anterior a la fecha de entrada del prospecto». Y no
    // habia forma de pasar: la ficha la crea ESTE MISMO alta, asi que nace hoy,
    // y una venta de antes de hoy siempre quedaba antes. Pasaba con «cliente
    // nuevo» y con «sin gestora», es decir, con toda venta historica de alguien
    // que no estaba ya en el CRM.
    //
    // Si alguien compro el dia 22, existia el dia 22: la entrada se lleva a la
    // fecha de la venta. SOLO para la ficha que acaba de crear este alta --los
    // ultimos minutos--, y solo hacia atras. A una ficha que ya estaba no se le
    // toca la fecha: ahi el control sigue en pie, porque si la venta cae antes
    // de su entrada puede ser la fecha de la venta la que esta mal.
    //
    // A mediodia y no a medianoche, para que ningun cambio de zona horaria la
    // empuje al dia de antes.
    if (isRetroactive) {
      await query(
        `UPDATE leads SET fecha_solicitud = ($2::date + interval '12 hours'), updated_at = NOW()
          WHERE id = $1
            AND created_at > NOW() - interval '10 minutes'
            AND COALESCE(fecha_solicitud, created_at)::date > $2::date`,
        [leadId, data.fecha_pago],
      );
    }
  }

  // 2) Cambiar status a convertido (si ya estaba convertido, no falla)
  try {
    await leadService.changeStatus(leadId, 'convertido', isRetroactive ? 'Venta histórica registrada' : 'Venta registrada', requestUser?.userId || null);
  } catch (err) {
    if (err.code !== 'SAME_STATUS') {
      logger.warn({ err: err.message, leadId }, 'createSale: changeStatus warn');
    }
  }

  // 2b) Guardar identificación fiscal y/o dirección fiscal en el lead si vinieron
  //     con la venta. Sirve para cliente nuevo y para actualizar uno existente.
  //     UPDATE conjunto para no hacer 2 queries.
  const hasNif = data.identificacion_fiscal && String(data.identificacion_fiscal).trim();
  const hasAddr = data.direccion_fiscal && String(data.direccion_fiscal).trim();
  if (hasNif || hasAddr) {
    try {
      const sets = [];
      const params = [];
      let idx = 1;
      if (hasNif) {
        sets.push(`identificacion_fiscal = $${idx++}`);
        params.push(String(data.identificacion_fiscal).trim().slice(0, 50));
      }
      if (hasAddr) {
        sets.push(`direccion_fiscal = $${idx++}`);
        params.push(String(data.direccion_fiscal).trim().slice(0, 500));
      }
      params.push(leadId);
      await query(`UPDATE leads SET ${sets.join(', ')} WHERE id = $${idx}`, params);
    } catch (err) {
      logger.warn({ err: err.message, leadId }, 'createSale: no se pudieron guardar datos fiscales (no bloqueante)');
    }
  }

  // 3) Crear conversion
  // El nombre del programa lo pone conversion.service con el id del catálogo. Aquí
  // NUNCA va el cliente (#160): si no hay producto (el del link se borró), la venta
  // dice que falta, con la etiqueta que Ventas y «Posibles repetidas» ya conocen.
  const conversion = await conversionService.create(
    {
      lead_id: leadId,
      project_id: data.project_id,
      producto_contratado: 'Pendiente de registrar',
      producto_contratado_id: data.producto_interes_id,
      importe_total: data.importe_total,
      importe_pagado: importePagado,
      metodo_pago: data.metodo_pago || null,
      fecha_conversion: data.fecha_pago,
      fecha_compromiso_pago: importePagado < data.importe_total ? data.fecha_pago : null,
      notas_pago: data.notas || null,
      // Inicio del curso (#767): con ella se programa la matrícula en Moodle.
      ...(data.fecha_inicio ? { fecha_inicio: data.fecha_inicio } : {}),
      // En ISEIE, sin decirlo, el 21 % se suma ENCIMA del importe. El formulario no
      // lo manda (no está en createSaleSchema) y sigue igual; lo pide quien sabe que
      // el importe ya es el precio final, como la compra directa de la web (puerta 6).
      ...(data.iva_incluido != null ? { iva_incluido: Boolean(data.iva_incluido) } : {}),
      ...(forzar ? { forzar: true } : {}),
      // «Enviar factura automáticamente» y su correo (#452, 24/11): lo guarda la venta.
      ...(data.envio_factura ? { envio_factura: data.envio_factura } : {}),
      ...(data.datos_fiscales ? { datos_fiscales: data.datos_fiscales } : {}),
    },
    requestUser?.userId || null,
    // Ya mirado arriba, con el alumno tal como llegó (correo y nombre del
    // cliente nuevo incluidos): no se vuelve a buscar.
    { repetida },
  );

  // 3b) DE QUIEN ES LA VENTA, cuando se dice a proposito.
  //
  // Se guarda en la venta en vez de dejarlo al COALESCE con el responsable del
  // lead. No es lo mismo: el responsable del lead cambia --se reasigna un
  // prospecto y ya esta-- y entonces una venta cerrada en marzo empezaria a
  // contar para quien no la hizo. La venta es un hecho con fecha; su dueña
  // tambien.
  //
  // Se comprueba que esa persona exista, este activa y tenga el proyecto: un id
  // inventado en la peticion dejaria la venta apuntando a nadie.
  if (data.vendedora_id) {
    const { rowCount } = await query(
      `UPDATE conversions SET vendedora_id = $1, updated_at = NOW()
        WHERE id = $2
          AND EXISTS (SELECT 1 FROM users u
                        JOIN user_projects up ON up.user_id = u.id
                                             AND up.project_id = $3 AND up.active
                       WHERE u.id = $1 AND u.active)`,
      [data.vendedora_id, conversion.id, data.project_id],
    );
    if (!rowCount) {
      logger.warn({ conversionId: conversion.id, vendedoraId: data.vendedora_id },
        'venta de otra gestora: esa persona no tiene el proyecto, la venta queda sin vendedora');
    }
  }

  // 4) Si es pago fraccionado, generar las cuotas previstas.
  // El gestor envía un array `installments: [{importe_previsto, fecha_vencimiento}]`
  // que ya viene validado en el frontend (suman el total, importes>0).
  let installmentsCreated = 0;
  if (data.metodo_pago === 'fraccionado' && Array.isArray(data.installments) && data.installments.length >= 2) {
    try {
      const installmentsModule = await import('../conversions/installments.model.js');
      // installments.model.js expone createForConversion / generateFromList — usamos la lista provista.
      if (typeof installmentsModule.createFromList === 'function') {
        installmentsCreated = await installmentsModule.createFromList(conversion.id, data.installments);
      } else {
        // Fallback: INSERT directo. La lista ya viene validada del frontend.
        for (let i = 0; i < data.installments.length; i++) {
          const it = data.installments[i];
          await query(
            `INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento)
             VALUES ($1, $2, $3, $4)`,
            [conversion.id, i + 1, it.importe_previsto, it.fecha_vencimiento]
          );
        }
        installmentsCreated = data.installments.length;
      }
      // El pago inicial salda su cuota (CRM#888). El plan de este formulario
      // suma el TOTAL, con el pago de hoy dentro como cuota 1; el pago se
      // guardaba con la venta y las cuotas después, todas pendientes, y el
      // cobro del mes siguiente acababa saldando la cuota 1.
      const { saldarCuotas } = await import('../conversions/saldar-cuotas.js');
      const c = await getClient();
      try {
        await c.query('BEGIN');
        await saldarCuotas(c, conversion.id);
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally { c.release(); }
      logger.info({ conversionId: conversion.id, installmentsCreated }, 'createSale: cuotas generadas');
    } catch (err) {
      // No rompemos la venta si fallan las cuotas — el gestor las puede crear luego.
      logger.error({ err: err.message, conversionId: conversion.id }, 'createSale: error generando cuotas (no bloqueante)');
    }
  }

  return {
    sale_id: conversion.id,
    lead_id: leadId,
    conversion_id: conversion.id,
    retroactiva: isRetroactive,
    duplicado: !!leadResult.duplicado,
    duplicado_de: leadResult.duplicado_de || null,
    fecha_pago: data.fecha_pago,
    importe_total: data.importe_total,
    importe_pagado: importePagado,
    installments_created: installmentsCreated,
    fichas_parecidas: fichasParecidas,
  };
}

/*
  El nombre del programa, limpio.

  Estaba escrito tres veces en la misma consulta y era la línea más larga del
  fichero. Sacarlo aquí no cambia lo que hace: permite preguntar por él sin
  repetirlo una cuarta vez.

  Quita el prefijo «Producto/servicio: servicio académico,» y el «pago
  mensualidad N», que hacían que ese texto saliera como el producto más vendido
  y partían un mismo curso en varias filas.
*/
const NOMBRE_LIMPIO = `NULLIF(TRIM(regexp_replace(regexp_replace(regexp_replace(c.producto_contratado, '^[[:space:]]*Producto/servicio:[[:space:]]*servicio[[:space:]]+acad[eé]mico[,;]?[[:space:]]*', '', 'i'), '^[[:space:]]*pago[[:space:]]+(de[[:space:]]+)?(la[[:space:]]+)?(mensualidad|cuota|matr[ií]cula)[^,]*[,]?[[:space:]]*', '', 'i'), '^[[:space:]]*servicio[[:space:]]+acad[eé]mico[[:space:]]*$', '', 'i')), '')`;

const PRODUCTO = `COALESCE(p.nombre, ${NOMBRE_LIMPIO}, '— sin producto —')`;

/*
  Una ficha que NO dice qué se vendió.

  Diego (#100): «el primer puesto de Programas más vendidos es "— Pendiente de
  registrar —"». Y tenía razón en que eso no es un programa: es la ausencia de
  uno. Un ranking cuyo número uno es «no lo sabemos» no dice nada.

  OJO CON QUÉ SE DESCARTA. Solo el hueco: la etiqueta «pendiente de registrar» y
  la ficha sin texto ninguno. Un nombre de curso escrito a mano SÍ cuenta aunque
  no esté atado al catálogo, porque ahí sí se sabe qué se vendió. Descartarlas
  todas por no tener `producto_contratado_id` escondería ventas reales, que es
  el error contrario y peor.

  No se tiran: se cuentan aparte y la pantalla las enseña como lo que son, un
  agujero de registro que hay que rellenar (#41).
*/
const SIN_ASIGNAR = `(c.producto_contratado_id IS NULL
    AND (${NOMBRE_LIMPIO} IS NULL OR ${NOMBRE_LIMPIO} ~* 'pendiente de registrar'))`;

/**
 * Top programas vendidos — agrupado por producto. Usado en Ventas («Cursos
 * vendidos») y en Finanzas · Ingresos.
 *
 * LA MISMA REGLA QUE LAS TARJETAS DE VENTAS (#225, Diego 10/10). Antes esta
 * consulta contaba TODAS las fichas —con mensualidades y con ventas sin ningún
 * cobro— mientras las tarjetas de arriba (`filtrosVentas`) solo cuentan ventas
 * con algún cobro y sin mensualidades. En ISEIE, septiembre: tarjetas 54 ·
 * 37.050 €, «Cursos vendidos» 55 · 40.525,20 € y Claude 56 · 40.725,20 €. Tres
 * cifras para la misma pregunta.
 *
 * Ahora:
 *   · `productos` y `totales` son las ventas CON algún cobro: lo mismo que las
 *     tarjetas, céntimo a céntimo.
 *   · `sinCobro` son las que aún no tienen ningún cobro. Diego: «se enseñan
 *     aparte, como "ventas sin cobro (en proformas)"; cuando se cobran pasan a
 *     contar como venta». Cobradas + sin cobro = lo que dice Claude.
 *   · `sinAsignar` (ventas que no dicen qué programa) va DENTRO de `totales`.
 *     La tarjeta sumaba solo las filas del ranking y esa venta se perdía: es la
 *     de 200 € que faltaba entre «Cursos vendidos» (55) y Claude (56).
 *   · `totales` se calcula en el servidor y sin LIMIT. La tarjeta sumaba las
 *     filas que le llegaban, y el controlador corta en 50: con un año entero
 *     el total se quedaba corto sin avisar.
 *
 * El cobrado sale de los apuntes (`conversion_payments`), como en las
 * tarjetas, y no de `importe_pagado`, que declara de más.
 *
 * @param {{ projectId?: number|null, limit?: number, days?: number|null }} opts
 *   days=null → all-time. days=30 → últimos 30 días.
 * @returns {{ productos: Array, sinAsignar: { ventas, facturado, cobrado },
 *             totales: { ventas, facturado, cobrado }, sinCobro: { ventas, importe } }}
 *   (`facturado` aquí es lo VENDIDO, el importe de la venta: el nombre se
 *   queda por no romper a quien ya lo lee.)
 */
export async function getTopProducts({ projectId, projectIds = null, limit = 10, days = null, from = null, to = null, responsableId = null, paisEntrada = null, compartidas = null } = {}) {
  const params = [];
  const where = [];
  const listaTop = comoLista(projectId, projectIds);
  if (listaTop) { params.push(listaTop); where.push(`c.project_id = ANY($${params.length}::int[])`); }
  else where.push(SIN_PRUEBAS('c.project_id'));
  // País de entrada del prospecto de la venta (#221).
  if (paisEntrada) { params.push(paisEntrada); where.push(`${sqlPaisDeLaVenta('c')} = $${params.length}`); }
  // Solo compartidas o solo enteras (#186). La parte de cada gestora no cambia.
  const repartoTop = condicionDeCompartidas(compartidas, 'c');
  if (repartoTop) where.push(repartoTop);
  // Por gestora, mirando el reparto —igual que las tarjetas—, y con SU parte
  // del importe: una venta atendida entre dos es media para cada una.
  let PESO = '1';
  if (responsableId) {
    // Una o varias (el equipo de una administradora, 09/11/2026): la parte de
    // todas ellas juntas.
    params.push(idsDe(responsableId));
    where.push(esDeLaGestora('c', `$${params.length}`));
    PESO = pesoDeLaGestora('c', `$${params.length}`);
  }
  if (days) { params.push(days); where.push(`c.fecha_conversion >= (CURRENT_DATE - ($${params.length}::int))`); }
  // Rango de fechas explícito (tiene prioridad de uso desde el frontend: hoy/semana/mes/personalizado).
  if (from) { params.push(from); where.push(`c.fecha_conversion >= $${params.length}::date`); }
  if (to) { params.push(to); where.push(`c.fecha_conversion <= $${params.length}::date`); }
  // Una ficha marcada como mensualidad no es una venta nueva.
  where.push('NOT c.es_mensualidad');
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const join = `FROM conversions c
     LEFT JOIN products p ON p.id = c.producto_contratado_id`;
  const COBRADO_C = `(SELECT COALESCE(SUM(cp.importe), 0)
                        FROM conversion_payments cp WHERE cp.conversion_id = c.id)`;

  // Los totales, el hueco sin programa y lo que aún no tiene cobro, de una vez
  // y ANTES del LIMIT: si se filtraran despues, quitar la fila de «pendiente de
  // registrar» dejaria el ranking con un puesto menos de los pedidos.
  const { rows: [t] } = await query(
    `SELECT COUNT(*) FILTER (WHERE x.con_cobro)::int AS ventas,
            ROUND(COALESCE(SUM(x.importe) FILTER (WHERE x.con_cobro), 0), 2)::numeric AS facturado,
            ROUND(COALESCE(SUM(x.cobrado) FILTER (WHERE x.con_cobro), 0), 2)::numeric AS cobrado,
            COUNT(*) FILTER (WHERE x.con_cobro AND x.sin_asignar)::int AS hueco_ventas,
            ROUND(COALESCE(SUM(x.importe) FILTER (WHERE x.con_cobro AND x.sin_asignar), 0), 2)::numeric AS hueco_facturado,
            ROUND(COALESCE(SUM(x.cobrado) FILTER (WHERE x.con_cobro AND x.sin_asignar), 0), 2)::numeric AS hueco_cobrado,
            COUNT(*) FILTER (WHERE NOT x.con_cobro)::int AS sin_cobro_ventas,
            ROUND(COALESCE(SUM(x.importe) FILTER (WHERE NOT x.con_cobro), 0), 2)::numeric AS sin_cobro_importe
       FROM (SELECT c.importe_total * ${PESO} AS importe,
                    ${COBRADO_C} * ${PESO} AS cobrado,
                    EXISTS (SELECT 1 FROM conversion_payments cpx WHERE cpx.conversion_id = c.id) AS con_cobro,
                    ${SIN_ASIGNAR} AS sin_asignar
             ${join}
             ${whereSql}) x`,
    params
  );

  params.push(limit);
  const { rows } = await query(
    `SELECT
       c.producto_contratado_id AS product_id,
       -- Manda el producto del CATALOGO; si no lo tiene, el texto libre limpio.
       ${PRODUCTO} AS producto,
       COUNT(*)::int AS ventas,
       ROUND(COALESCE(SUM(c.importe_total * ${PESO}), 0), 2)::numeric AS facturado,
       ROUND(COALESCE(SUM(${COBRADO_C} * ${PESO}), 0), 2)::numeric AS cobrado,
       MAX(c.fecha_conversion) AS ultima_venta
     ${join}
     ${whereSql}
       AND EXISTS (SELECT 1 FROM conversion_payments cpx WHERE cpx.conversion_id = c.id)
       AND NOT ${SIN_ASIGNAR}
     GROUP BY ${PRODUCTO}, c.producto_contratado_id, p.nombre
     ORDER BY ventas DESC, facturado DESC
     LIMIT $${params.length}`,
    params
  );
  return {
    productos: rows.map((r) => ({
      product_id: r.product_id,
      producto: r.producto,
      ventas: r.ventas,
      facturado: Number(r.facturado),
      cobrado: Number(r.cobrado),
      ultima_venta: r.ultima_venta,
    })),
    sinAsignar: {
      ventas: t.hueco_ventas,
      facturado: Number(t.hueco_facturado),
      cobrado: Number(t.hueco_cobrado),
    },
    totales: {
      ventas: t.ventas,
      facturado: Number(t.facturado),
      cobrado: Number(t.cobrado),
    },
    sinCobro: {
      ventas: t.sin_cobro_ventas,
      importe: Number(t.sin_cobro_importe),
    },
  };
}

/**
 * LO FACTURADO, para el Dashboard (#224).
 *
 * Diego, 10/10: «el Dashboard cuenta lo FACTURADO, también en el bloque del
 * equipo, porque hay ventas sin gestora que tienen que facturarse». Antes el
 * bloque del equipo y «Productos vendidos · Mes» medían cosas distintas (con
 * CEDIA, 1–3 oct: 1.145 € · 4 ventas contra 3.195 € · 5 ventas) y el bloque se
 * dejaba fuera lo que no era de ninguna gestora.
 *
 * QUÉ ES «FACTURADO»: la definición que ya tenía el CRM, la de los informes
 * (`IMPORTE_FACTURADO` y `FACTURA_QUE_CUENTA` en report.model.js), no una
 * nueva. Total de la factura con IVA, por fecha de EMISIÓN; facturas normales
 * y abonos (que restan); ni proformas, ni borradores, ni anuladas; y solo las
 * que cuelgan de una venta, porque es la venta la que dice de quién es y qué
 * se vendió. Es lo mismo que la columna «Facturado» del informe de asesoras, y
 * lo que cuenta Facturación, el módulo que la auditoría da por fiable.
 *
 * UNA SOLA CONSULTA PARA LAS DOS CIFRAS. Las filas por gestora y las filas por
 * producto salen de la misma CTE (`fac`), así que suman lo mismo por
 * construcción, no por casualidad:
 *
 *   gestoras + sin_gestora  =  total  =  productos + sin_producto
 *
 * «Sin gestora» es la parte de las ventas que no tienen vendedora ni
 * responsable (`conversion_reparto` con `vendedora_id` NULL). Con el reparto,
 * una venta compartida se reparte por su peso y nunca se cuenta dos veces.
 * Ojo: nada de JOIN a `user_projects` aquí, que multiplica las sumas.
 *
 * «VENTAS» = ventas con alguna factura (no abono) emitida en el periodo. Una
 * venta con tres facturas de cuotas en el mismo mes es una venta.
 *
 * LAS RECTIFICATIVAS, APARTE EN LOS PRODUCTOS (#534). Restaban dentro de su
 * producto: en octubre, «Cuentoterapia −541,67 €» (108,33 € facturados menos la
 * R-2026/0002 de −650 €) y «Tarot Terapéutico (dolor emocional) 0,00 €». Ahora
 * cada producto enseña lo FACTURADO (sin abonos) y los abonos van en su fila,
 * `rectificativas`, con su detalle por producto. El total no cambia:
 *
 *   gestoras + sin_gestora  =  total  =  productos + sin_producto + rectificativas
 *
 * Las gestoras siguen netas (con sus abonos dentro): es su ranking.
 *
 * @param {{ projectId?, projectIds?, from?, to?, responsableId? }} opts
 *   `responsableId`: solo la parte de esa gestora (una gestora ve lo suyo).
 */
export async function getFacturado({ projectId = null, projectIds = null, from = null, to = null, responsableId = null, paisEntrada = null, compartidas = null } = {}) {
  const params = [];
  const w = [FACTURA_QUE_CUENTA];
  const lista = comoLista(projectId, projectIds);
  if (lista) { params.push(lista); w.push(`c.project_id = ANY($${params.length}::int[])`); }
  else w.push(SIN_PRUEBAS('c.project_id'));
  if (paisEntrada) { params.push(paisEntrada); w.push(`${sqlPaisDeLaVenta('c')} = $${params.length}`); }
  // Solo compartidas o solo enteras (#186).
  const repartoFac = condicionDeCompartidas(compartidas, 'c');
  if (repartoFac) w.push(repartoFac);
  if (from) { params.push(from); w.push(`i.fecha_emision >= $${params.length}::date`); }
  if (to) { params.push(to); w.push(`i.fecha_emision <= $${params.length}::date`); }
  let soloGestora = '';
  if (responsableId) { params.push(idsDe(responsableId)); soloGestora = `WHERE r.vendedora_id = ANY($${params.length}::int[])`; }

  const CTE = `WITH fac AS (
      SELECT i.conversion_id,
             SUM(${IMPORTE_FACTURADO}) AS facturado,
             -- Lo que restan los abonos (negativo): va aparte en los productos.
             COALESCE(SUM(${IMPORTE_FACTURADO}) FILTER (WHERE i.tipo = 'rectificativa'), 0) AS rectificado,
             BOOL_OR(i.tipo = 'normal') AS con_factura
        FROM invoices i
        JOIN conversions c ON c.id = i.conversion_id
       WHERE ${w.join(' AND ')}
       GROUP BY i.conversion_id
    ),
    rep AS (
      SELECT f.conversion_id, f.facturado, f.rectificado, f.con_factura, r.vendedora_id, r.peso
        FROM fac f
        JOIN conversion_reparto r ON r.conversion_id = f.conversion_id
       ${soloGestora}
    )`;

  const [{ rows: porGestora }, { rows: porProducto }] = await Promise.all([
    query(
      `${CTE}
       SELECT rep.vendedora_id AS user_id, u.nombre,
              COALESCE(SUM(rep.facturado * rep.peso), 0)::numeric AS facturado,
              COALESCE(SUM(rep.peso) FILTER (WHERE rep.con_factura), 0)::float8 AS ventas
         FROM rep
         LEFT JOIN users u ON u.id = rep.vendedora_id
        GROUP BY rep.vendedora_id, u.nombre
        ORDER BY facturado DESC, u.nombre`,
      params
    ),
    query(
      `${CTE}
       SELECT c.producto_contratado_id AS product_id,
              ${PRODUCTO} AS producto,
              ${SIN_ASIGNAR} AS sin_asignar,
              -- Lo facturado SIN los abonos; los abonos, en su columna (#534).
              COALESCE(SUM((rep.facturado - rep.rectificado) * rep.peso), 0)::numeric AS facturado,
              COALESCE(SUM(rep.rectificado * rep.peso), 0)::numeric AS rectificado,
              COALESCE(SUM(rep.peso) FILTER (WHERE rep.rectificado <> 0), 0)::float8 AS ventas_rectificadas,
              COALESCE(SUM(rep.peso) FILTER (WHERE rep.con_factura), 0)::float8 AS ventas
         FROM rep
         JOIN conversions c ON c.id = rep.conversion_id
         LEFT JOIN products p ON p.id = c.producto_contratado_id
        GROUP BY c.producto_contratado_id, ${PRODUCTO}, ${SIN_ASIGNAR}, p.nombre
        ORDER BY facturado DESC, ventas DESC`,
      params
    ),
  ]);

  const cent = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const suma = (filas) => filas.reduce((s, f) => ({
    facturado: s.facturado + Number(f.facturado || 0),
    ventas: s.ventas + Number(f.ventas || 0),
  }), { facturado: 0, ventas: 0 });
  // El reparto deja pesos como 0,5: con dos decimales basta, igual que el dinero.
  const fila = (f) => ({ facturado: cent(f.facturado), ventas: cent(f.ventas) });

  const gestoras = porGestora.filter((f) => f.user_id != null);
  // Un producto que este periodo solo tiene un abono no es un producto
  // vendido: su abono sale en «Rectificativas» y la lista no lo enseña a 0 €.
  const productos = porProducto.filter((f) => !f.sin_asignar
    && (Number(f.facturado || 0) !== 0 || Number(f.ventas || 0) > 0));
  const conAbono = porProducto.filter((f) => Number(f.rectificado || 0) !== 0);

  return {
    desde: from, hasta: to,
    total: fila(suma(porGestora)),
    gestoras: gestoras.map((f) => ({ user_id: f.user_id, nombre: f.nombre, ...fila(f) })),
    sin_gestora: fila(suma(porGestora.filter((f) => f.user_id == null))),
    productos: productos.map((f) => ({ product_id: f.product_id, producto: f.producto, ...fila(f) })),
    sin_producto: fila(suma(porProducto.filter((f) => f.sin_asignar))),
    // Los abonos del periodo (negativos), fuera de cada producto (#534).
    rectificativas: {
      facturado: cent(conAbono.reduce((x, f) => x + Number(f.rectificado || 0), 0)),
      ventas: cent(conAbono.reduce((x, f) => x + Number(f.ventas_rectificadas || 0), 0)),
      productos: conAbono
        .map((f) => ({ product_id: f.product_id, producto: f.producto, facturado: cent(f.rectificado) }))
        .sort((a, b) => a.facturado - b.facturado),
    },
  };
}

// ---------------------------------------------------------------------------
// Vistas agregadas de Ventas (Finanzas). Las tres comparten el mismo criterio
// de vendedora: el reparto de la venta (`conversion_reparto`), que para una
// venta entera es la de la venta si la tiene, si no la gestora del lead.
// ---------------------------------------------------------------------------
// La persona del filtro puede ser una o una lista (el equipo de una
// administradora, 09/11/2026): todas las comparaciones van con `= ANY(...)`.
const idsDe = (v) => [].concat(v).map(Number);

// Una venta atendida entre dos es de las DOS, y a cada una le cuenta su parte.
// Por eso, con una gestora elegida, el filtro y el importe salen del reparto
// (una fila por venta y gestora, con su peso), igual en todas las tarjetas.
// Hasta el 26/11 «Evolución», «De qué se compone» y «Por asesora» miraban una
// sola persona por venta, `COALESCE(vendedora_id, responsable_id)`: con «Solo
// compartidas», a la gestora que no figuraba como vendedora le salía 0 € y a
// la otra la venta entera, mientras «Cursos vendidos» daba la mitad (QA de
// CRM#1182 y CRM-ISEIE#820).
//
// `ph` es el parámetro con la lista de gestoras (una, o las de un equipo).


// Quita tildes en SQL. Se usa en la busqueda para que "Barbara" encuentre a "Barbara".
const SIN_TILDES = (expr) =>
  `translate(${expr}, 'áàäâãéèëêíìïîóòöôõúùüûñÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑçÇ',
                      'aaaaaeeeeiiiiooooouuuunAAAAAEEEEIIIIOOOOOUUUUNcC')`;


// `sinCobro = true` da lo contrario de la segunda regla: las ventas del mismo
// filtro que aún NO tienen ningún cobro. Es la cifra que va al lado de las
// tarjetas como «sin cobro (en proformas)» (#225).
function filtrosVentas({ projectId, projectIds = null, from, to, responsableId, search, paisEntrada = null, compartidas = null }, startIdx = 1, { sinCobro = false, todas = false } = {}) {
  const cond = [];
  const params = [];
  let idx = startIdx;
  // Un campus o la lista de los de quien pide (CRM#245): sin lista, como antes.
  const lista = comoLista(projectId, projectIds);
  if (lista) { cond.push(`cv.project_id = ANY($${idx++}::int[])`); params.push(lista); }
  // País de entrada del prospecto de la venta (#221).
  if (paisEntrada) { cond.push(`${sqlPaisDeLaVenta('cv')} = $${idx++}`); params.push(paisEntrada); }
  if (from) { cond.push(`cv.fecha_conversion >= $${idx++}`); params.push(from); }
  if (to) { cond.push(`cv.fecha_conversion <= $${idx++}`); params.push(to); }
  // Por gestora, mirando el reparto y no una sola vendedora.
  //
  // Antes era `COALESCE(cv.vendedora_id, l.responsable_id) = $n`, o sea UNA
  // persona por venta: la venta atendida entre dos solo le salia a la dueña del
  // lead. La otra veia su contador en 4,5 —eso si sale del reparto— y en la
  // lista solo cuatro. Daniela, 21/09.
  if (responsableId) {
    cond.push(esDeLaGestora('cv', `$${idx++}`));
    params.push(idsDe(responsableId));
  }
  // Recortado, igual que en leads: un espacio pegado al nombre vaciaba la lista.
  const termino = typeof search === 'string' ? search.trim() : '';
  if (termino) {
    // Busqueda insensible a tildes sin depender de la extension unaccent,
    // que esta en un CRM pero no en el otro.
    cond.push(`(${SIN_TILDES('l.nombre')} ILIKE ${SIN_TILDES('$' + idx)}
                OR l.email ILIKE $${idx}
                OR ${SIN_TILDES('cv.producto_contratado')} ILIKE ${SIN_TILDES('$' + idx)}
                ${idDeFicha(termino) ? `OR cv.lead_id = ${idDeFicha(termino)}` : ''})`);
    params.push(`%${termino}%`); idx++;
  }
  // Solo compartidas o solo enteras (#163). La parte de cada gestora la sigue
  // poniendo `pesoDe`: una compartida le cuenta la mitad, con filtro o sin él.
  const deCompartidas = condicionDeCompartidas(compartidas, 'cv');
  if (deCompartidas) cond.push(deCompartidas);
  // Las dos reglas que definen que es una venta, iguales que en los informes:
  // una ficha marcada como mensualidad no es una venta nueva, y una venta sin
  // ningun cobro es una proforma que el cliente no llego a pagar.
  cond.push('NOT cv.es_mensualidad');
        // #901: el resumen de Ventas quiere las mismas cifras que Reportes, que no
      // filtra por si hay cobro o no. `todas` deja pasar cualquier venta, tenga o
      // no algún pago; solo lo usa getResumenVentas.

   if (!todas) cond.push(`${sinCobro ? 'NOT ' : ''}EXISTS (SELECT 1 FROM conversion_payments cpx WHERE cpx.conversion_id = cv.id)`);
  return { where: 'WHERE ' + cond.join(' AND '), params, idx };
}

// Lo cobrado de una venta, sumando sus apuntes. NO se usa cv.importe_pagado:
// ese campo declara 213.680 EUR de mas en ISEIE y hacia que la pantalla
// enseñara un cobrado que los cobros no respaldan.
// La parte que le toca a UNA gestora.
//
// Mirando lo de una sola, la venta atendida entre dos no es suya entera: es
// mitad y mitad. Sin esto su lista enseñaba los 245 EUR completos mientras su
// contador contaba media venta, y los numeros no cuadraban entre si.
// Sin gestora (la vista de todo) el peso es 1: la venta es una para la casa.
//
// Devuelve una lista de parámetros NUEVA —la del filtro más la gestora— y no
// toca la que recibe. Hasta el 22/10/2026 hacía `params.push()` sobre la del
// filtro, y getResumenVentas reutilizaba esa misma lista en la consulta de las
// cuotas, que no lleva PESO: al filtrar Ventas por gestora le mandaba 5
// parámetros a una consulta que usa 4, y Postgres contestaba con un 500
// («bind message supplies 5 parameters, but prepared statement requires 4»).
// En producción de ISEIE, 13 veces ese mismo día. Ahora cada consulta pasa la
// lista que de verdad usa: la del filtro, o la que devuelve esta función.
function pesoDe(responsableId, params, idx) {
  if (!responsableId) return { PESO: '1', params: [...params], idx };
  return {
    PESO: pesoDeLaGestora('cv', `$${idx}`),
    params: [...params, idsDe(responsableId)],
    idx: idx + 1,
  };
}

const COBRADO_REAL = `(SELECT COALESCE(SUM(cp.importe), 0)
                         FROM conversion_payments cp WHERE cp.conversion_id = cv.id)`;

/*
  VENTAS SIN COBRO (EN PROFORMAS). #225, Diego 10/10: «las ventas sin ningún
  cobro se enseñan aparte, como "ventas sin cobro (en proformas)": salen de
  las proformas sin cobrar, y cuando se cobran pasan a contar como venta».

  Mismo filtro que las tarjetas —periodo, campus, gestora, búsqueda, sin
  mensualidades— con la regla del cobro dada la vuelta. Así las tres cifras
  de la pantalla se explican solas:

      tarjetas (con cobro)  +  sin cobro  =  lo que dice Claude (MCP)

  En ISEIE, septiembre: 54 · 37.050 € + 2 · 3.675 € (#676 y #675) = 56 · 40.725 €.

  Se cuentan las VENTAS, no las facturas proforma: una venta sin cobro puede
  no tener aún su proforma emitida, y si se contaran las proformas la suma de
  arriba dejaría de cuadrar. `con_proforma` dice cuántas ya la tienen.
*/
async function ventasSinCobro(filtros = {}) {
  const { where, params: delFiltro, idx } = filtrosVentas(filtros, 1, { sinCobro: true });
  const { PESO, params } = pesoDe(filtros.responsableId, delFiltro, idx);
  const { rows: [s] } = await query(
    `SELECT COUNT(*)::int AS ventas,
            ROUND(COALESCE(SUM(cv.importe_total * ${PESO}), 0), 2) AS importe,
            COUNT(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM invoices i
               WHERE i.conversion_id = cv.id AND i.tipo = 'proforma'
                 AND i.estado <> 'cancelada'))::int AS con_proforma
       FROM conversions cv
       LEFT JOIN leads l ON l.id = cv.lead_id
       ${where}`,
    params
  );
  return { ventas: s.ventas, importe: Number(s.importe), con_proforma: s.con_proforma };
}

// Resumen consolidado que acompana a la vista general de Ventas.
export async function getResumenVentas(filtros = {}) {
  const { where, params, idx } = filtrosVentas(filtros, 1, { todas: true });
  const { PESO, params: conPeso } = pesoDe(filtros.responsableId, params, idx);
  const { rows } = await query(
    `SELECT COUNT(*)::int AS ventas,
            COUNT(DISTINCT cv.lead_id)::int AS clientes,
            ROUND(COALESCE(SUM(cv.importe_total * ${PESO}), 0), 2) AS importe,
            ROUND(COALESCE(SUM(${COBRADO_REAL} * ${PESO}), 0), 2) AS cobrado,
            -- Venta a venta y sin bajar de 0 (#692): una venta cobrada de más
            -- restaba de lo que deben las demás y el total salía NEGATIVO
            -- (−12.395 € en /testeo de MultiCRM). Lo cobrado de más, aparte.
            ROUND(COALESCE(SUM(GREATEST(cv.importe_total - ${COBRADO_REAL}, 0) * ${PESO}), 0), 2) AS pendiente,
            ROUND(COALESCE(SUM(GREATEST(${COBRADO_REAL} - cv.importe_total, 0) * ${PESO}), 0), 2) AS cobrado_de_mas,
            COUNT(*) FILTER (WHERE ${COBRADO_REAL} > cv.importe_total + 0.005)::int AS ventas_cobradas_de_mas,
            COUNT(*) FILTER (WHERE ${COBRADO_REAL} >= cv.importe_total)::int AS liquidadas,
            COUNT(*) FILTER (WHERE ${COBRADO_REAL} <  cv.importe_total)::int AS con_saldo,
            ROUND(COALESCE(AVG(cv.importe_total * ${PESO}), 0), 2) AS ticket_medio
       FROM conversions cv
       LEFT JOIN leads l ON l.id = cv.lead_id
       ${where}`,
    conPeso
  );
  const r = rows[0];

  // Las asesoras, por el reparto: dos compartidas entre dos gestoras son dos
  // asesoras, no solo la que figura como vendedora. Con una gestora elegida,
  // solo ella (o las de su equipo), no también con quien compartió.
  const { rows: [deAsesoras] } = await query(
    `SELECT COUNT(DISTINCT rp.vendedora_id)::int AS asesoras
       FROM conversions cv
       LEFT JOIN leads l ON l.id = cv.lead_id
       JOIN conversion_reparto rp ON rp.conversion_id = cv.id
       ${where}
       ${filtros.responsableId ? `AND rp.vendedora_id = ANY($${idx}::int[])` : ''}`,
    conPeso
  );

  // Cuotas: cuantas ventas van fraccionadas y como va el cobro de ese plan.
  // Sin PESO, así que van los parámetros del filtro y no `conPeso`: el de
  // la gestora sobraría y Postgres rechaza la consulta entera (22/10/2026).
  const { rows: cuotas } = await query(
    `SELECT COUNT(DISTINCT ci.conversion_id)::int AS ventas_con_plan,
            COUNT(*)::int AS cuotas,
            COUNT(*) FILTER (WHERE ci.fecha_cobro IS NOT NULL)::int AS cuotas_cobradas,
            COUNT(*) FILTER (WHERE ci.fecha_cobro IS NULL)::int AS cuotas_pendientes,
            COUNT(*) FILTER (WHERE ci.fecha_cobro IS NULL AND ci.fecha_vencimiento < CURRENT_DATE)::int AS cuotas_vencidas,
            COALESCE(SUM(ci.importe_previsto) FILTER (WHERE ci.fecha_cobro IS NULL), 0) AS importe_pendiente,
            COALESCE(SUM(ci.importe_previsto) FILTER (WHERE ci.fecha_cobro IS NULL AND ci.fecha_vencimiento < CURRENT_DATE), 0) AS importe_vencido
       FROM conversion_installments ci
       JOIN conversions cv ON cv.id = ci.conversion_id
       LEFT JOIN leads l ON l.id = cv.lead_id
       ${where}`,
    params
  );

  const sinCobro = await ventasSinCobro(filtros);

  return {
    ventas: r.ventas,
    clientes: r.clientes,
    asesoras: deAsesoras.asesoras,
    importe: Number(r.importe),
    cobrado: Number(r.cobrado),
           //#901: ya están sumadas en las cifras de arriba, igual que en Reportes.
    // Esto es solo el desglose: cuántas de esas ventas (y cuánto) siguen sin
    // ningún cobro todavía (proformas).
    sin_cobro: sinCobro,
    pendiente: Number(r.pendiente),
    // Lo que se cobró por encima del importe de la venta (#692): duplicados,
    // un total mal puesto o un cargo de más. Se enseña aparte para revisarlo.
    cobrado_de_mas: { ventas: r.ventas_cobradas_de_mas, importe: Number(r.cobrado_de_mas) },
    liquidadas: r.liquidadas,
    con_saldo: r.con_saldo,
    ticket_medio: Number(r.ticket_medio),
    cuotas: {
      ventas_con_plan: cuotas[0].ventas_con_plan,
      total: cuotas[0].cuotas,
      cobradas: cuotas[0].cuotas_cobradas,
      pendientes: cuotas[0].cuotas_pendientes,
      vencidas: cuotas[0].cuotas_vencidas,
      importe_pendiente: Number(cuotas[0].importe_pendiente),
      importe_vencido: Number(cuotas[0].importe_vencido),
    },
  };
}

/*
  LAS VENTAS QUE NO DICEN DE QUE FORMACION SON (#41).

  321 ventas cobradas sin curso del catalogo detras --272 en ISEIE y 49 aqui--.
  La consecuencia no es estetica: sin formacion no se sabe de quien es la
  comision y NINGUN PROFESOR COBRA por ellas. En los informes salen bajo
  «servicio academico», que es el texto que traia el pago.

  Esto hace las dos primeras subfases: sacar la lista con lo que se sepa de
  cada una, y proponer el cruce de las que se puedan por el nombre.

  LO QUE NO HACE: atarlas solo. La sugerencia se propone y la confirma una
  persona. Atar un cobro a la formacion equivocada es peor que dejarlo sin
  atar --lo segundo se ve en un aviso; lo primero se paga a quien no era--, y
  ese aviso ya esta escrito en `scripts/venta-177-sin-formacion.sql`.
*/
export async function ventasSinFormacion({ projectId, projectIds = null, from = null, to = null, responsableId = null } = {}) {
  const params = [];
  const cond = [];
  const lista = comoLista(projectId, projectIds);
  if (lista) { params.push(lista); cond.push(`c.project_id = ANY($${params.length}::int[])`); }
  else cond.push(SIN_PRUEBAS('c.project_id'));
  cond.push('c.producto_contratado_id IS NULL');
  // Una venta sin cobrar no es de nadie todavia: la comision nace del cobro.
  cond.push('EXISTS (SELECT 1 FROM conversion_payments cp WHERE cp.conversion_id = c.id)');
  if (from) { params.push(from); cond.push(`c.fecha_conversion >= $${params.length}::date`); }
  if (to) { params.push(to); cond.push(`c.fecha_conversion <= $${params.length}::date`); }
  // De una gestora o de un equipo comercial (09/11/2026): por el reparto.
  if (responsableId) {
    params.push([].concat(responsableId).map(Number));
    cond.push(esDeLaGestora('c', `$${params.length}`));
  }

  const { rows } = await query(
    `SELECT c.id,
            c.fecha_conversion,
            c.importe_total,
            ${NOMBRE_LIMPIO} AS texto,
            l.nombre AS alumno,
            l.email  AS alumno_email,
            (SELECT COALESCE(SUM(cp.importe), 0) FROM conversion_payments cp
              WHERE cp.conversion_id = c.id) AS cobrado,
            /*
              EL CRUCE, con la MISMA regla que usa el alta: mismo nombre sin
              tildes y sin mayusculas, y SOLO si hay uno. Con dos candidatos no
              se propone nada — adivinar cual de los dos es exactamente lo que
              no puede hacer una maquina aqui.
            */
            -- CASE WHEN COUNT(*) = 1 THEN MIN(...): devuelve el candidato
            -- SOLO si es unico. Con dos, null. (Un COUNT(*) OVER () dentro de
            -- un HAVING no lo admite Postgres, y sin acento grave porque esto
            -- vive dentro de una plantilla de JS.)
            (SELECT CASE WHEN COUNT(*) = 1 THEN MIN(pr.id) END FROM products pr
              WHERE pr.project_id = c.project_id AND pr.active
                AND LOWER(TRANSLATE(pr.nombre, 'áéíóúÁÉÍÓÚñÑ', 'aeiouAEIOUnN'))
                  = LOWER(TRANSLATE(${NOMBRE_LIMPIO}, 'áéíóúÁÉÍÓÚñÑ', 'aeiouAEIOUnN'))
            ) AS sugerencia_id,
            (SELECT CASE WHEN COUNT(*) = 1 THEN MIN(pr.nombre) END FROM products pr
              WHERE pr.project_id = c.project_id AND pr.active
                AND LOWER(TRANSLATE(pr.nombre, 'áéíóúÁÉÍÓÚñÑ', 'aeiouAEIOUnN'))
                  = LOWER(TRANSLATE(${NOMBRE_LIMPIO}, 'áéíóúÁÉÍÓÚñÑ', 'aeiouAEIOUnN'))
            ) AS sugerencia_nombre
       FROM conversions c
       LEFT JOIN leads l ON l.id = c.lead_id
      WHERE ${cond.join(' AND ')}
      ORDER BY c.fecha_conversion DESC, c.id DESC`,
    params
  );

  const filas = rows.map((r) => ({
    id: r.id,
    fecha: r.fecha_conversion,
    alumno: r.alumno,
    alumnoEmail: r.alumno_email,
    texto: r.texto,
    importe: Number(r.importe_total),
    cobrado: Number(r.cobrado),
    sugerencia: r.sugerencia_id ? { id: r.sugerencia_id, nombre: r.sugerencia_nombre } : null,
  }));

  return {
    filas,
    total: filas.length,
    conSugerencia: filas.filter((f) => f.sugerencia).length,
    // Sin texto no hay nada que cruzar: esas son las que hay que mirar a mano.
    sinTexto: filas.filter((f) => !f.texto).length,
    // Lo VENDIDO y lo COBRADO, por separado. La pantalla habla de ventas cobradas
    // y la comision nace del cobro, asi que la tarjeta suma `cobrado`: sumar el
    // total de la venta y rotularlo «cobrados» enseñaba 4.200 € arriba y 2.800 €
    // en la fila de esa misma venta.
    importe: Number(filas.reduce((s, f) => s + f.importe, 0).toFixed(2)),
    cobrado: Number(filas.reduce((s, f) => s + f.cobrado, 0).toFixed(2)),
  };
}

// Ventas agrupadas por asesora.
//
// Una fila por gestora del REPARTO, no por vendedora de la venta: la venta a
// medias sale en las dos, cada una con su parte (`rp.peso`). Antes se agrupaba
// por `COALESCE(vendedora_id, responsable_id)` y, con «Solo compartidas», la
// que figuraba como vendedora se llevaba la venta entera y la otra no salía.
// «Ventas» también por su parte, como el ranking de Reportes: la de las dos es
// media para cada una, y la tabla suma lo mismo que el resumen de arriba.
// Con una gestora elegida, solo su fila (o las de su equipo).
export async function getVentasPorAsesora(filtros = {}) {
  const { where, params, idx } = filtrosVentas(filtros, 1, { todas: true });
  const deLaGestora = filtros.responsableId ? `AND rp.vendedora_id = ANY($${idx}::int[])` : '';
  const { rows } = await query(
    `SELECT rp.vendedora_id AS user_id,
            COALESCE(u.nombre, '— sin asignar —') AS nombre,
            u.email, u.role,
            ROUND(SUM(rp.peso), 2)::float8 AS ventas,
            COUNT(DISTINCT cv.lead_id)::int AS clientes,
            ROUND(COALESCE(SUM(cv.importe_total * rp.peso), 0), 2) AS importe,
            -- De los pagos, como el resumen de arriba (#692).
            ROUND(COALESCE(SUM(${COBRADO_REAL} * rp.peso), 0), 2) AS cobrado,
            ROUND(COALESCE(SUM(GREATEST(cv.importe_total - ${COBRADO_REAL}, 0) * rp.peso), 0), 2) AS pendiente,
            ROUND(COALESCE(AVG(cv.importe_total * rp.peso), 0), 2) AS ticket_medio,
            MAX(cv.fecha_conversion) AS ultima_venta
       FROM conversions cv
       LEFT JOIN leads l ON l.id = cv.lead_id
       JOIN conversion_reparto rp ON rp.conversion_id = cv.id
       LEFT JOIN users u ON u.id = rp.vendedora_id
       ${where}
       ${deLaGestora}
      GROUP BY 1, u.nombre, u.email, u.role
      ORDER BY importe DESC`,
    filtros.responsableId ? [...params, idsDe(filtros.responsableId)] : params
  );
  return rows.map((r) => ({
    ...r,
    importe: Number(r.importe),
    cobrado: Number(r.cobrado),
    pendiente: Number(r.pendiente),
    ticket_medio: Number(r.ticket_medio),
  }));
}

// Ventas agrupadas por cliente. Paginado: hay muchos mas clientes que asesoras.
export async function getVentasPorCliente(filtros = {}) {
  const page = Math.max(1, parseInt(filtros.page) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filtros.limit) || 50));
  const { where, params: delFiltro, idx: idx0 } = filtrosVentas(filtros, 1, { todas: true });
  const { PESO, params, idx } = pesoDe(filtros.responsableId, delFiltro, idx0);

  // Las ventas del filtro se aislan en una CTE para poder contar sus cuotas
  // por cliente sin meter agregados dentro de subconsultas.
  const CTE = `WITH v AS (
      SELECT cv.id, cv.lead_id, ROUND(cv.importe_total * ${PESO}, 2) AS importe_total,
             cv.fecha_conversion,
             ROUND(${COBRADO_REAL} * ${PESO}, 2) AS importe_pagado,
             l.nombre AS cliente, l.email, l.telefono,
             -- Atendida entre dos: se enseñan las dos, no una.
             EXISTS (SELECT 1 FROM conversion_vendedoras xv
                      WHERE xv.conversion_id = cv.id) AS compartida,
             COALESCE(
               (SELECT string_agg(u2.nombre, ' + ' ORDER BY u2.nombre)
                  FROM conversion_vendedoras xv JOIN users u2 ON u2.id = xv.user_id
                 WHERE xv.conversion_id = cv.id),
               u.nombre) AS asesora
        FROM conversions cv
        LEFT JOIN leads l ON l.id = cv.lead_id
        LEFT JOIN users u ON u.id = COALESCE(cv.vendedora_id, l.responsable_id)
        ${where}
    ),
    cu AS (
      SELECT v.lead_id,
             COUNT(*) FILTER (WHERE ci.fecha_cobro IS NULL)::int AS cuotas_pendientes,
             COUNT(*) FILTER (WHERE ci.fecha_cobro IS NULL AND ci.fecha_vencimiento < CURRENT_DATE)::int AS cuotas_vencidas,
             COALESCE(SUM(ci.importe_previsto) FILTER (WHERE ci.fecha_cobro IS NULL), 0) AS cuotas_importe_pendiente
        FROM conversion_installments ci
        JOIN v ON v.id = ci.conversion_id
       GROUP BY v.lead_id
    )`;

  const { rows: countRows } = await query(
    `${CTE} SELECT COUNT(DISTINCT v.lead_id)::int AS total FROM v`,
    params
  );
  const { rows } = await query(
    `${CTE}
     SELECT v.lead_id,
            MAX(v.cliente) AS cliente,
            MAX(v.email) AS email,
            MAX(v.telefono) AS telefono,
            COUNT(*)::int AS ventas,
            COALESCE(SUM(v.importe_total), 0) AS importe,
            COALESCE(SUM(v.importe_pagado), 0) AS cobrado,
            COALESCE(SUM(GREATEST(v.importe_total - v.importe_pagado, 0)), 0) AS pendiente,
            MIN(v.fecha_conversion) AS primera_venta,
            MAX(v.fecha_conversion) AS ultima_venta,
            COALESCE(MAX(cu.cuotas_pendientes), 0) AS cuotas_pendientes,
            COALESCE(MAX(cu.cuotas_vencidas), 0) AS cuotas_vencidas,
            COALESCE(MAX(cu.cuotas_importe_pendiente), 0) AS cuotas_importe_pendiente,
            BOOL_OR(v.compartida) AS compartida,
            STRING_AGG(DISTINCT v.asesora, ', ') AS asesoras
       FROM v
       LEFT JOIN cu ON cu.lead_id = v.lead_id
      GROUP BY v.lead_id
      ORDER BY importe DESC
      LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, limit, (page - 1) * limit]
  );
  return {
    clientes: rows.map((r) => ({
      ...r,
      importe: Number(r.importe),
      cobrado: Number(r.cobrado),
      pendiente: Number(r.pendiente),
      cuotas_importe_pendiente: Number(r.cuotas_importe_pendiente),
    })),
    total: countRows[0].total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(countRows[0].total / limit)),
  };
}

// ── Desglose de lo vendido ────────────────────────────────────────────────
// Dos repartos del mismo periodo: por tipo de formacion (que se vende) y por
// tipo de cobro (matricula o cuota). Comparten el mismo filtro de fechas que
// el resto de la pantalla de Ventas.
const TIPO_FORMACION = `CASE
    WHEN c.producto_contratado IS NULL OR BTRIM(c.producto_contratado) = '' THEN 'Sin programa'
    WHEN c.producto_contratado ILIKE '%servicio%'                          THEN 'Servicio académico'
    WHEN c.producto_contratado ILIKE '%pendiente%'                         THEN 'Pendiente de registrar'
    WHEN c.producto_contratado ILIKE '%master%'
      OR c.producto_contratado ILIKE '%máster%'
      OR c.producto_contratado ILIKE '%maestr%'                            THEN 'Máster'
    WHEN c.producto_contratado ILIKE '%diplomado%'                         THEN 'Diplomado'
    WHEN c.producto_contratado ILIKE '%curso%'                             THEN 'Curso'
    ELSE 'Otros' END`;

// Un cobro es MATRICULA si es el que abre la venta; el resto son cuotas del
// plan. Es la misma regla que usan los informes, para que no digan cosas
// distintas.
const ES_MATRICULA = `(NOT c.es_mensualidad AND NOT EXISTS (
    SELECT 1 FROM conversion_payments p0
     WHERE p0.conversion_id = cp.conversion_id
       AND (p0.fecha < cp.fecha OR (p0.fecha = cp.fecha AND p0.id < cp.id))))`;

export async function getDesglose({ projectId = null, projectIds = null, from = null, to = null, responsableId = null, paisEntrada = null, compartidas = null } = {}) {
  // Solo compartidas o solo enteras (#186): las ventas y sus cobros.
  const reparto = condicionDeCompartidas(compartidas, 'c');
  // Con una gestora, su parte de cada venta y de cada cobro (el reparto).
  let pesoV = '1';
  let pesoC = '1';
  const lista = comoLista(projectId, projectIds);
  const pv = [];
  const wv = [];
  if (lista) { pv.push(lista); wv.push(`c.project_id = ANY($${pv.length}::int[])`); }
  if (paisEntrada) { pv.push(paisEntrada); wv.push(`${sqlPaisDeLaVenta('c')} = $${pv.length}`); }
  if (reparto) wv.push(reparto);
  if (responsableId) {
    pv.push(idsDe(responsableId));
    wv.push(esDeLaGestora('c', `$${pv.length}`));
    pesoV = pesoDeLaGestora('c', `$${pv.length}`);
  }
  if (from) { pv.push(from); wv.push(`c.fecha_conversion >= $${pv.length}::date`); }
  if (to) { pv.push(to); wv.push(`c.fecha_conversion <= $${pv.length}::date`); }
  wv.push('NOT c.es_mensualidad');
  // Gemela de CRM#901: cuenta igual que el resumen y que Reportes, ventas
  // sin ningun cobro todavia incluidas (revision de Diego, 21/11).

  const { rows: porFormacion } = await query(
    `SELECT ${TIPO_FORMACION} AS tipo,
            COUNT(*)::int AS ventas,
            ROUND(COALESCE(SUM(c.importe_total * ${pesoV}), 0), 2)::float8 AS importe
       FROM conversions c
      WHERE ${wv.join(' AND ')}
      GROUP BY 1 ORDER BY 3 DESC`, pv);

  const pc = [];
  const wc = [];
  if (lista) { pc.push(lista); wc.push(`c.project_id = ANY($${pc.length}::int[])`); }
  if (paisEntrada) { pc.push(paisEntrada); wc.push(`${sqlPaisDeLaVenta('c')} = $${pc.length}`); }
  if (reparto) wc.push(reparto);
  if (responsableId) {
    pc.push(idsDe(responsableId));
    wc.push(esDeLaGestora('c', `$${pc.length}`));
    pesoC = pesoDeLaGestora('c', `$${pc.length}`);
  }
  if (from) { pc.push(from); wc.push(`cp.fecha >= $${pc.length}::date`); }
  if (to) { pc.push(to); wc.push(`cp.fecha <= $${pc.length}::date`); }

  const { rows: porCobro } = await query(
    `SELECT CASE WHEN ${ES_MATRICULA} THEN 'Matrícula / primer pago' ELSE 'Cuota del plan' END AS tipo,
            COUNT(*)::int AS cobros,
            ROUND(COALESCE(SUM(cp.importe * ${pesoC}), 0), 2)::float8 AS importe
       FROM conversion_payments cp
       JOIN conversions c ON c.id = cp.conversion_id
      ${wc.length ? 'WHERE ' + wc.join(' AND ') : ''}
      GROUP BY 1 ORDER BY 3 DESC`, pc);

  const totalVentas = porFormacion.reduce((a, r) => a + r.ventas, 0);
  const totalVendido = porFormacion.reduce((a, r) => a + r.importe, 0);
  const totalCobrado = porCobro.reduce((a, r) => a + r.importe, 0);

  return {
    porFormacion,
    porCobro,
    totales: {
      ventas: totalVentas,
      vendido: Math.round(totalVendido * 100) / 100,
      cobrado: Math.round(totalCobrado * 100) / 100,
      ticket: totalVentas ? Math.round((totalVendido / totalVentas) * 100) / 100 : 0,
    },
  };
}

// ── Serie de ventas, con comparación e historial ──────────────────────────
//
// Responde «cuánto y cuándo», y sobre todo «mejor o peor que antes». Devuelve
// tres cosas del mismo tiro:
//   · serie      — el periodo elegido, por dia o por mes segun su tamaño
//   · anterior   — el periodo justo anterior del MISMO tamaño, para comparar
//   · meses      — el historial mes a mes desde que hay datos
//
// La zona horaria es la de la aplicacion, igual que en los informes: sin esto
// un lead de las 22:50 cae en un dia distinto segun quien pregunte.
const TZ_VENTAS = process.env.APP_TIMEZONE || 'Europe/Madrid';
const ENTRADA_LEAD = `(COALESCE(l.fecha_solicitud, l.created_at) AT TIME ZONE '${TZ_VENTAS}')`;

function diasEntre(from, to) {
  return Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1);
}

function restarDias(fecha, dias) {
  const d = new Date(fecha);
  d.setDate(d.getDate() - dias);
  return d.toISOString().slice(0, 10);
}

// Un tramo: ventas, dinero y leads agrupados por dia o por mes.
async function tramo({ projectId, projectIds = null, from, to, responsableId, porMes, paisEntrada = null, compartidas = null }) {
  // Solo compartidas o solo enteras (#186): las ventas y sus cobros. Los leads
  // no son ventas, y siguen todos.
  const reparto = condicionDeCompartidas(compartidas, 'c');
  // Con una gestora, su parte de cada venta y de cada cobro (el reparto).
  let pesoV = '1';
  let pesoC = '1';
  const lista = comoLista(projectId, projectIds);
  const corte = porMes ? "to_char(date_trunc('month', %s), 'YYYY-MM')"
    : "to_char(%s, 'YYYY-MM-DD')";

  const pv = [];
  // Gemela de CRM#901: cuenta igual que el resumen y que Reportes, ventas
  // sin ningun cobro todavia incluidas (revision de Diego, 21/11).
  const wv = ['NOT c.es_mensualidad'];
  if (lista) { pv.push(lista); wv.push(`c.project_id = ANY($${pv.length}::int[])`); }
  if (paisEntrada) { pv.push(paisEntrada); wv.push(`${sqlPaisDeLaVenta('c')} = $${pv.length}`); }
  if (reparto) wv.push(reparto);
  if (responsableId) {
    pv.push(idsDe(responsableId));
    wv.push(esDeLaGestora('c', `$${pv.length}`));
    pesoV = pesoDeLaGestora('c', `$${pv.length}`);
  }
  pv.push(from); const iFrom = pv.length;
  pv.push(to); const iTo = pv.length;

  const { rows: ventas } = await query(
    `SELECT ${corte.replace('%s', 'c.fecha_conversion')} AS punto,
            COUNT(*)::int AS ventas,
            ROUND(COALESCE(SUM(c.importe_total * ${pesoV}), 0), 2)::float8 AS vendido
       FROM conversions c
      WHERE ${wv.join(' AND ')}
        AND c.fecha_conversion >= $${iFrom}::date AND c.fecha_conversion <= $${iTo}::date
      GROUP BY 1 ORDER BY 1`, pv);

  const pc = [];
  const wc = [];
  if (lista) { pc.push(lista); wc.push(`c.project_id = ANY($${pc.length}::int[])`); }
  if (paisEntrada) { pc.push(paisEntrada); wc.push(`${sqlPaisDeLaVenta('c')} = $${pc.length}`); }
  if (reparto) wc.push(reparto);
  if (responsableId) {
    pc.push(idsDe(responsableId));
    wc.push(esDeLaGestora('c', `$${pc.length}`));
    pesoC = pesoDeLaGestora('c', `$${pc.length}`);
  }
  pc.push(from); const cFrom = pc.length;
  pc.push(to); const cTo = pc.length;
  const { rows: cobros } = await query(
    `SELECT ${corte.replace('%s', 'cp.fecha')} AS punto,
            ROUND(COALESCE(SUM(cp.importe * ${pesoC}), 0), 2)::float8 AS cobrado
       FROM conversion_payments cp
       JOIN conversions c ON c.id = cp.conversion_id
      WHERE ${wc.length ? wc.join(' AND ') + ' AND ' : ''}
            cp.fecha >= $${cFrom}::date AND cp.fecha <= $${cTo}::date
      GROUP BY 1 ORDER BY 1`, pc);

  const pl = [];
  const wl = ['l.deleted_at IS NULL'];
  if (lista) { pl.push(lista); wl.push(`l.project_id = ANY($${pl.length}::int[])`); }
  if (paisEntrada) { pl.push(paisEntrada); wl.push(`${sqlPaisDelLead('l')} = $${pl.length}`); }
  if (responsableId) { pl.push(idsDe(responsableId)); wl.push(`l.responsable_id = ANY($${pl.length}::int[])`); }
  pl.push(from); const lFrom = pl.length;
  pl.push(to); const lTo = pl.length;
  const { rows: leads } = await query(
    `SELECT ${corte.replace('%s', ENTRADA_LEAD)} AS punto, COUNT(*)::int AS leads
       FROM leads l
      WHERE ${wl.join(' AND ')}
        AND ${ENTRADA_LEAD}::date >= $${lFrom}::date
        AND ${ENTRADA_LEAD}::date <= $${lTo}::date
      GROUP BY 1 ORDER BY 1`, pl);

  const por = new Map();
  const meter = (fila, campo) => {
    const p = por.get(fila.punto) || { punto: fila.punto, ventas: 0, vendido: 0, cobrado: 0, leads: 0 };
    p[campo] = fila[campo];
    if (campo === 'ventas') { p.ventas = fila.ventas; p.vendido = fila.vendido; }
    por.set(fila.punto, p);
  };
  ventas.forEach((f) => meter(f, 'ventas'));
  cobros.forEach((f) => meter(f, 'cobrado'));
  leads.forEach((f) => meter(f, 'leads'));

  const serie = [...por.values()].sort((a, b) => a.punto.localeCompare(b.punto));
  const tot = serie.reduce((a, p) => ({
    ventas: a.ventas + p.ventas,
    vendido: a.vendido + p.vendido,
    cobrado: a.cobrado + p.cobrado,
    leads: a.leads + p.leads,
  }), { ventas: 0, vendido: 0, cobrado: 0, leads: 0 });

  // La MISMA definicion de tasa que los informes: ventas del periodo sobre
  // leads recibidos en el periodo. Si aqui se calculara de otra forma,
  // tendriamos dos numeros para lo mismo, que es lo que veniamos arreglando.
  const conTasa = serie.map((p) => ({
    ...p,
    vendido: Math.round(p.vendido * 100) / 100,
    cobrado: Math.round(p.cobrado * 100) / 100,
    tasa: p.leads ? Math.round((p.ventas * 10000) / p.leads) / 100 : 0,
  }));

  return {
    serie: conTasa,
    totales: {
      ventas: tot.ventas,
      vendido: Math.round(tot.vendido * 100) / 100,
      cobrado: Math.round(tot.cobrado * 100) / 100,
      leads: tot.leads,
      tasa: tot.leads ? Math.round((tot.ventas * 10000) / tot.leads) / 100 : 0,
    },
  };
}

export async function getSerieVentas({ projectId = null, projectIds = null, from = null, to = null, responsableId = null, paisEntrada = null, compartidas = null } = {}) {
  const hoy = new Date().toISOString().slice(0, 10);
  const desde = from || `${new Date().getFullYear()}-01-01`;
  const hasta = to || hoy;
  const dias = diasEntre(desde, hasta);
  // Hasta dos meses se ve por dias; a partir de ahi, por meses.
  const porMes = dias > 62;

  const actual = await tramo({ projectId, projectIds, from: desde, to: hasta, responsableId, porMes, paisEntrada, compartidas });

  // El periodo justo anterior, del mismo tamaño.
  const finAnterior = restarDias(desde, 1);
  const iniAnterior = restarDias(desde, dias);
  const previo = await tramo({ projectId, projectIds, from: iniAnterior, to: finAnterior, responsableId, porMes, paisEntrada, compartidas });

  // Y el historial completo mes a mes, desde que hay datos.
  const historial = await tramo({ projectId, projectIds, from: '2026-01-01', to: hoy, responsableId, porMes: true, paisEntrada, compartidas });

  const varia = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : (a ? 100 : 0));

  return {
    granularidad: porMes ? 'mes' : 'dia',
    rango: { from: desde, to: hasta },
    rangoAnterior: { from: iniAnterior, to: finAnterior },
    serie: actual.serie,
    anterior: previo.serie,
    meses: historial.serie,
    totales: actual.totales,
    totalesAnterior: previo.totales,
    variacion: {
      ventas: varia(actual.totales.ventas, previo.totales.ventas),
      vendido: varia(actual.totales.vendido, previo.totales.vendido),
      cobrado: varia(actual.totales.cobrado, previo.totales.cobrado),
      leads: varia(actual.totales.leads, previo.totales.leads),
      tasa: Math.round((actual.totales.tasa - previo.totales.tasa) * 100) / 100,
    },
  };
}
