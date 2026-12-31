import { idDeFicha } from '../../shared/utils/idDeFicha.js';
import { query, getClient } from '../../shared/config/db.js';
import { lineasDeLaFactura, lineasDeLaVentaEntera } from '../conversions/adicionales.js';
import { AppError } from '../../shared/utils/AppError.js';
import { issuerFiscalStatus } from '../../shared/utils/spanishTaxId.js';
import { motivoNifNoValido, nifEstrictoPara, NIF_ESTRICTO_DESDE, exigirNifEscrito } from '../../shared/utils/nifCliente.js';
import { resolveRegimenClave } from './fiscal-engine.js';
import { comoLista } from '../../shared/utils/ambito.js';
import { gestorasACargo } from '../../shared/utils/roles.js';
import { tieneAccesoFacturacion } from './invoices.alcance.js';
import { CLASE_FACTURA, SOSPECHA_DUPLICADA, NO_ES_ABONO_DE_PROFORMA } from './clase.sql.js';
import { recalcularCobrado } from '../conversions/cobrado.js';
import { esDeLaGestora } from '../conversions/parteDeGestora.js';
import { frenarSiPosibleDuplicada, vieneConfirmada, normalizarNif } from './posible-duplicada.js';
import { logger } from '../../shared/utils/logger.js';
import { hoyEnMadrid, anoEnMadrid, DIA_DE_HOY_SQL } from '../../shared/utils/diaDeMadrid.js';
// Los datos fiscales que dio el alumno (#452): la fuente de toda factura de su venta.
import { datosParaFacturar } from '../factura-automatica/factura-automatica.model.js';
// La pausa de la auditoria de facturacion (#765). Apagada, no hace nada.
import { exigirFacturacionActiva } from '../facturacion-auditoria/facturacion-auditoria.pausa.js';
// Lo emitido no se borra ni se cambia (CRM#793): se anula con su motivo.
import { esFacturaEmitida, exigirNoEmitida } from './invoices.inmutable.js';
// La fecha va en el orden del número dentro de la serie (CRM#764 / ISEIE#452, 24/11).
import { exigirFechaEnOrden, fechaParaNumeroNuevo, fechaQueCabe, margenDeFecha } from './fecha-en-orden.js';
import { phoneToCountryName } from '../../shared/utils/countryPrefix.js';
// Una proforma con número cuenta como facturado, igual que en Reportes y el
// Dashboard: una sola definición (CRM#1324 / CRM-ISEIE#938, 15/12).
import { FACTURA_QUE_CUENTA } from '../reports/report.model.js';

// Sociedad emisora de un proyecto (null si no tiene). Helper para numeración.
async function issuerOfProject(exec, projectId) {
  const { rows } = await exec(
    `SELECT sociedad_emisora_id AS id FROM projects WHERE id = $1`,
    [projectId]
  );
  return rows[0]?.id || null;
}

// Numeración correlativa atómica POR SOCIEDAD (spec REQ-NUM-01): todas las facturas
// de una misma sociedad comparten contador por serie+año, aunque sean de proyectos
// distintos. Si el proyecto no tiene sociedad (issuerId null) cae al contador por
// proyecto (legacy). Atómico dentro de la transacción vía FOR UPDATE / índice único.
/** Cuántos números se pueden dejar libres, como mucho, al elegir uno a mano. */
export const HUECO_MAXIMO = 20;

/**
 * Reservar un numero ELEGIDO A MANO (traída de MultiCRM, 30df5fd8).
 *
 * `updateDraft` ya la llamaba para cambiar el número de una factura numerada
 * (c3ac430, 18/09) pero aquí no existía: cambiar el número daba un 500
 * (ReferenceError). Lo cazó el linter de la CI.
 *
 * Diego, 14/09: «que se ponga con numero de factura y que salga el numero
 * siguiente disponible, pero que pueda poner ese u otro».
 *
 * Se comprueba dentro de la misma transaccion y con el mismo cerrojo que el
 * automatico: si no, dos personas eligiendo el mismo numero a la vez lo
 * cogerian las dos. Y si ya esta usado se dice CUAL lo tiene, que es lo que
 * hace falta para decidir --un numero repetido en una serie fiscal no es un
 * aviso, es un problema--.
 */
export async function reservarNumero(client, projectId, issuerId, ano, serie, numero) {
  const n = Number(numero);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError('El número de factura tiene que ser un entero mayor que cero', 400, 'BAD_NUMBER');
  }
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`invoice_serie:${ano}:${serie}`]);
  const { rows: [ocupado] } = await client.query(
    `SELECT codigo, cliente_nombre, total, fecha_emision::date::text AS fecha
       FROM invoices WHERE ano = $1 AND serie = $2 AND numero = $3 LIMIT 1`,
    [ano, serie, n]
  );
  // Sin saltos grandes (Diego, 19/11/2026: «tiene que seguir el número de las
  // facturas»). Un 27500 escrito por error dejó el contador de CEDIA ahí y la
  // siguiente iba a salir con ese número.
  //
  // Pero un salto CORTO sí (Diego, 14/12/2026): «es para abrir los huecos y poner
  // las que me faltan ahí». La última factura de la serie se adelanta unos
  // números para meter detrás las que faltan con su fecha. Hasta
  // HUECO_MAXIMO números libres; más que eso es un error de tecleo. Los huecos
  // que queden se ven en Facturas («Falta la 2026/0358 en la serie…»).
  const { rows: [tope] } = await client.query(
    `SELECT GREATEST(
              COALESCE((SELECT MAX(ultimo_numero) FROM invoice_sequences WHERE ano = $1 AND serie = $2), 0),
              COALESCE((SELECT MAX(numero) FROM invoices WHERE ano = $1 AND serie = $2 AND numero IS NOT NULL), 0)
            ) AS usado`,
    [ano, serie]);
  const siguiente = Number(tope?.usado || 0) + 1;
  if (n > siguiente + HUECO_MAXIMO) {
    throw new AppError(
      `El siguiente número de la serie ${serie} es el ${ano}/${String(siguiente).padStart(4, '0')}: `
      + `para abrir huecos se pueden dejar como mucho ${HUECO_MAXIMO} números libres `
      + `(hasta el ${ano}/${String(siguiente + HUECO_MAXIMO).padStart(4, '0')}).`, 400, 'NUMERO_SALTA');
  }
  if (ocupado) {
    throw new AppError(
      `El número ${ano}/${String(n).padStart(4, '0')} ya lo tiene la factura de `
      + `${ocupado.cliente_nombre || 'sin nombre'} (${Number(ocupado.total).toFixed(2)} €, ${ocupado.fecha}). `
      + 'Elige otro.',
      409, 'NUMBER_TAKEN');
  }
  // El contador solo sube: si se rellena un hueco anterior, no se baja, porque
  // el siguiente automatico volveria a chocar con lo que ya existe.
  await client.query(
    `UPDATE invoice_sequences SET ultimo_numero = GREATEST(ultimo_numero, $1)
      WHERE ano = $2 AND serie = $3`,
    [n, ano, serie]
  );
  return n;
}

export async function nextNumero(client, projectId, issuerId, ano, serie) {
  // El numero es unico por SERIE Y AÑO, mire desde el proyecto que mire.
  //
  // Iba por proyecto, y CEDIA factura desde CUATRO (1, 2, 3 y 6): cada uno
  // llevaba su propia cuenta y repetia numeros. Salieron 23 numeros por
  // duplicado —alguno tres veces—, como los dos «2026/0005» distintos que
  // encontro Diego: uno de ISEIH de 140 € y otro de Fono Aprende de 765 €.
  //
  // La serie ya identifica a la sociedad —CEDIA, ICTESS, LATERAL—, asi que es
  // ella la que manda. Dos emisoras que compartan serie comparten numeracion, y
  // es lo correcto: son la misma empresa con dos fichas (Ictess y Solvenic).
  //
  // Lo otro que fallaba: aqui se reservaba por proyecto pero `getSequence` y
  // `setSequence` leian y escribian por emisora. Ahora las tres van por serie.
  //
  // El cerrojo es de transaccion: sin el, dos emisiones a la vez leerian el
  // mismo maximo y pedirian el mismo numero.
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtext($1))`,
    [`invoice_serie:${ano}:${serie}`]
  );

  // El mayor entre el contador y lo que hay de verdad en facturas. Lo segundo
  // importa: si alguien numera a mano o se restaura una copia, el contador se
  // queda corto y volveriamos a chocar.
  const { rows: [tope] } = await client.query(
    `SELECT GREATEST(
              COALESCE((SELECT MAX(ultimo_numero) FROM invoice_sequences
                         WHERE ano = $1 AND serie = $2), 0),
              COALESCE((SELECT MAX(numero) FROM invoices
                         WHERE ano = $1 AND serie = $2 AND numero IS NOT NULL), 0)
            ) AS usado`,
    [ano, serie]
  );
  const n = Number(tope.usado) + 1;

  // Todas las filas de esa serie quedan al dia: la tabla sigue teniendo una por
  // proyecto, pero logicamente son UN solo contador.
  await client.query(
    `UPDATE invoice_sequences SET ultimo_numero = $1 WHERE ano = $2 AND serie = $3`,
    [n, ano, serie]
  );

  // La emisora solo se anota si no hay ya otra fila con esa (emisora, año,
  // serie): existe un unico parcial sobre eso y saltaria si dos proyectos
  // compartieran emisora y serie.
  const { rows: [ocupada] } = await client.query(
    `SELECT 1 AS si FROM invoice_sequences
      WHERE issuer_id = $1 AND ano = $2 AND serie = $3
        AND NOT (project_id = $4 AND ano = $2 AND serie = $3) LIMIT 1`,
    [issuerId || null, ano, serie, projectId]
  );

  await client.query(
    `INSERT INTO invoice_sequences (project_id, ano, serie, ultimo_numero, issuer_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (project_id, ano, serie)
       DO UPDATE SET ultimo_numero = EXCLUDED.ultimo_numero`,
    [projectId, ano, serie, n, ocupada ? null : (issuerId || null)]
  );
  return n;
}

/*
  LA FACTURA HECHA A MANO, CON SU COBRO (25/11).

  El 23/11 Ana registró dos ventas con su cobro (999: 395 € de la venta 720;
  1000: 380 € de la 721) y en el mismo minuto les hizo la factura desde
  Finanzas › Ventas (`POST /invoices`, botón «Factura»): la 2026/0311 y la
  0312. Ese camino no lleva `paymentId`, así que las dos quedaron con
  `payment_id` vacío. La cola solo las reconoce por la regla de la huérfana
  (mismo importe, fecha más cercana); con dos cobros iguales en la venta 720
  (999 y el de Stripe 1006) uno de los dos se quedaba «sin facturar», y cuenta
  en el turno de su campus (`hayPendientesAnteriores`).

  Ahora, al emitir a mano la factura normal de una venta sin decir de qué cobro
  es, va con el cobro de esa venta que aún no tiene factura y es del MISMO
  importe (en euros), el de fecha más cercana a la de la factura; a igual
  distancia, el más antiguo. Es la misma elección que la huérfana, pero queda
  escrita. Sin ninguno que case, como hasta hoy: sin cobro. Nada se emite solo.
*/
export async function cobroQueFactura(db, { conversionId, total, fecha = null }) {
  if (!conversionId || !Number.isFinite(Number(total))) return null;
  const { rows } = await db.query(
    `SELECT cp.id
       FROM conversion_payments cp
      WHERE cp.conversion_id = $1
        AND ABS(cp.importe - $2::numeric) < 0.01
        AND NOT EXISTS (SELECT 1 FROM invoices i
                         WHERE i.payment_id = cp.id AND i.estado <> 'cancelada')
      ORDER BY ABS(cp.fecha - COALESCE($3::date, CURRENT_DATE)), cp.id
      LIMIT 1`,
    [conversionId, Number(total), fecha]);
  return rows[0]?.id || null;
}

/**
 * El aviso cuando la factura de un cobro no puede llevar la fecha del pago
 * (09/12/2026). `fecha` es la que lleva: la de la última de la serie, o null
 * (no cabía ninguna: la de hoy). null si lleva la del pago.
 */
export function avisoDeFechaMovida(fechaPago, fecha) {
  const dm = (f) => { const [, m, d] = String(f).slice(0, 10).split('-'); return `${d}/${m}`; };
  const pago = String(fechaPago || '').slice(0, 10);
  if (!pago || (fecha && String(fecha).slice(0, 10) === pago)) return null;
  return fecha
    ? `El pago es del ${dm(pago)}, pero la última factura de la serie es del ${dm(fecha)}: sale con fecha ${dm(fecha)}.`
    : `El pago es del ${dm(pago)}, pero esa fecha no cabe en el orden de la serie: sale con la fecha de hoy.`;
}

export async function create(data, userId) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const ano = data.ano || anoEnMadrid();

    // Resolver emisor (multi-empresa) ANTES de la serie: cada empresa lleva su
    // propia serie/correlativo. Si no se eligió, usa el default del proyecto.
    let iss = null;
    if (data.issuerId) {
      const r = await client.query(`SELECT * FROM invoice_issuers WHERE id = $1`, [data.issuerId]);
      iss = r.rows[0] || null;
    }
    if (!iss) {
      // Emisor por defecto = la sociedad asignada al proyecto (o una emisora propia del proyecto).
      const r = await client.query(
        `SELECT * FROM invoice_issuers i
          WHERE i.activo = true
            AND ( i.id = (SELECT sociedad_emisora_id FROM projects WHERE id = $1) OR i.project_id = $1 )
          ORDER BY (i.id = (SELECT sociedad_emisora_id FROM projects WHERE id = $1)) DESC, es_default DESC, id ASC
          LIMIT 1`, [data.projectId]);
      iss = r.rows[0] || null;
    }

    // Proforma = presupuesto NO fiscal. No consume el correlativo 'A', usa su
    // propia serie (issuer.serie_proforma, def 'PRO') y NO pasa por el gating fiscal.
    const isProforma = data.tipo === 'proforma';
    // Borrador = factura preliminar (al convertir): se guarda aunque falten datos
    // fiscales, SIN numero/codigo (no consume correlativo) y sin gating. Se
    // numera al validar y emitir (emitirBorrador). Solo aplica a tipo normal.
    // Una proforma emitida por una gestora queda pendiente de aprobacion:
    // se guarda como borrador y NO gasta correlativo hasta que la aprueban.
    const isBorrador = data.borrador === true || (isProforma && data.requiereAprobacion === true);

    // GATING FISCAL (España): se PERMITE emitir aunque falte el NIF. Solo se
    // bloquea si el CIF/NIF puesto es INVÁLIDO (typo/formato) — así no se emite
    // con un identificador fiscal erróneo. No rompe el flujo del CRM.
    // Las proformas se saltan el gating (no son documento fiscal).
    const fiscal = issuerFiscalStatus(iss);
    if (!isProforma && !isBorrador && !fiscal.ready) {
      // El try/catch de create() hace ROLLBACK + release; aquí solo lanzamos.
      throw new AppError(
        `No se puede emitir: el CIF/NIF de la sociedad "${iss?.razon_social || 'sin asignar'}" no tiene formato válido para España. Corrígelo en Configuración → Empresas emisoras.`,
        400,
        'ISSUER_NIF_INVALID',
      );
    }

    // Snapshot del NIF: si la sociedad aún no tiene NIF (placeholder), la factura
    // lo guarda EN BLANCO (no el texto "PENDIENTE-..."). Cada factura conserva su
    // copia: poner el NIF más adelante NO cambia las facturas ya emitidas, solo
    // afecta a las nuevas.
    const issuerNifSnap = (iss?.nif && !String(iss.nif).toUpperCase().startsWith('PENDIENTE'))
      ? iss.nif : null;

    // Serie: para proforma, la serie_proforma de la empresa (def 'PRO'); para
    // factura, la de la empresa emisora, si no la del request o 'A'. El contador
    // es por serie, así que las proformas nunca tocan el correlativo fiscal.
    // Decisión de negocio: las PROFORMAS comparten el MISMO correlativo que las
    // facturas normales (misma serie y contador) y se numeran igual.
    const serie = (iss?.serie && iss.serie.trim()) || data.serie || 'A';
    /*
      ANTES DE NUMERAR: mirar si ya hay una factura igual (posible-duplicada.js).

      17/11/2026: administracion emitio una factura y luego otra para el mismo
      cobro y el mismo cliente, con el nombre cambiado solo por un espacio, y el
      CRM no dijo nada. Ahora se mira el mismo cliente --nombre normalizado o
      NIF-- o la misma venta, el mismo total y 7 dias (CRM-ISEIE#500). No es un
      muro: dos cobros de verdad iguales existen, y se sigue con
      `confirmar_duplicada`. Lo que no puede pasar es que salga sin que nadie
      lo vea. Va antes de numerar para no quemar un correlativo.
    */
    if (!isBorrador && !isProforma && data.tipo !== 'rectificativa') {
      await frenarSiPosibleDuplicada({
        nombre: data.clienteNombre, nif: data.clienteNif, total: data.total,
        fecha: data.fechaEmision || null, conversionId: data.conversionId || null,
      }, { confirmada: vieneConfirmada(data), exec: (sql, params) => client.query(sql, params) });
    }

    // La factura hecha a mano de una venta va con SU cobro (25/11). Ver
    // `cobroQueFactura`: sin esto quedaba con payment_id vacío y el cobro, en la
    // cola, como si nadie lo hubiera facturado.
    if (!isBorrador && !isProforma && !data.paymentId && data.conversionId) {
      data = { ...data, paymentId: await cobroQueFactura(client, {
        conversionId: data.conversionId, total: data.total, fecha: data.fechaEmision || null,
      }) };
    }

    // Con la facturacion pausada por la auditoria (#765) no se gasta ningun
    // numero nuevo. Un borrador si se guarda: no es documento fiscal.
    if (!isBorrador) await exigirFacturacionActiva({ paymentId: data.paymentId || null });
    // Borrador: NO consume correlativo. numero/codigo quedan NULL hasta emitir.
    const numero = isBorrador ? null : await nextNumero(client, data.projectId, iss?.id || null, ano, serie);
    const codigo = isBorrador ? null : `${ano}/${String(numero).padStart(4, '0')}`;

    // La factura de un cobro lleva la fecha del cobro si cabe en la serie
    // (09/12/2026, `fechaQueCabe`); si no cabe, la de hoy, como siempre.
    // Si la serie obliga a otra fecha, se dice sin bloquear (Diego, 09/12/2026):
    // «El pago es del 06/12, pero la última factura de la serie es del 07/12:
    // sale con fecha 07/12».
    let avisoFecha = null;
    if (!isBorrador && !data.fechaEmision && data.fechaSiCabe) {
      const fecha = await fechaQueCabe(client, { ano, serie, numero, fecha: data.fechaSiCabe });
      if (fecha) data = { ...data, fechaEmision: fecha };
      avisoFecha = avisoDeFechaMovida(data.fechaSiCabe, fecha);
    }

    // Y su fecha, en el orden del número (CRM#764): ni por detrás de la anterior
    // de la serie ni por delante de la siguiente, si se rellena un hueco.
    if (!isBorrador) {
      await exigirFechaEnOrden(client, { ano, serie, numero, fecha: data.fechaEmision || null });
    }

    const { rows } = await client.query(
      `INSERT INTO invoices (
         project_id, conversion_id, lead_id, payment_id, serie, ano, numero, codigo,
         fecha_emision,
         cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
         cliente_email, cliente_telefono,
         items, base_imponible, iva_pct, iva_importe, iva_incluido, total,
         estado, notas, leyenda_iva, metodo_pago, pie_pago, created_by, tipo,
         issuer_id, issuer_razon_social, issuer_nif, issuer_direccion, issuer_ciudad,
         issuer_cp, issuer_pais, issuer_email, issuer_telefono, issuer_iban, issuer_logo_url,
         moneda, total_divisa, cliente_tipo
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,
         $30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44
       ) RETURNING *`,
      [
        data.projectId, data.conversionId || null, data.leadId || null, data.paymentId || null,
        serie, ano, numero, codigo, data.fechaEmision || hoyEnMadrid(),
        // Columnas cliente_* son NOT NULL: en proforma/borrador pueden faltar → fallback '—'.
        data.clienteNombre, data.clienteNif || '—', data.clienteDireccion || '—',
        data.clienteCiudad || '—', data.clienteCp || '—', data.clientePais || '—',
        data.clienteEmail || null, data.clienteTelefono || null,
        JSON.stringify(data.items),
        data.baseImponible, data.ivaPct, data.ivaImporte, !!data.ivaIncluido, data.total,
        isBorrador ? 'borrador' : (data.estado || 'emitida'), data.notas || null, data.leyendaIva || null,
        data.metodoPago, (data.piePago || iss?.pie_default || null), userId,
        isProforma ? 'proforma' : 'normal',
        iss?.id || null, iss?.razon_social || null, issuerNifSnap, iss?.direccion || null, iss?.ciudad || null,
        iss?.cp || null, iss?.pais || null, iss?.email || null, iss?.telefono || null, iss?.iban || null, iss?.logo_url || null,
        (data.moneda ? String(data.moneda).toUpperCase() : 'EUR'),
        // Importe en la divisa (solo presentación). total/base/IVA van SIEMPRE en euros.
        (data.totalDivisa != null ? Number(data.totalDivisa) : null),
        // Empresa o persona: decide el rótulo del PDF ("RAZÓN SOCIAL" o
        // "NOMBRE Y APELLIDO"). Se copia aquí para que editar la ficha después
        // no cambie una factura ya emitida.
        data.clienteTipo || null,
      ]
    );

    if (data.leadId && !isProforma) {
      await client.query(
        `UPDATE leads SET
           identificacion_fiscal  = COALESCE($1, identificacion_fiscal),
           direccion_fiscal       = COALESCE($2, direccion_fiscal),
           ciudad_fiscal          = COALESCE($3, ciudad_fiscal),
           codigo_postal_fiscal   = COALESCE($4, codigo_postal_fiscal),
           pais_fiscal            = COALESCE($5, pais_fiscal),
           updated_at = NOW()
         WHERE id = $6`,
        [data.clienteNif, data.clienteDireccion, data.clienteCiudad, data.clienteCp, data.clientePais, data.leadId]
      );
    }

    await client.query('COMMIT');
    return avisoFecha ? { ...rows[0], aviso_fecha: avisoFecha } : rows[0];
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function findById(id) {
  const { rows } = await query(
    `SELECT i.*, p.nombre AS proyecto_nombre, l.nombre AS lead_nombre_actual
     FROM invoices i
     LEFT JOIN projects p ON p.id = i.project_id
     LEFT JOIN leads l ON l.id = i.lead_id
     WHERE i.id = $1`,
    [id]
  );
  return rows[0] || null;
}

// Crea una factura rectificativa (de abono) a partir de una factura original.
// Importes negativos, serie 'R', referencia a la original.
//
// `client`: la transacción de quien la llama (anularEmitida, CRM#793), para que
// el abono y la marca de anulada vayan juntos o no vaya ninguno.
export async function createRectificativa(originalId, { motivo, userId, parcial = null, overrideIssuerId = null, autoAnularNormal = false }, { client: externo = null } = {}) {
  const client = externo || await getClient();
  try {
    if (!externo) await client.query('BEGIN');
    const { rows: origRows } = await client.query(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [originalId]);
    const orig = origRows[0];
    if (!orig) throw new Error('Factura original no encontrada');
    if (orig.tipo === 'rectificativa') throw new Error('No se puede rectificar una rectificativa');
    if (orig.estado === 'borrador') throw new AppError('Un borrador no se rectifica: edítalo o anúlalo.', 400, 'DRAFT_CANNOT_RECTIFY');
    // Una anulada ya tiene su abono: otro la dejaría en negativo.
    if (orig.anulada_at) throw new AppError(`La factura ${orig.codigo || ''} está anulada y ya tiene su abono.`, 409, 'YA_ANULADA');
    // Ni abonar dos veces (21/12/2026, abono 1654 de la proforma 1645): lo que
    // queda por abonar es el total menos los abonos vivos que ya tenga, como en
    // `anularEmitida`. Si ya no queda nada, otro abono la dejaría en negativo.
    const { rows: [ab] } = await client.query(
      `SELECT COALESCE(SUM(total), 0) AS abonado FROM invoices
        WHERE rectifica_id = $1 AND tipo = 'rectificativa' AND estado <> 'cancelada'`, [originalId]);
    const abonado = Number(ab?.abonado || 0);
    const pendiente = Math.round((Number(orig.total || 0) + abonado) * 100) / 100;
    if (Math.abs(abonado) > 0.005 && pendiente <= 0.005) {
      throw new AppError(`La factura ${orig.codigo || ''} ya está abonada entera: otro abono la dejaría en negativo.`, 409, 'YA_ABONADA');
    }
    if (parcial != null && Math.abs(Number(parcial)) > pendiente + 0.005) {
      throw new AppError(`El abono pasa de lo que queda por abonar de la factura ${orig.codigo || ''} (${pendiente.toFixed(2)}).`, 409, 'ABONO_SUPERA_PENDIENTE');
    }

    const ano = anoEnMadrid();
    // La serie del abono se CONTINUA, no se estrena.
    //
    // Antes se derivaba de la original: serie 'A' -> abonos 'RA'. En ISEIE ya
    // habia seis abonos en la serie «R» (2026/R-1 … 2026/R-6), y al rectificar
    // una factura de la serie «ISEIE» salia «RISEIE» empezando otra vez en 1.
    // Dos series de abonos en paralelo es justo lo que no puede pasar en una
    // numeracion fiscal.
    //
    // Asi que si esta empresa ya emitio abonos este año, se sigue por esa serie.
    //
    // Pero SOLO si es una serie de abonos. En ICTESS (CRM 360) habia un abono de octubre
    // guardado en la serie de las facturas («ICTESS», 2026/0090), y por esta
    // regla el siguiente (el de la proforma 2026/0110, 14/12) tambien se numero
    // ahi: se comio el 148 de las facturas, que saltaron del 147 al 149. Los
    // abonos van en su propia numeracion, como en CEDIA («RCEDIA»): una serie
    // que usa cualquier factura o proforma del año no vale para un abono.
    const { rows: previos } = await client.query(
      `SELECT r.serie, r.codigo FROM invoices r
        WHERE r.tipo = 'rectificativa' AND r.project_id = $1 AND r.ano = $2
          AND COALESCE(r.issuer_id, -1) = COALESCE($3, -1)
          AND NOT EXISTS (
            SELECT 1 FROM invoices f
             WHERE f.serie = r.serie AND f.ano = r.ano AND f.tipo <> 'rectificativa'
          )
        ORDER BY r.numero DESC LIMIT 1`,
      [orig.project_id, ano, orig.issuer_id || null]
    );
    const baseSerie = String(orig.serie || '').trim();
    const serie = previos[0]?.serie || (baseSerie ? `R${baseSerie}` : 'R');
    const numero = await nextNumero(client, orig.project_id, orig.issuer_id || null, ano, serie);
    // Y el codigo se escribe como el del abono anterior, para que la serie se
    // lea igual de arriba abajo en vez de cambiar de forma a mitad.
    const codigo = /^\d{4}\/R-\d+$/.test(String(previos[0]?.codigo || ''))
      ? `${ano}/R-${numero}`
      : `R-${ano}/${String(numero).padStart(4, '0')}`;

    // Importes negativos. Si parcial (monto), rectifica solo ese importe; si no, todo.
    const factor = parcial != null ? -Math.abs(Number(parcial)) / Number(orig.total || 1) : -1;
    const items = (Array.isArray(orig.items) ? orig.items : JSON.parse(orig.items || '[]')).map((it) => {
      const prop = parcial != null ? Math.abs(factor) : 1;
      const precio = -Math.abs(Number(it.precio_unitario || 0)) * prop;
      // El subtotal se RECALCULA cuando la linea no lo trae. Muchas facturas lo
      // guardan sin el, y leerlo a secas dejaba la linea del abono en 0 con un
      // total distinto debajo: el documento no cuadraba consigo mismo.
      const sub = (it.subtotal != null && it.subtotal !== '')
        ? -Math.abs(Number(it.subtotal)) * prop
        : precio * (Number(it.cantidad) || 1);
      return { ...it, precio_unitario: precio, subtotal: sub };
    });
    const base = -Math.abs(Number(orig.base_imponible || 0)) * (parcial != null ? Math.abs(factor) : 1);
    const ivaImp = -Math.abs(Number(orig.iva_importe || 0)) * (parcial != null ? Math.abs(factor) : 1);
    const total = parcial != null ? -Math.abs(Number(parcial)) : -Math.abs(Number(orig.total || 0));

    // Permite cambiar el emisor de la rectificativa; si no, hereda el de la original
    let issObj = null;
    if (overrideIssuerId) {
      const r = await client.query(`SELECT * FROM invoice_issuers WHERE id = $1`, [overrideIssuerId]);
      issObj = r.rows[0] || null;
    }
    const iss = {
      id: issObj?.id || orig.issuer_id,
      razon_social: issObj?.razon_social ?? orig.issuer_razon_social,
      nif: issObj?.nif ?? orig.issuer_nif,
      direccion: issObj?.direccion ?? orig.issuer_direccion,
      ciudad: issObj?.ciudad ?? orig.issuer_ciudad,
      cp: issObj?.cp ?? orig.issuer_cp,
      pais: issObj?.pais ?? orig.issuer_pais,
      email: issObj?.email ?? orig.issuer_email,
      telefono: issObj?.telefono ?? orig.issuer_telefono,
      iban: issObj?.iban ?? orig.issuer_iban,
      logo_url: issObj?.logo_url ?? orig.issuer_logo_url,
    };

    const { rows } = await client.query(
      `INSERT INTO invoices (
         project_id, conversion_id, lead_id, serie, ano, numero, codigo, fecha_emision,
         cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
         cliente_email, cliente_telefono,
         items, base_imponible, iva_pct, iva_importe, iva_incluido, total,
         estado, notas, leyenda_iva, metodo_pago, pie_pago, created_by,
         tipo, rectifica_id, rectifica_codigo, motivo_rectificacion,
         issuer_id, issuer_razon_social, issuer_nif, issuer_direccion, issuer_ciudad,
         issuer_cp, issuer_pais, issuer_email, issuer_telefono, issuer_iban, issuer_logo_url,
         cliente_tipo,
         -- La moneda viaja con el abono. Sin esto, el de una factura en dolares
         -- salia como si fuera en euros y la linea no cuadraba con el total.
         moneda, total_divisa, tipo_cambio
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,${DIA_DE_HOY_SQL},$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
         'emitida',$22,$23,$24,$25,$26,'rectificativa',$27,$28,$29,
         $30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44) RETURNING *`,
      [
        orig.project_id, orig.conversion_id, orig.lead_id, serie, ano, numero, codigo,
        orig.cliente_nombre, orig.cliente_nif, orig.cliente_direccion, orig.cliente_ciudad, orig.cliente_cp, orig.cliente_pais,
        orig.cliente_email, orig.cliente_telefono,
        JSON.stringify(items), base, orig.iva_pct, ivaImp, orig.iva_incluido, total,
        `Factura rectificativa de ${orig.codigo}. ${motivo || ''}`.trim(),
        orig.leyenda_iva, orig.metodo_pago, orig.pie_pago, userId,
        originalId, orig.codigo, motivo || 'Anulación',
        iss.id || null, iss.razon_social, iss.nif, iss.direccion, iss.ciudad,
        iss.cp, iss.pais, iss.email, iss.telefono, iss.iban, iss.logo_url,
        // $41. Faltaba: el SQL pedia 41 parametros y se pasaban 40, asi que
        // PostgreSQL rechazaba la consulta entera y NINGUN abono se podia
        // emitir. El abono hereda el tipo de cliente de la factura que rectifica.
        orig.cliente_tipo,
        // $42-$44. La moneda del abono es la de la factura que rectifica, y el
        // importe en divisa va en negativo como el resto. Sin esto, el abono de
        // una proforma en dolares salia sin moneda: la linea decia 324 (USD) y
        // el total -285 (EUR), y el documento no cuadraba consigo mismo.
        orig.moneda || null,
        orig.total_divisa != null
          ? (parcial != null
              ? -Math.abs(Number(orig.total_divisa)) * Math.abs(factor)
              : -Math.abs(Number(orig.total_divisa)))
          : null,
        orig.tipo_cambio || null,
      ]
    );
    const abono = rows[0];
    // Una proforma abonada ENTERA queda anulada sola (21/12/2026). Una normal
    // solo si viene de `rectificarConAutoAnulacion` (`autoAnularNormal`): una
    // normal abonada a mano por `createRectificativa` sigue vigente hasta que
    // alguien pulse «Anular» — no se infiere de que el abono cuadre (CRM-ISEIE#1025).
    const quedaPorAbonar = Math.round((pendiente - Math.abs(Number(abono?.total || 0))) * 100) / 100;
    const aplicaAuto = orig.tipo === 'proforma' || (orig.tipo === 'normal' && autoAnularNormal);
    if (aplicaAuto && quedaPorAbonar <= 0.005) {
      const motivoAuto = autoAnularNormal
        ? `Anulación automática: abono íntegro ${abono.codigo}`
        : (motivo || 'Abonada entera');
      await client.query(
        `UPDATE invoices
            SET anulada_at = NOW(), anulada_por = $2, motivo_anulacion = $3,
                anulada_abono_id = $4, updated_at = NOW()
          WHERE id = $1 AND anulada_at IS NULL`,
        [originalId, userId || null, motivoAuto, abono.id]);
    }
    if (!externo) await client.query('COMMIT');
    return abono;
  } catch (e) {
    if (!externo) await client.query('ROLLBACK');
    throw e;
  } finally {
    if (!externo) client.release();
  }
}

/**
 * Como createRectificativa, pero en su propia transacción: el auto-marcado de
 * anulada cuando el abono deja el total en 0 ya lo hace createRectificativa
 * (para proforma y, con `autoAnularNormal`, normal), así que aquí solo se lee
 * si quedó anulada para devolverla junto con el abono (CRM-ISEIE#1025).
 */
export async function rectificarConAutoAnulacion(originalId, { motivo, userId, parcial = null, overrideIssuerId = null }) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const abono = await createRectificativa(originalId, { motivo, userId, parcial, overrideIssuerId, autoAnularNormal: true }, { client });
    const { rows: [factura] } = await client.query(
      `SELECT * FROM invoices WHERE id = $1 AND anulada_at IS NOT NULL`, [originalId]);
    await client.query('COMMIT');
    return { abono, factura: factura || null };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

/**
 * ANULAR una factura emitida (CRM#793, Diego 18/11/2026).
 *
 * Una emitida no se borra ni se cambia. Si hay que dejarla sin efecto, se anula
 * con su motivo: queda apuntado quién y por qué, y sale su rectificativa por el
 * cauce de siempre (`createRectificativa`: `rectifica_id`, `motivo_rectificacion`)
 * por lo que quede sin abonar. Todo en una transacción.
 *
 * La anulada NO pasa a 'cancelada': el resto del CRM dejaría de sumarla y su
 * abono restaría dos veces. Sigue contando, y su abono la deja a cero.
 */
export async function anularEmitida(id, { motivo, userId }) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [inv] } = await client.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [id]);
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    if (!esFacturaEmitida(inv)) {
      throw new AppError('Esta factura no está emitida (es un borrador o una proforma): se puede editar o borrar.', 409, 'NO_EMITIDA');
    }
    if (inv.tipo === 'rectificativa') {
      throw new AppError(`${inv.codigo || 'Este abono'} es un abono: no se anula. Si sobra, emite una factura nueva por ese importe.`, 409, 'ABONO_NO_SE_ANULA');
    }
    if (inv.anulada_at || inv.estado === 'cancelada') {
      throw new AppError(`La factura ${inv.codigo || ''} ya está anulada.`, 409, 'YA_ANULADA');
    }
    // Lo que queda por abonar: el total menos los abonos que ya tenga.
    const { rows: [ab] } = await client.query(
      `SELECT COALESCE(SUM(total), 0) AS abonado FROM invoices
        WHERE rectifica_id = $1 AND tipo = 'rectificativa' AND estado <> 'cancelada'`, [id]);
    const pendiente = Math.round((Number(inv.total || 0) + Number(ab?.abonado || 0)) * 100) / 100;
    let abono = null;
    if (pendiente > 0.005) {
      const yaHabia = Math.abs(Number(ab?.abonado || 0)) > 0.005;
      abono = await createRectificativa(id, {
        motivo: `Anulación: ${motivo}`,
        userId,
        parcial: yaHabia ? pendiente : null,
      }, { client });
    }
    const { rows: [factura] } = await client.query(
      `UPDATE invoices
          SET anulada_at = NOW(), anulada_por = $2, motivo_anulacion = $3,
              anulada_abono_id = $4, updated_at = NOW()
        WHERE id = $1 RETURNING *`,
      [id, userId || null, motivo, abono?.id || null]);
    await client.query('COMMIT');
    return { factura, abono };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

/**
 * TODAS las facturas de una venta (13/11/2026, la ficha de la matrícula): con una
 * factura por cobro (migración 107) una venta puede tener varias, y también la
 * proforma y los abonos. Lo justo para listarlas; la factura entera, en su ficha.
 */
export async function findAllByConversion(conversionId) {
  const { rows } = await query(
    `SELECT id, codigo, tipo, estado, fecha_emision, total, moneda, total_divisa
       FROM invoices
      WHERE conversion_id = $1
      ORDER BY fecha_emision, id`,
    [conversionId]
  );
  return rows;
}

export async function findByConversion(conversionId) {
  const { rows } = await query(
    // Devuelve el documento vigente de la conversión: prefiere la factura fiscal
    // (tipo normal) y, si aún no existe, cae en la proforma activa. Así el botón de
    // la conversión "ve" la proforma ya emitida y no deja emitir otra (bug: dejaba
    // duplicar proforma porque este SELECT las excluía).
    `SELECT * FROM invoices
      WHERE conversion_id = $1 AND estado <> 'cancelada'
      ORDER BY (tipo = 'proforma') ASC, id DESC
      LIMIT 1`,
    [conversionId]
  );
  return rows[0] || null;
}

// Listado de facturas. Ámbito:
//  - por PROYECTO (projectId): el flujo normal.
//  - por SOCIEDAD (issuerId, sin projectId): vista global de todas las facturas
//    de esa empresa emisora entre todos los proyectos (correlativos en orden).
//    Solo admin/superadmin (lo restringe el controller).
/*
  LA MISMA SOCIEDAD, AUNQUE SEAN DOS FILAS.

  Dos emisores pueden ser la misma empresa a efectos fiscales: mismo NIF y misma
  serie, y por tanto UN SOLO correlativo --`invoice_sequences` tiene una unica
  fila para los dos--. Pasa cuando se da de alta un emisor aparte solo para
  distinguir una linea de negocio con un alias.

  Filtrar por `issuer_id` a secas parte ese correlativo en dos listas y deja
  huecos en ambas: una factura emitida no sale por ningun lado y parece perdida.
  Paso en MultiCRM el 16/09 con la 2026/0079 de Solvenic. Un correlativo fiscal
  se lee entero o no se lee.

  Se filtra por la IDENTIDAD FISCAL, no por la fila. Sin NIF no se agrupa nada:
  cae al emisor exacto, que es el comportamiento de antes.
*/
const MISMA_SOCIEDAD = (col, marcador) => `${col} IN (
    SELECT e.id
      FROM invoice_issuers e, invoice_issuers base
     WHERE base.id = ${marcador}
       AND (e.id = base.id
            OR (base.nif IS NOT NULL AND e.nif = base.nif
                AND e.serie IS NOT DISTINCT FROM base.serie)))`;

/*
  DE QUIEN ES UNA FACTURA, para una gestora: la que escribio ella, o la de una
  venta suya (quien vendio, y si no consta, de quien es la ficha). Necesita los
  alias `i`, `cv` (la venta) y `l` (la ficha).

  Paso en MultiCRM el 06/10: Yolanda (ICTESS) emitio la 2026/0086 --una
  ponencia para una empresa, sin venta ni ficha detras-- y no le salia en su
  lista; a Diego, si, y con «Yolanda» en la columna de gestora. La lista miraba
  solo la venta y la ficha, y una factura sin ninguna de las dos no era de
  nadie. Lo mismo con editar, borrar o hacer el abono, que miraban solo la ficha
  (`invoices.lead_id`). Las proformas ya iban asi; ahora todo igual.

  Y LAS SIN GESTORA DE SUS CAMPUS. Diego, con Yolanda: «son facturas sin
  gestora, debo de verlas»; y que tambien las gestione (con su permiso de
  facturacion). Ya corre asi en las dos producciones desde el 06/10.
*/
// El parámetro es una LISTA de personas (09/11/2026): ella sola, o ella y las
// gestoras de su equipo comercial. Quien llama pasa siempre un array.
export const FACTURA_DE = (param) => `(i.created_by = ANY(${param}::int[])
    OR COALESCE(cv.vendedora_id, l.responsable_id) = ANY(${param}::int[])
    OR (COALESCE(cv.vendedora_id, l.responsable_id) IS NULL
        AND EXISTS (SELECT 1 FROM user_projects up
                     WHERE up.user_id = ANY(${param}::int[]) AND up.project_id = i.project_id AND up.active)))`;

export async function list({ projectId, projectIds, issuerId, estado, search, from, to, tipo, responsableId, miAlcance = null, faltanDatos = false, page = 1, limit = 50 }) {
  const conds = [];
  const params = [];
  let idx = 1;
  if (issuerId)  { conds.push(MISMA_SOCIEDAD('i.issuer_id', `$${idx++}`)); params.push(issuerId); }
  if (projectId) { conds.push(`i.project_id = $${idx++}`); params.push(projectId); }
  // Los campus de quien mira (#591): null es «todos» (superadmin y soporte).
  if (Array.isArray(projectIds)) { conds.push(`i.project_id = ANY($${idx++}::int[])`); params.push(projectIds); }
  // Gestor: solo ve las SUYAS (ver FACTURA_DE). Admin/superadmin ven todas.
  if (responsableId) { conds.push(FACTURA_DE(`$${idx++}`)); params.push([].concat(responsableId).map(Number)); }
  // La pestana Facturas muestra tambien las PROFORMAS. Comparten el mismo
  // correlativo que las facturas normales, asi que si se ocultan parece que
  // falta un numero: la 642 se veia como un salto cuando en realidad la tenia
  // la proforma de Arclad. Van marcadas para no confundirlas con una factura.
  if (tipo === 'proforma') conds.push(`i.tipo = 'proforma'`);
  else if (tipo === 'rectificativa') conds.push(`i.tipo = 'rectificativa'`);   // pestaña Abonos
  else if (tipo === 'normal') conds.push(`i.tipo IN ('normal', 'proforma')`);  // pestaña Facturas
  else conds.push(`i.tipo <> 'rectificativa'`);                                // compat
  if (estado) { conds.push(`i.estado = $${idx++}`); params.push(estado); }
  if (faltanDatos) { conds.push(SQL_FALTAN_DATOS(`$${idx++}`)); params.push(NIF_ESTRICTO_DESDE); }
  // Busca por nombre, NIF, codigo y tambien por NUMERO de factura (escribir "641").
  // Recortado: un espacio pegado al nombre dejaba el buscador a cero.
  const termino = typeof search === 'string' ? search.trim() : '';
  // Y por el ALUMNO de la venta (nombre y correo) y el correo de la factura (19/10): una
  // factura a nombre de su EMPRESA no salía buscando a la persona. Adriana facturó el
  // cobro de Monica Estrada (venta 701, de Fabiola) a «ETC Expert Techonology
  // Consultants SAS», y buscando «Monica» la lista quedaba vacía.
  if (termino) { conds.push(`(LOWER(i.cliente_nombre) LIKE $${idx} OR LOWER(i.cliente_nif) LIKE $${idx} OR LOWER(i.codigo) LIKE $${idx} OR i.numero::text LIKE $${idx} OR LOWER(COALESCE(i.cliente_email, '')) LIKE $${idx} OR LOWER(COALESCE(l.nombre, '')) LIKE $${idx} OR LOWER(COALESCE(l.email, '')) LIKE $${idx}${idDeFicha(termino) ? ` OR l.id = ${idDeFicha(termino)}` : ''})`); params.push(`%${termino.toLowerCase()}%`); idx++; }
  if (from) { conds.push(`i.fecha_emision >= $${idx++}`); params.push(from); }
  if (to)   { conds.push(`i.fecha_emision <= $${idx++}`); params.push(to); }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const offset = (page - 1) * limit;
  // «Devolver a la cola de facturación» (CRM#1301): la gestora, solo sobre las
  // facturas de SUS ventas (alcance comercial), aunque vea todas las del campus.
  // `miAlcance` es ese alcance (null = sin recorte); va aparte de `params`
  // porque el recuento de abajo no lo usa. Con COALESCE: sin `created_by`, la
  // condición da NULL en vez de false, y la pantalla ofrecía el botón.
  const paramsLista = [...params];
  let enMiAlcance = 'TRUE';
  if (Array.isArray(miAlcance)) { paramsLista.push([].concat(miAlcance).map(Number)); enMiAlcance = `COALESCE(${FACTURA_DE(`$${paramsLista.length}`)}, false)`; }
  const { rows } = await query(
    `SELECT i.id, i.codigo, i.ano, i.numero, i.fecha_emision, i.fecha_pago,
            i.cliente_nombre, i.cliente_nif, i.cliente_direccion, i.cliente_ciudad, i.cliente_cp, i.cliente_pais,
            i.cliente_email, i.total, i.iva_pct, i.estado, i.sent_at, i.tipo,
            -- Para saber si es «nueva» y su NIF tiene que valer (CRM#1396).
            i.created_at,
            i.lead_id, i.conversion_id,
            -- «No se envía automáticamente: la envía la gestora» (#764, 24/11).
            i.envio_nota, i.datos_fiscales_id,
            i.project_id, p.nombre AS proyecto_nombre,
            i.issuer_id, i.issuer_razon_social,
            i.metodo_pago, i.moneda, i.total_divisa,
            -- Anulada (CRM#793): cuándo, quién, por qué y con qué abono.
            i.rectifica_codigo, i.motivo_rectificacion,
            i.anulada_at, i.motivo_anulacion, ua.nombre AS anulada_por_nombre,
            ab.codigo AS anulada_abono_codigo,
            -- 3.1.12 (Diego, 21/12): toda factura con rectificativa dice con cuál y si
            -- la deja a cero, aunque no se marcara «anulada» al hacer el abono.
            (SELECT string_agg(rab2.codigo, ', ' ORDER BY rab2.id) FROM invoices rab2
              WHERE rab2.rectifica_id = i.id AND rab2.estado <> 'cancelada') AS abonos_codigos,
            (SELECT COALESCE(ABS(SUM(rab3.total)), 0) FROM invoices rab3
              WHERE rab3.rectifica_id = i.id AND rab3.estado <> 'cancelada') AS abonado_total,
            u.nombre AS gestora_nombre,
            ${CLASE_FACTURA} AS clase,
            cv.fecha_conversion AS fecha_de_la_venta,
            -- Lo que falta por cobrar de la venta: el importe que propone «Cobrada».
            (cv.importe_total - COALESCE(cv.importe_pagado, 0)) AS pendiente_de_la_venta,
            ${SOSPECHA_DUPLICADA} AS sospecha_duplicada,
            -- CRM#1301: si es la última de su serie (solo esa vuelve a la cola sin
            -- dejar hueco), si tiene abono y si es de una venta de quien mira.
            (i.numero IS NOT NULL AND i.serie IS NOT NULL AND NOT EXISTS (
              SELECT 1 FROM invoices sig WHERE sig.ano = i.ano AND sig.serie = i.serie AND sig.numero > i.numero
            )) AS es_ultima_de_serie,
            EXISTS (SELECT 1 FROM invoices rab WHERE rab.rectifica_id = i.id) AS tiene_abono,
            ${enMiAlcance} AS en_mi_alcance
     FROM invoices i
     LEFT JOIN projects p ON p.id = i.project_id
     -- La gestora sale de la VENTA. invoices.lead_id esta vacio en toda la carga
     -- historica (596 de 653), asi que mirarlo a el dejaba la columna en blanco.
     --
     -- Y si la factura no cuelga de ninguna venta —una proforma suelta, que es
     -- justo lo que hace una gestora para pasar un presupuesto— se cae a QUIEN LA
     -- ESCRIBIO. Antes esas salian con un guion, como si no las hubiera hecho
     -- nadie, y no habia forma de saber a quien preguntarle.
     LEFT JOIN conversions cv ON cv.id = i.conversion_id
     LEFT JOIN leads l ON l.id = COALESCE(i.lead_id, cv.lead_id)
     LEFT JOIN users u ON u.id = COALESCE(cv.vendedora_id, l.responsable_id, i.created_by)
     LEFT JOIN users ua ON ua.id = i.anulada_por
     LEFT JOIN invoices ab ON ab.id = i.anulada_abono_id
     ${where}
     ORDER BY i.ano DESC, i.numero DESC LIMIT ${limit} OFFSET ${offset}`,
    paramsLista
  );
  const { rows: c } = await query(
    `SELECT COUNT(*)::int AS total FROM invoices i
       LEFT JOIN conversions cv ON cv.id = i.conversion_id
       LEFT JOIN leads l ON l.id = COALESCE(i.lead_id, cv.lead_id) ${where}`,
    params
  );
  return { rows, total: c[0].total };
}

// Stats de la MISMA vista que la lista: por proyecto o por sociedad (issuerId),
// pudiendo acotar a un proyecto de esa sociedad. Así los KPIs cuadran con la tabla.
//
// Y con LOS MISMOS FILTROS que la lista (#233, Manuel 03/10: «poner una fecha y que
// no agarre»): con septiembre puesto, las tarjetas decían el acumulado de siempre.
// `personas` (QA del 09/11/2026): con equipo comercial, los totales de las
// facturas que ve en la lista (FACTURA_DE), no los del campus entero.
export async function getStats({ projectId, projectIds, issuerId, from, to, estado, personas = null } = {}) {
  const conds = [`tipo <> 'proforma'`];
  const params = [];
  let idx = 1;
  if (issuerId)  { conds.push(MISMA_SOCIEDAD('issuer_id', `$${idx++}`));  params.push(issuerId); }
  if (projectId) { conds.push(`project_id = $${idx++}`); params.push(projectId); }
  if (Array.isArray(projectIds)) { conds.push(`project_id = ANY($${idx++}::int[])`); params.push(projectIds); }
  if (from)      { conds.push(`fecha_emision >= $${idx++}`); params.push(from); }
  if (to)        { conds.push(`fecha_emision <= $${idx++}`); params.push(to); }
  if (estado)    { conds.push(`estado = $${idx++}`); params.push(estado); }
  if (Array.isArray(personas) && personas.length) {
    conds.push(`id IN (SELECT i.id FROM invoices i
                         LEFT JOIN conversions cv ON cv.id = i.conversion_id
                         LEFT JOIN leads l ON l.id = COALESCE(i.lead_id, cv.lead_id)
                        WHERE ${FACTURA_DE(`$${idx++}`)})`);
    params.push(personas.map(Number));
  }
  // El total de arriba deja fuera toda proforma (`tipo <> 'proforma'`); una
  // con número sí cuenta como facturado (ver el import de arriba), así que se
  // suma aparte, con los mismos filtros de proyecto/sociedad/fecha/persona.
  const condsProforma = [`${FACTURA_QUE_CUENTA} AND i.tipo = 'proforma'`, ...conds.slice(1)];
  const { rows } = await query(
    `SELECT
       COUNT(*) FILTER (WHERE estado <> 'borrador')::int AS total,
       COUNT(*) FILTER (WHERE estado = 'borrador')::int AS borradores,
       COUNT(*) FILTER (WHERE estado = 'emitida')::int AS emitidas,
       COUNT(*) FILTER (WHERE estado = 'enviada')::int AS enviadas,
       COUNT(*) FILTER (WHERE estado = 'pagada')::int  AS pagadas,
       COUNT(*) FILTER (WHERE estado = 'cancelada')::int AS canceladas,
       COALESCE(SUM(total) FILTER (WHERE estado <> 'borrador'),0)
         + (SELECT COALESCE(SUM(i.total),0) FROM invoices i
             WHERE ${condsProforma.join(' AND ')}) AS total_facturado,
       COALESCE(SUM(total) FILTER (WHERE estado = 'pagada'),0) AS total_cobrado,
       COALESCE(SUM(iva_importe) FILTER (WHERE estado <> 'borrador'),0) AS total_iva
     FROM invoices WHERE ${conds.join(' AND ')}`,
    params
  );
  return rows[0];
}

export async function markPaid(id, fechaPago) {
  await query(
    `UPDATE invoices SET estado = 'pagada', fecha_pago = $2, updated_at = NOW() WHERE id = $1`,
    [id, fechaPago || hoyEnMadrid()]
  );
}

/**
 * «Enviar por WhatsApp» desde «Por enviar» (Diego, 25/11): quien la manda se
 * descarga el PDF y la factura queda enviada, por WhatsApp, con quién y cuándo.
 */
export const NOTA_ENVIADA_WHATSAPP = 'Enviada por WhatsApp';
export async function markSentWhatsapp(id, quien) {
  const { rows } = await query(
    `UPDATE invoices SET estado = CASE WHEN estado = 'emitida' THEN 'enviada' ELSE estado END,
       sent_at = NOW(), sent_to_email = NULL,
       envio_nota = $2, updated_at = NOW()
     WHERE id = $1 AND sent_at IS NULL
     RETURNING id, sent_at, envio_nota`,
    [id, `${NOTA_ENVIADA_WHATSAPP}${quien ? ` (por ${quien})` : ''}`]);
  return rows[0] || null;
}

export async function markSent(id, email) {
  await query(
    `UPDATE invoices SET estado = CASE WHEN estado = 'emitida' THEN 'enviada' ELSE estado END,
       sent_at = NOW(), sent_to_email = $2, updated_at = NOW()
     WHERE id = $1`,
    [id, email]
  );
}

export async function setPdfPath(id, path) {
  await query(`UPDATE invoices SET pdf_path = $2, updated_at = NOW() WHERE id = $1`, [id, path]);
}

// Anular lo que NO está emitido (un borrador, una proforma). Una emitida se
// anula con anularEmitida, que saca su abono (CRM#793).
export async function cancel(id, { motivo = null, userId = null } = {}) {
  const inv = await findById(id);
  if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
  exigirNoEmitida(inv, 'cancelar así: se anula con su motivo y sale su rectificativa');
  await query(
    `UPDATE invoices SET estado = 'cancelada',
            anulada_at = CASE WHEN NULLIF(btrim($3::text), '') IS NULL THEN NULL ELSE NOW() END,
            anulada_por = $2, motivo_anulacion = $3, updated_at = NOW()
      WHERE id = $1`,
    [id, userId, motivo]);
}

// Elimina una factura por completo y LIBERA su número: recalcula el contador de la
// serie al mayor número restante, de modo que si se borran los últimos (errores) el
// siguiente vuelve a reutilizarlos sin dejar huecos. Solo admin/superadmin.
// No toca la conversión ni sus pagos (la venta sigue; se podrá re-facturar).
export async function deleteInvoice(id) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: sel } = await client.query(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [id]);
    const inv = sel[0];
    if (!inv) { await client.query('ROLLBACK'); return null; }
    // Una emitida no se borra por aquí (CRM#793): se anula con su abono. Si se
    // emitió por error, va por `eliminarEmitidaPorError` (CRM#1034), con su
    // permiso, su motivo y sus condiciones.
    exigirNoEmitida(inv, 'borrar');
    await client.query(`DELETE FROM invoices WHERE id = $1`, [id]);
    // Reajusta el correlativo al máximo restante de la SERIE Y AÑO, en todas sus
    // filas: es como numera `nextNumero`, que coge el mayor de todas.
    //
    // Iba por emisora: si la serie tiene varias filas (una por campus, alguna
    // sin emisora), borrar la ultima bajaba una y las otras se quedaban arriba,
    // y la siguiente factura se saltaba numeros. Paso en MultiCRM con la 0188 de
    // CEDIA el 06/10.
    if (inv.serie != null && inv.numero != null) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`invoice_serie:${inv.ano}:${inv.serie}`]);
      const { rows: mx } = await client.query(
        `SELECT COALESCE(MAX(numero), 0) AS m FROM invoices WHERE ano = $1 AND serie = $2`,
        [inv.ano, inv.serie]
      );
      await client.query(
        `UPDATE invoice_sequences SET ultimo_numero = $1
          WHERE ano = $2 AND serie = $3 AND ultimo_numero > $1`,
        [mx[0].m, inv.ano, inv.serie]
      );
    }
    await client.query('COMMIT');
    return inv;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Por qué una factura emitida NO se puede eliminar por error (CRM#1034), o null.
 *
 * Norma de Diego (19/11/2026): anular una factura es su abono; borrarla, solo
 * si se emitió por error. Y para que el borrado no deje rastro raro en la serie:
 * que nadie la haya recibido, que no tenga cobro y que sea la última de su serie
 * (si no, su número quedaría como un hueco). En cualquier otro caso, se anula.
 *
 * `devolverACola` (CRM#1301, Diego 30/11/2026: «que las gestoras puedan
 * eliminarla y que la devuelvan a cola de facturación»): la misma regla, pero
 * el cobro NO es una pega, es justo el caso. Mar emitió la 2026/0325 de CEDIA con
 * los datos del cliente a «000000», sin enviar, y nadie podía deshacerla: aquí
 * tenía un cobro, el borrado de administración no toca emitidas y anularla saca
 * un abono sin devolver el cobro a la cola. Ha de ser de tipo normal, sin
 * enviar, sin abono y la última de su serie; si no, que la anule administración.
 *
 * Separada de la consulta para poder probarla sola: es la parte que decide.
 * `ultimoDeLaSerie`: el número más alto de su serie y año (todas sus filas).
 * `tieneAbono`: hay una rectificativa que la abona.
 */
export function motivoParaNoEliminarPorError(inv, { ultimoDeLaSerie, tieneAbono = false, devolverACola = false } = {}) {
  const anula = devolverACola
    ? 'Pide a administración que la anule: saldrá su abono.'
    : 'Anúlala con su motivo y saldrá su abono.';
  const cual = `La ${inv?.codigo || 'factura'}`;
  if (!esFacturaEmitida(inv)) {
    return devolverACola
      ? 'No es una factura emitida: solo vuelve a la cola una factura con número.'
      : 'No es una factura emitida: un borrador o una proforma se borran desde la papelera.';
  }
  if (inv.tipo === 'rectificativa') return `${cual} es un abono: deshace otra factura y no se borra.`;
  if (devolverACola && inv.tipo !== 'normal') return `${cual} no es una factura normal: no vuelve a la cola.`;
  if (inv.anulada_at || tieneAbono || (devolverACola && inv.estado === 'cancelada')) {
    return `${cual} ya tiene su abono: no se puede ${devolverACola ? 'devolver a la cola' : 'eliminar'}.`;
  }
  if (inv.sent_at || inv.estado === 'enviada') return `${cual} ya se envió al cliente. ${anula}`;
  // El cobro solo frena al borrado de administración: devolverla a la cola es
  // precisamente que ese cobro vuelva a esperar su factura.
  if (!devolverACola && (inv.estado === 'pagada' || inv.fecha_pago || inv.payment_id)) return `${cual} tiene un cobro. ${anula}`;
  if (ultimoDeLaSerie != null && Number(inv.numero) !== Number(ultimoDeLaSerie)) {
    return devolverACola
      ? `${cual} no es la última de su serie: devolverla a la cola dejaría un hueco en la numeración. ${anula}`
      : `${cual} no es la última de su serie: borrarla dejaría un hueco en la numeración. ${anula}`;
  }
  return null;
}

/**
 * Elimina una factura EMITIDA por error (CRM#1034), con su motivo.
 *
 * Solo si `motivoParaNoEliminarPorError` no pone pegas; si las pone, 409
 * NO_SE_PUEDE_ELIMINAR con la explicación. El bloqueo de la serie se coge ANTES
 * de mirar si es la última, el mismo que `nextNumero`: así no puede salir otra
 * factura de la serie entre la comprobación y el borrado.
 *
 * Deja el apunte en `user_activity_log` (`factura.eliminar_por_error`), que el
 * Registro ya enseña: quién, cuándo, el número y el motivo.
 *
 * `devolverACola` (CRM#1301): «Devolver a la cola de facturación». El mismo
 * camino, con la regla de arriba en su modo (el cobro no frena), 409
 * NO_SE_PUEDE_DEVOLVER y el apunte `factura.devolver_a_cola`, que lleva además
 * el importe, la venta y el cobro. La venta y el cobro NO se tocan: sin factura,
 * el cobro vuelve solo a «Pendientes de facturar» (la cola mira si tiene una
 * factura que no esté cancelada) y, como el contador baja, la buena sale con el
 * mismo número.
 */
export async function eliminarEmitidaPorError(id, { motivo, userId, ip = null, devolverACola = false }) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: sel } = await client.query(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [id]);
    const inv = sel[0];
    if (!inv) { await client.query('ROLLBACK'); return null; }

    let ultimoDeLaSerie = null;
    if (esFacturaEmitida(inv) && inv.serie != null) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`invoice_serie:${inv.ano}:${inv.serie}`]);
      const { rows: mx } = await client.query(
        `SELECT MAX(numero) AS m FROM invoices WHERE ano = $1 AND serie = $2`, [inv.ano, inv.serie]);
      ultimoDeLaSerie = mx[0].m;
    }
    const { rows: ab } = await client.query(
      `SELECT EXISTS (SELECT 1 FROM invoices WHERE rectifica_id = $1) AS hay`, [id]);
    const pega = motivoParaNoEliminarPorError(inv, { ultimoDeLaSerie, tieneAbono: ab[0].hay, devolverACola });
    if (pega) throw new AppError(pega, 409, devolverACola ? 'NO_SE_PUEDE_DEVOLVER' : 'NO_SE_PUEDE_ELIMINAR');

    // El cobro que vuelve a la cola, para el Registro (antes de borrar nada).
    let cobro = null;
    if (devolverACola && inv.payment_id) {
      const { rows: cp } = await client.query(
        `SELECT id, conversion_id, importe, fecha::text AS fecha FROM conversion_payments WHERE id = $1`, [inv.payment_id]);
      cobro = cp[0] || null;
    }

    // Y LA FACTURA AUTOMÁTICA, EN PAUSA para esa venta (Diego, 30/11/2026). La
    // primera 2026/0325 devuelta a la cola la volvió a emitir la automática a los
    // dos minutos, con los mismos datos vacíos: los de la venta seguían mal. Con
    // los datos fiscales de la venta en «revisión» la automática no la toca (la
    // vuelta y el cobro nuevo solo emiten con 'respondido' o 'ficha') hasta que
    // alguien corrija los datos en la venta (`datosDeLaGestora`) o quite la pausa
    // desde la cola (`quitarPausa`). El código `[DEVUELTA_A_COLA]` es lo que la
    // cola lee para decir «En pausa: corrige los datos y emítela». En la misma
    // transacción que el borrado: entre una cosa y otra no cabe una vuelta.
    let enPausa = false;
    const ventaId = inv.conversion_id ?? cobro?.conversion_id ?? null;
    if (devolverACola && ventaId) {
      const { rowCount } = await client.query(
        `UPDATE factura_datos_fiscales
            SET estado = 'revision', token_hash = NULL, motivo_revision = $2, ultimo_error = $3, updated_at = NOW()
          WHERE conversion_id = $1 AND estado IN ('respondido', 'ficha')`,
        [ventaId,
          `Devuelta a la cola de facturación: la ${inv.codigo || 'factura'} se emitió mal (${motivo}). `
            + 'Corrige los datos fiscales en la venta y la factura sale sola con el mismo número, o quita la pausa desde la cola.',
          `[DEVUELTA_A_COLA] La ${inv.codigo || 'factura'} se devolvió a la cola: en pausa hasta que se corrijan los datos.`]);
      enPausa = rowCount > 0;
    }

    await client.query(`DELETE FROM invoices WHERE id = $1`, [id]);
    // Era la última: el contador vuelve al número más alto que queda.
    const { rows: mx } = await client.query(
      `SELECT COALESCE(MAX(numero), 0) AS m FROM invoices WHERE ano = $1 AND serie = $2`, [inv.ano, inv.serie]);
    await client.query(
      `UPDATE invoice_sequences SET ultimo_numero = $1
        WHERE ano = $2 AND serie = $3 AND ultimo_numero > $1`,
      [mx[0].m, inv.ano, inv.serie]);

    const detalles = {
      project_id: inv.project_id, invoice_id: inv.id, codigo: inv.codigo,
      ano: inv.ano, serie: inv.serie, numero: inv.numero,
      cliente: inv.cliente_nombre, total: inv.total, motivo,
    };
    if (devolverACola) {
      Object.assign(detalles, {
        conversion_id: inv.conversion_id ?? cobro?.conversion_id ?? null,
        payment_id: inv.payment_id ?? null,
        cobro: cobro ? { id: cobro.id, importe: cobro.importe, fecha: cobro.fecha } : null,
        factura_automatica_en_pausa: enPausa,
      });
    }
    await client.query(
      `INSERT INTO user_activity_log (user_id, action, details, ip_address)
       VALUES ($1, $2, $3::jsonb, $4)`,
      [userId, devolverACola ? 'factura.devolver_a_cola' : 'factura.eliminar_por_error', JSON.stringify(detalles), ip]);
    await client.query('COMMIT');
    return devolverACola ? { ...inv, factura_automatica_en_pausa: enPausa } : inv;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// ¿La conversión no tiene ningún pago? → no puede emitir factura fiscal (solo proforma).
export async function conversionSinPago(conversionId) {
  const { rows } = await query(
    `SELECT COALESCE(c.importe_pagado, 0) AS pagado,
            EXISTS (
              SELECT 1 FROM conversion_payments cp WHERE cp.conversion_id = c.id
            ) AS tiene_pagos
       FROM conversions c
      WHERE c.id = $1`,
    [conversionId]
  );
  return rows[0] ? Number(rows[0].pagado) <= 0 && !rows[0].tiene_pagos : false;
}

/*
  UNA FACTURA DE UNA VENTA NO PASA DE LO COBRADO (06/10).

  La factura va por cobro: cada abono o cuota lleva la suya (migracion 107). La
  cola lo hace bien, pero la factura hecha a mano desde la venta salia con el
  precio de la venta entero. Dos el mismo dia:

  - ICTESS, la 87: segunda cuota de un curso de 333 € en dos plazos de 111.
    Salio por los 333 enteros; la primera cuota ya tenia la suya (la 0077).
  - CEDIA, la 0188 de Delia Garcia Moratilla: cobrados 285,50, y la factura de
    345,45 --el IVA sumado encima de un precio que ya lo llevaba--. Ademas, como
    la factura no casaba con el cobro, el cobro se quedo en la cola, y «Generar
    factura» devolvia la misma 0188 sin quitarlo de alli.

  La regla: lo que ya se ha facturado de esa venta mas esta factura no pasa de
  lo cobrado. Las de abono restan (van en negativo). No se cierra del todo: una
  empresa que paga a 30 dias recibe la factura antes de pagar, y por eso se
  puede confirmar y emitir igual (`permitirMasDeLoCobrado`).

  Separada de la consulta para poder probarla sola: es la parte que decide.
*/
export function motivoParaNoFacturarDeMas({ total, base, ivaPct = 0, ivaIncluido = false, cobrado, facturado, totalVenta }) {
  const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
  const eur = (n) => `${r2(n).toFixed(2)} €`;
  const queda = r2(Math.max(0, Number(cobrado || 0) - Number(facturado || 0)));
  if (r2(total) <= queda + 0.01) return null;

  const cuenta = Number(facturado) > 0.005
    ? `Esta venta lleva cobrados ${eur(cobrado)} y ya tiene facturados ${eur(facturado)}`
    : `Esta venta lleva cobrados ${eur(cobrado)}`;
  const confirmar = ' Si de verdad tiene que ser por más —una empresa que paga a 30 días, por ejemplo—, confírmalo y se emite igual.';
  if (queda <= 0.01) {
    return `${cuenta}: no queda nada por facturar. La siguiente factura sale cuando entre el próximo cobro, desde la cola de facturación.${confirmar}`;
  }
  let porQue = '';
  if (Number(ivaPct) > 0 && !ivaIncluido && Math.abs(r2(base) - queda) <= 0.01) {
    porQue = ' La diferencia es el IVA: si el precio ya lo lleva, marca «IVA incluido».';
  } else if (Number(totalVenta) > Number(cobrado) + 0.01) {
    porQue = ' La venta va a plazos: cada factura es la de su cobro, y sale de la cola de facturación.';
  }
  return `${cuenta}, así que lo que queda por facturar son ${eur(queda)}, y esta factura es de ${eur(total)}.${porQue}${confirmar}`;
}

// Lo cobrado y lo facturado de la venta `c`. Cobrado: lo mayor entre la cifra
// de la venta y la suma de sus cobros --hay ventas antiguas con `importe_pagado`
// y sin filas de cobro, y quedarse con la menor bloquearia facturas legitimas--.
// Facturado: las facturas y las de abono, que restan.
const COBRADO_DE_LA_VENTA = `GREATEST(COALESCE(c.importe_pagado, 0),
         COALESCE((SELECT SUM(cp.importe) FROM conversion_payments cp
                    WHERE cp.conversion_id = c.id), 0))`;
const FACTURADO_DE_LA_VENTA = `COALESCE((SELECT SUM(i.total) FROM invoices i
          WHERE i.conversion_id = c.id
            AND i.tipo IN ('normal', 'rectificativa')
            AND ${NO_ES_ABONO_DE_PROFORMA('i')}
            AND i.estado NOT IN ('cancelada', 'borrador')), 0)`;

/** Lo que lleva cobrado y facturado una venta, para `motivoParaNoFacturarDeMas`. */
export async function cuadreDeVenta(conversionId) {
  const { rows: [r] } = await query(
    `SELECT c.importe_total AS total_venta,
            ${COBRADO_DE_LA_VENTA} AS cobrado,
            ${FACTURADO_DE_LA_VENTA} AS facturado
       FROM conversions c
      WHERE c.id = $1`,
    [conversionId]
  );
  return r
    ? { totalVenta: Number(r.total_venta), cobrado: Number(r.cobrado), facturado: Number(r.facturado) }
    : null;
}

// ¿Tiene esta persona esta clave del catálogo? (#423) Para donde no hay `req`
// (servicios). Con `req`, `tienePermiso` de shared/middleware/permissions.js.
export async function tieneLaClave(userId, clave) {
  const { explicarPermisos } = await import('../permissions/permissions.service.js');
  const e = await explicarPermisos(userId);
  return e?.mapa[clave] === true;
}

// ¿Puede este usuario poner NUMERO a una factura? El permiso «Poner número
// al cobrar» (#423; antes, admin/superadmin o la casilla factura_manager).
// Sin usuario (sincronía de Stripe, cron) se deja pasar: no hay nadie a quien
// pedirle los datos, y el cobro ya viene de una pasarela.
export async function puedeEmitirFactura(userId) {
  if (!userId) return true;
  return tieneLaClave(userId, 'facturas.emitir');
}

// ¿Es una factura que esta persona gestiona? El permiso («Corregir y abonar»)
// lo pide la ruta; esto es el ALCANCE (#423): superadmin, cualquiera; admin,
// cualquiera SALVO si lleva un equipo comercial (#415, Diego 09/11: «solo
// Daniela»): la coordinadora de un equipo no corrige ni abona ninguna factura,
// ni las de su equipo; eso queda para la administradora sin equipo. El resto,
// solo las de sus prospectos.
//
// `ventaDestino` (al asociarla a una venta, 21/12/2026): una factura SIN
// cliente ni venta no es de nadie todavía, así que manda la venta a la que se
// asocia: ha de ser una venta que lleve. El resto de facturas, como siempre.
export async function esFacturaQueGestiona(userId, role, invoiceId, { ventaDestino = null } = {}) {
  if (role === 'superadmin') return true;
  // Con acceso a facturación (Diego, 19/11/2026), todas las de sus campus.
  if (await tieneAccesoFacturacion({ userId })) return true;
  if (role === 'admin') return (await gestorasACargo(userId)).length === 0;
  if (ventaDestino && await esFacturaSinCliente(invoiceId)) {
    return esVentaQueGestiona([Number(userId)], ventaDestino);
  }
  const { rows } = await query(
    `SELECT 1 FROM invoices i
       LEFT JOIN conversions cv ON cv.id = i.conversion_id
       LEFT JOIN leads l ON l.id = COALESCE(i.lead_id, cv.lead_id)
      WHERE i.id = $1 AND ${FACTURA_DE('$2')}`,
    [invoiceId, [Number(userId)]]
  );
  return rows.length > 0;
}

/** ¿La factura no tiene ni cliente ni venta? (la de un abono de proforma suelta, por ejemplo) */
export async function esFacturaSinCliente(invoiceId) {
  const { rows: [f] } = await query('SELECT lead_id, conversion_id FROM invoices WHERE id = $1', [invoiceId]);
  return !!f && !f.lead_id && !f.conversion_id;
}

/**
 * ¿Lleva alguna de `ids` la venta? Con el criterio de las ventas
 * (conversion.acceso.js): responsable del prospecto, vendedora o en su reparto.
 */
export async function esVentaQueGestiona(ids, conversionId) {
  const { rows } = await query(
    `SELECT 1 FROM conversions c
       LEFT JOIN leads l ON l.id = c.lead_id
      WHERE c.id = $1
        AND (c.vendedora_id = ANY($2::int[]) OR l.responsable_id = ANY($2::int[])
             OR ${esDeLaGestora('c', '$2')})`,
    [conversionId, [].concat(ids ?? []).map(Number)]);
  return rows.length > 0;
}

/**
 * Las facturas ANTERIORES de la serie de `id` (con número) cuya fecha de emisión
 * es posterior a `fechaEmision`: las que impiden ponerle esa fecha y que «Cambiar
 * fecha» puede mover con ella (09/12/2026). De la más cercana a la más lejana,
 * con quién lleva cada una, para decir quién puede cambiarla si no es tuya.
 */
export async function anterioresQueArrastra(id, fechaEmision, exec = { query }) {
  const { rows } = await exec.query(
    `SELECT a.id, a.codigo, a.numero, a.project_id, a.fecha_emision::date::text AS fecha,
            u.nombre AS gestora
       FROM invoices i
       JOIN invoices a ON a.ano = i.ano AND a.serie = i.serie AND a.numero IS NOT NULL
                      AND a.numero < i.numero AND a.fecha_emision::date > $2::date
       LEFT JOIN conversions cv ON cv.id = a.conversion_id
       LEFT JOIN leads l ON l.id = COALESCE(a.lead_id, cv.lead_id)
       LEFT JOIN users u ON u.id = COALESCE(cv.vendedora_id, l.responsable_id, a.created_by)
      WHERE i.id = $1 AND i.numero IS NOT NULL
      ORDER BY a.numero DESC`,
    [id, fechaEmision]);
  return rows;
}

/**
 * «Cambiar fecha» arrastrando las anteriores (09/12/2026). La gestora no podía
 * corregir la fecha de su factura porque la anterior de la serie también había
 * salido con la fecha del día, y esa no era suya. Ahora, si quien la cambia
 * puede con todas (lo mira el controlador), en UNA transacción:
 *   1. las anteriores con fecha posterior a la nueva pasan a la nueva;
 *   2. cada una se comprueba en su sitio de la serie;
 *   3. y después la suya, con la misma regla de siempre.
 * El orden de la serie no se salta nunca: si algo no cabe, no cambia nada.
 *
 * `permitidas`: los ids que el controlador comprobó. Si entre tanto apareció
 * otra, 409 y se vuelve a intentar.
 */
async function updateFechasArrastrando(id, { fechaEmision, fechaPago, permitidas }) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [inv] } = await client.query(
      'SELECT id, ano, serie, numero FROM invoices WHERE id = $1 FOR UPDATE', [id]);
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    let arrastradas = [];
    if (inv.numero != null) {
      // Se bloquean las anteriores de la serie mientras se mueven.
      await client.query(
        `SELECT id FROM invoices WHERE ano = $1 AND serie = $2 AND numero IS NOT NULL AND numero < $3
          ORDER BY numero FOR UPDATE`, [inv.ano, inv.serie, inv.numero]);
      arrastradas = await anterioresQueArrastra(id, fechaEmision, client);
      if (Array.isArray(permitidas)
          && arrastradas.some((a) => !permitidas.map(Number).includes(Number(a.id)))) {
        throw new AppError('Mientras tanto ha cambiado la serie: vuelve a intentarlo.', 409, 'SERIE_CAMBIADA');
      }
      // Primero las anteriores…
      if (arrastradas.length) {
        await client.query(
          `UPDATE invoices SET fecha_emision = $2::date, pdf_path = NULL, updated_at = NOW()
            WHERE id = ANY($1::int[])`,
          [arrastradas.map((a) => a.id), fechaEmision]);
      }
    }
    // …después la suya…
    const { rows: [row] } = await client.query(
      `UPDATE invoices
          SET fecha_emision = COALESCE($2::date, fecha_emision),
              fecha_pago    = COALESCE($3::date, fecha_pago),
              pdf_path = NULL, updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [id, fechaEmision || null, fechaPago || null]);
    // …y todas, cada una en su sitio de la serie, ya con las fechas nuevas. Una
    // serie que ya venía descolocada no se tapa: si algo no cabe, no cambia nada.
    if (inv.numero != null) {
      for (const f of [...arrastradas, inv]) {
        await exigirFechaEnOrden(client, {
          ano: inv.ano, serie: inv.serie, numero: f.numero, fecha: fechaEmision, excluirId: f.id,
        });
      }
    }
    await client.query('COMMIT');
    return { ...row, arrastradas: arrastradas.map((a) => ({ id: a.id, codigo: a.codigo, fechaAntes: a.fecha })) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Actualiza SOLO fecha_emision y/o fecha_pago. Regenera el PDF (pdf_path=NULL).
export async function updateFechas(id, { fechaEmision, fechaPago, arrastrarAnteriores = false, permitidas = null }) {
  if (arrastrarAnteriores && fechaEmision) {
    return updateFechasArrastrando(id, { fechaEmision, fechaPago, permitidas });
  }
  // La de emisión, en el orden del número (CRM#764, 24/11): una corrección no
  // puede dejar la 0040 con fecha anterior a la de la 0039.
  if (fechaEmision) {
    const { rows: [inv] } = await query('SELECT id, ano, serie, numero FROM invoices WHERE id = $1', [id]);
    if (inv?.numero != null) {
      await exigirFechaEnOrden({ query }, {
        ano: inv.ano, serie: inv.serie, numero: inv.numero, fecha: fechaEmision, excluirId: inv.id,
      });
    }
  }
  // Diego, 19/11/2026: quien tiene «Cambiar fechas» (admin y superadmin) corrige
  // las fechas también de una emitida. La ruta ya exige el permiso.
  const { rows } = await query(
    `UPDATE invoices
        SET fecha_emision = COALESCE($2::date, fecha_emision),
            fecha_pago    = COALESCE($3::date, fecha_pago),
            pdf_path = NULL, updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [id, fechaEmision || null, fechaPago || null]
  );
  return rows[0];
}

// Opción B: asocia una factura YA existente a una venta (conversión) del mismo
// proyecto. Reapunta también el lead de la factura al de la venta. Devuelve null
// si la conversión no existe o es de otro proyecto.
export async function asociarVenta(id, conversionId) {
  const { rows } = await query(
    `UPDATE invoices i
        SET conversion_id = c.id,
            lead_id = c.lead_id,
            updated_at = NOW()
       FROM conversions c
      WHERE i.id = $1 AND c.id = $2 AND c.project_id = i.project_id
      RETURNING i.*`,
    [id, conversionId]
  );
  return rows[0] || null;
}

// Proforma activa (no cancelada) ya emitida para una conversión. Evita duplicar
// proformas (y quemar correlativo fiscal) si se pulsa "Emitir proforma" dos veces.
export async function proformaActivaDeConversion(conversionId) {
  const { rows } = await query(
    `SELECT id, codigo FROM invoices
      WHERE conversion_id = $1 AND tipo = 'proforma' AND estado <> 'cancelada'
        -- Una proforma abonada entera queda anulada: ya no cuenta como activa.
        AND anulada_at IS NULL
      ORDER BY id ASC LIMIT 1`,
    [conversionId]
  );
  return rows[0] || null;
}

// ===== BORRADORES =====

// Qué le falta a una factura (borrador) para poder emitirse. Los campos
// cliente_* NOT NULL usan '—' como placeholder → cuenta como "falta".
const vacio = (v) => !v || String(v).trim() === '' || String(v).trim() === '—';

/*
  Lo mismo que `invoiceFaltantes`, en SQL, para el filtro «Faltan datos» de
  Facturas (CRM#1396): emitidas (no borrador, no anulada, no proforma) a las que
  les falta algo, o, si son nuevas (`corte` = NIF_ESTRICTO_DESDE), con un NIF que
  no vale (`nif_cliente_valido`, migración 372).
*/
const SQL_VACIO = (c) => `COALESCE(btrim(${c}), '') IN ('', '—')`;
export const SQL_FALTAN_DATOS = (corte) => `(i.tipo <> 'proforma' AND i.estado NOT IN ('borrador', 'cancelada') AND (
    ${SQL_VACIO('i.cliente_nombre')} OR ${SQL_VACIO('i.cliente_nif')} OR ${SQL_VACIO('i.cliente_direccion')}
    OR ${SQL_VACIO('i.cliente_ciudad')} OR ${SQL_VACIO('i.cliente_pais')}
    OR (btrim(COALESCE(i.cliente_pais, '')) ~* '(españa|espana|spain|^es$)' AND ${SQL_VACIO('i.cliente_cp')})
    OR jsonb_array_length(COALESCE(i.items, '[]'::jsonb)) = 0
    OR (i.created_at >= ${corte} AND NOT nif_cliente_valido(i.cliente_nif, i.cliente_pais))))`;

// `estricto`: el NIF tiene que valer, no basta con que no esté vacío (CRM#1396).
// Por defecto, solo en las facturas nuevas (Diego, 08/12: «para las nuevas, no
// las viejas»); al emitir un borrador se pide siempre, porque sale una nueva.
export function invoiceFaltantes(inv, { estricto = nifEstrictoPara(inv) } = {}) {
  const faltan = [];
  const esEspana = /españa|espana|spain|^es$/i.test(String(inv.cliente_pais || '').trim());
  if (vacio(inv.cliente_nombre)) faltan.push('nombre del cliente');
  if (vacio(inv.cliente_nif)) faltan.push('NIF/DNI del cliente');
  else if (estricto) {
    const motivo = motivoNifNoValido(inv.cliente_nif, inv.cliente_pais);
    if (motivo) faltan.push(`NIF/DNI del cliente válido (el que tiene ${motivo})`);
  }
  if (vacio(inv.cliente_direccion)) faltan.push('dirección fiscal');
  if (vacio(inv.cliente_ciudad)) faltan.push('ciudad');
  // El código postal solo se exige a clientes de España (los extranjeros no usan
  // el CP español; muchas facturas internacionales no lo llevan).
  if (esEspana && vacio(inv.cliente_cp)) faltan.push('código postal');
  if (vacio(inv.cliente_pais)) faltan.push('país');
  if (!Array.isArray(inv.items) || inv.items.length === 0) faltan.push('conceptos');
  return faltan;
}

// Numeración de un borrador SIN exigir completitud (uso interno del auto-emit
// por pago: el número se asigna igual; los datos que falten solo bloquean
// enviar/descargar la factura).
async function numerarBorrador(invoiceId) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: sel } = await client.query(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [invoiceId]);
    const inv = sel[0];
    if (!inv || inv.estado !== 'borrador') { await client.query('COMMIT'); return inv || null; }
    await exigirFacturacionActiva({ paymentId: inv.payment_id || null });
    const ano = anoEnMadrid();
    const serie = (inv.serie && inv.serie.trim()) || 'A';
    const numero = await nextNumero(client, inv.project_id, inv.issuer_id || null, ano, serie);
    const codigo = `${ano}/${String(numero).padStart(4, '0')}`;
    const { rows } = await client.query(
      `UPDATE invoices SET ano = $2, numero = $3, codigo = $4,
         fecha_emision = ${DIA_DE_HOY_SQL}, estado = 'emitida', updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [invoiceId, ano, numero, codigo]
    );
    await client.query('COMMIT');
    return rows[0];
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// AUTO-EMISIÓN AL REGISTRAR UN PAGO (spec owner 2026-07-15): en cuanto entra un
// pago, la conversión debe tener factura EMITIDA con su correlativo, guardada.
// Si había borrador → se numera tal cual. Si no había factura → se crea emitida
// con los datos de la conversión + lo que el lead tenga (faltantes = '—').
// Los datos incompletos NO bloquean la numeración, solo enviar/descargar.
const METODOS_PAGO_VALIDOS = ['transferencia', 'deposito', 'tarjeta', 'tarjeta_stripe', 'efectivo', 'bizum', 'paypal', 'fraccionado', 'otro'];

// Datos fiscales del cliente + snapshot de la conversión, para armar la factura.
async function _convDataParaFactura(conversionId) {
  const { rows } = await query(
    `SELECT c.*, l.nombre AS lead_nombre, l.email AS lead_email, l.telefono AS lead_telefono,
             l.identificacion_fiscal, l.direccion_fiscal, l.ciudad_fiscal, l.codigo_postal_fiscal, l.pais_fiscal,
             l.cliente_tipo, l.custom_fields,
             pr.nombre AS producto_catalogo
       FROM conversions c
       LEFT JOIN leads l ON l.id = c.lead_id
       LEFT JOIN products pr ON pr.id = c.producto_contratado_id
      WHERE c.id = $1`, [conversionId]);
  return rows[0] || null;
}

// Nombre del PROGRAMA para el concepto: prioriza el producto del catálogo
// (producto_contratado_id) sobre el texto libre (que a veces trae mal cargado el
// nombre del cliente).
function nombrePrograma(conv) {
  const cat = conv.producto_catalogo && String(conv.producto_catalogo).trim();
  if (cat) return cat;
  const txt = conv.producto_contratado && String(conv.producto_contratado).trim();
  return txt || 'programa';
}

function nombreClienteFactura(conv) {
  const razonSocial = conv.cliente_tipo === 'empresa'
    ? String(conv.custom_fields?.razon_social || '').trim()
    : '';
  return razonSocial || conv.lead_nombre || 'Cliente';
}

// Los datos del cliente de una factura por cobro: los de la ficha, como
// siempre, o los de la factura automatica (#452) si los hay.
function clienteDeLaFactura(conv, df = null) {
  if (df) {
    return {
      clienteNombre: df.nombre,
      clienteTipo: df.cliente_tipo || null,
      clienteNif: df.nif || undefined,
      clienteDireccion: df.direccion || undefined,
      clienteCiudad: df.ciudad || undefined,
      clienteCp: df.codigo_postal || undefined,
      clientePais: paisClienteFactura(df.pais, conv),
      clienteEmail: df.email || conv.lead_email || null,
    };
  }
  return {
    clienteNombre: nombreClienteFactura(conv),
    clienteTipo: conv.cliente_tipo || null,
    clienteNif: conv.identificacion_fiscal || undefined,
    clienteDireccion: conv.direccion_fiscal || undefined,
    clienteCiudad: conv.ciudad_fiscal || undefined,
    clienteCp: conv.codigo_postal_fiscal || undefined,
    clientePais: paisClienteFactura(conv.pais_fiscal, conv),
    clienteEmail: conv.lead_email || null,
  };
}

// Los datos fiscales que contestó el alumno en el formulario de la factura
// automatica (CRM#764), o los de su ficha ya validados el dia 7. Null si la venta
// no los tiene. Si la tabla aun no existe (una base sin la migracion 281), la
// factura sale como siempre, con la ficha.
async function datosDelAlumno(conversionId) {
  try {
    return await datosParaFacturar(conversionId);
  } catch (err) {
    logger.warn({ err: err.message, conversionId }, 'factura: no se pudieron leer los datos fiscales del alumno');
    return null;
  }
}

// LOS DATOS DE LA FACTURA ANTERIOR DE LA MISMA VENTA (#1249). La ficha puede
// estar sin rellenar aunque la primera factura ya saliera con NIF y direccion:
// la de la cuota siguiente los perdia. Si a la ficha le falta el NIF, o la
// direccion, se miran las facturas anteriores de ESTA venta, la ultima primero.
//
// Van juntos nombre, NIF y direccion, y nunca se mezclan dos personas:
//   · ficha sin NIF → los de la ultima factura con NIF valido, con su nombre;
//   · ficha con NIF → solo se completa con una factura de ese mismo NIF.
// Una anulada no sirve (pudo anularse por llevar mal los datos).
const sinDato = (v) => ['', '—', '-'].includes(String(v ?? '').trim());

async function completarConFacturaAnterior(conversionId, cliente) {
  const faltaNif = sinDato(cliente.clienteNif);
  if (!faltaNif && !sinDato(cliente.clienteDireccion)) return cliente;
  const { rows } = await query(
    `SELECT cliente_nombre, cliente_tipo, cliente_nif, cliente_direccion, cliente_ciudad,
            cliente_cp, cliente_pais, cliente_email
       FROM invoices
      WHERE conversion_id = $1 AND tipo = 'normal' AND numero IS NOT NULL
        AND estado <> 'cancelada' AND anulada_at IS NULL
      ORDER BY id DESC`, [conversionId]);
  const validas = rows.filter((f) => !sinDato(f.cliente_nif)
    && motivoNifNoValido(f.cliente_nif, f.cliente_pais) === null);
  const nif = faltaNif ? validas[0]?.cliente_nif : cliente.clienteNif;
  if (!nif) return cliente;
  const suyas = validas.filter((f) => normalizarNif(f.cliente_nif) === normalizarNif(nif));
  if (!suyas.length) return cliente;
  // La direccion se toma entera de una sola factura: calle, ciudad, CP y pais van juntos.
  const conDireccion = suyas.find((f) => !sinDato(f.cliente_direccion));
  const deLaFactura = (f) => ({
    clienteDireccion: f.cliente_direccion,
    clienteCiudad: sinDato(f.cliente_ciudad) ? undefined : f.cliente_ciudad,
    clienteCp: sinDato(f.cliente_cp) ? undefined : f.cliente_cp,
    clientePais: sinDato(f.cliente_pais) ? cliente.clientePais : f.cliente_pais,
  });
  // La ficha trae su NIF: solo le faltaba la direccion.
  if (!faltaNif) return conDireccion ? { ...cliente, ...deLaFactura(conDireccion) } : cliente;

  // El NIF sale de la factura: el nombre y la direccion, tambien. La direccion
  // de la ficha solo vale si es la misma persona: si paga una empresa, su NIF no
  // puede ir con la calle de la alumna.
  const [ultima] = suyas;
  const nombre = sinDato(ultima.cliente_nombre) ? cliente.clienteNombre : ultima.cliente_nombre;
  const igual = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const quien = {
    ...cliente,
    clienteNombre: nombre,
    clienteTipo: ultima.cliente_tipo || cliente.clienteTipo,
    clienteNif: ultima.cliente_nif,
    clienteEmail: ultima.cliente_email || cliente.clienteEmail,
  };
  if (conDireccion) return { ...quien, ...deLaFactura(conDireccion) };
  if (igual(nombre, cliente.clienteNombre)) return quien;
  return {
    ...quien,
    clienteDireccion: undefined, clienteCiudad: undefined, clienteCp: undefined,
    clientePais: sinDato(ultima.cliente_pais) ? undefined : ultima.cliente_pais,
  };
}

/*
  EL PAIS DEL CLIENTE, sin inventarlo. Diego, 23/11/2026: la 2026/1008 de
  ISEIE (Mariano, Buenos Aires) decia «..., España» al final de la direccion,
  y en el 360 habia 66 asi: si la ficha no traia pais se ponia 'España'. Ahora,
  el de la ficha; si no hay, el del prefijo del telefono (solo con «+» o «00»);
  si tampoco, nada, y la factura no dice pais.
*/
function paisClienteFactura(pais, conv) {
  const p = String(pais || '').trim();
  if (p) return p;
  return phoneToCountryName(telefonoClienteFactura(conv)) || undefined;
}

function telefonoClienteFactura(conv) {
  const telefonoFiscal = conv.cliente_tipo === 'empresa'
    ? String(conv.custom_fields?.telefono_facturacion || '').trim()
    : '';
  return telefonoFiscal || conv.lead_telefono || null;
}

// PROFORMA → FACTURA: convierte una proforma (número fiscal ya reservado) en
// factura definitiva con ESE MISMO número, por el TOTAL de la conversión. Así el
// correlativo fiscal queda continuo (el número reservado acaba siendo factura).
//
// Y CONSERVA SU FECHA. Antes tomaba la del cobro, y eso descolocaba la serie:
// la 2026/0065 de ICTESS es una proforma del 7/8; cobrada a finales de
// septiembre habria salido fechada detras de la 0066 a la 0085, con un numero
// menor y una fecha posterior. El numero se le dio el dia de la proforma, y
// numero y fecha van juntos. El cobro guarda su propia fecha en fecha_pago.
// Diego, 29/09, al pedir el boton «Cobrada».
//
// LOS DATOS DEL CLIENTE (CRM#764, 18/11). La proforma lleva los que puso una
// persona, y esos se respetan. Pero si se hizo sin NIF y el alumno ya dio sus
// datos fiscales en el formulario, la factura sale con los del alumno, enteros
// (nombre, NIF y direccion juntos: nunca un NIF de uno con el nombre de otro).
async function _convertirProformaEnFactura(prof, conv, paymentId, fechaPago, df = null) {
  const cliente = df && !normalizarNif(prof.cliente_nif) ? clienteDeLaFactura(conv, df) : null;
  const total = Number(conv.importe_total) || 0;
  const pagado = Number(conv.importe_pagado) || 0;
  const ivaPct = conv.iva_exento ? 0 : Number(conv.iva_pct ?? 21);
  const base = ivaPct > 0 ? Number((total / (1 + ivaPct / 100)).toFixed(2)) : total;
  const ivaImp = Number((total - base).toFixed(2));
  // Concepto con el formato fijo y el programa del catálogo (no el texto libre).
  const concepto = `Producto/servicio: servicio académico, ${nombrePrograma(conv)}`;
  const saldada = pagado >= total - 0.01;
  // El ítem lleva el precio BRUTO (con IVA incluido); el PDF ya lo pasa a neto para
  // que la línea cuadre con la base imponible (antes se guardaba el neto y el PDF lo
  // volvía a dividir → subtotal ≠ base imponible).
  // Con adicionales (la apostilla, CRM#1298), cada uno en su línea.
  const items = JSON.stringify(await lineasDeLaVentaEntera({ conversionId: conv.id, total, conceptoFormacion: concepto }));
  const { rows } = await query(
    `UPDATE invoices SET
       tipo = 'normal', estado = $2::text,
       fecha_pago = CASE WHEN $2::text = 'pagada' THEN $3::date ELSE NULL END,
       payment_id = COALESCE(payment_id, $4::int),
       items = $5::jsonb, base_imponible = $6::numeric, iva_pct = $7::numeric, iva_importe = $8::numeric,
       iva_incluido = true, total = $9::numeric, leyenda_iva = $10,
       -- El PDF guardado es el de la PROFORMA, con su sello de «documento sin
       -- validez fiscal». Si no se invalida aqui, el documento pasa a ser una
       -- factura de verdad pero quien lo descargue se lleva el papel viejo.
       pdf_path = NULL,
       cliente_nombre = COALESCE($11, cliente_nombre), cliente_tipo = COALESCE($12, cliente_tipo),
       cliente_nif = COALESCE($13, cliente_nif), cliente_direccion = COALESCE($14, cliente_direccion),
       cliente_ciudad = COALESCE($15, cliente_ciudad), cliente_cp = COALESCE($16, cliente_cp),
       cliente_pais = COALESCE($17, cliente_pais), cliente_email = COALESCE($18, cliente_email),
       updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [prof.id, saldada ? 'pagada' : 'emitida', fechaPago, paymentId, items, base, ivaPct, ivaImp, total,
     ivaPct === 0 ? 'Operación exenta de IVA conforme a la normativa aplicable.' : null,
     cliente?.clienteNombre || null, cliente?.clienteTipo || null, cliente?.clienteNif || null,
     cliente?.clienteDireccion || null, cliente?.clienteCiudad || null, cliente?.clienteCp || null,
     cliente?.clientePais || null, cliente?.clienteEmail || null]);
  return rows[0];
}

// La proforma de una venta que pasa a factura cuando se cobra: la ultima viva
// y ya numerada.
async function proformaQueSeConvierte(conversionId) {
  const { rows } = await query(
    `SELECT * FROM invoices
      WHERE conversion_id = $1 AND tipo = 'proforma'
        AND estado NOT IN ('cancelada', 'borrador') AND numero IS NOT NULL
        -- Ni una abonada entera (anulada): su abono ya la dejó a cero.
        AND anulada_at IS NULL
      ORDER BY id DESC LIMIT 1`,
    [conversionId]);
  return rows[0] || null;
}

/*
  ¿SE PUEDE COBRAR ESTA PROFORMA?

  El boton «Cobrada» apunta el cobro en la venta y luego convierte la proforma
  por el mismo camino que la cola (emitirFacturaDePago). Ese camino tiene
  salidas en las que el cobro se queda apuntado pero la proforma NO pasa a
  factura. Se miran antes de apuntar nada, para no dejar un cobro a medias.
  Devuelve null si se puede, o { code, texto } si no.
*/
export async function motivoParaNoCobrarProforma(prof, { importe, fecha }) {
  const vigente = await proformaQueSeConvierte(prof.conversion_id);
  if (!vigente || vigente.id !== prof.id) {
    return { code: 'OTRA_PROFORMA',
      texto: `La venta tiene otra proforma más reciente${vigente?.codigo ? ` (${vigente.codigo})` : ''}: es esa la que pasa a factura.` };
  }
  // Una factura de la venta por el mismo importe y sin cobro: el cobro se le
  // engancharia a ella y la proforma se quedaria como estaba.
  const { rows: huerfana } = await query(
    `SELECT codigo FROM invoices
      WHERE conversion_id = $1 AND payment_id IS NULL
        AND tipo = 'normal' AND estado <> 'cancelada' AND anulada_at IS NULL
        AND ABS(total - $2::numeric) < 0.01
      LIMIT 1`,
    [prof.conversion_id, importe]);
  if (huerfana[0]) {
    return { code: 'YA_HAY_FACTURA',
      texto: `La venta ya tiene la factura ${huerfana[0].codigo || ''} por ese importe: el cobro va con ella, no con la proforma.` };
  }
  // Cobros de antes de que la sociedad empezara a facturar no llevan factura.
  const { rows: antes } = await query(
    `SELECT to_char(MIN(f.fecha_emision), 'DD/MM/YYYY') AS desde
       FROM projects pr
       JOIN invoices f ON f.issuer_id = pr.sociedad_emisora_id
         AND f.tipo <> 'proforma' AND f.numero IS NOT NULL
      WHERE pr.id = $1
      GROUP BY pr.id
     HAVING COALESCE($2::date, ${DIA_DE_HOY_SQL}) < MIN(f.fecha_emision)`,
    [prof.project_id, fecha || null]);
  if (antes[0]) {
    return { code: 'ANTES_DEL_ARRANQUE',
      texto: `Esa fecha es anterior a la primera factura de la sociedad (${antes[0].desde}): ese cobro no lleva factura.` };
  }
  return null;
}

// ¿Es de esta gestora? La hizo ella, o es de su venta o de su cliente: lo mismo
// que le deja verla en el listado, mas la que escribio.
// `userId`: una persona o una lista (el equipo de una administradora).
export async function esProformaDe(userId, invoiceId) {
  const { rows } = await query(
    `SELECT 1 FROM invoices i
       LEFT JOIN conversions cv ON cv.id = i.conversion_id
       LEFT JOIN leads l ON l.id = COALESCE(i.lead_id, cv.lead_id)
      WHERE i.id = $1
        AND ${FACTURA_DE('$2')}`,
    [invoiceId, [].concat(userId).map(Number)]);
  return rows.length > 0;
}

// FACTURA POR PAGO (spec owner 2026-07-16): cada abono genera su propia factura
// por el MONTO PAGADO (no por el total del programa). El importe del pago se
// trata como BRUTO (IVA incluido); se desglosa base + IVA. Dedup por payment_id
// (índice único parcial) → reintentos/reejecuciones no duplican.
// EXCEPCIÓN: si la conversión tiene una PROFORMA (número reservado), el pago la
// convierte en factura con ese número, en vez de crear una factura nueva.
// `datosFiscales` (#452, gemela de CRM#764): la fila de `factura_datos_fiscales`
// con la que sale sola la factura automatica. Con ella, los datos del cliente son
// los que dio el alumno (o los de su ficha ya validados) y la factura queda
// marcada con `datos_fiscales_id`. Sin ella, todo como siempre.
export async function emitirFacturaDePago(conversionId, { paymentId, importe, saltarTotal = false, datosFiscales = null, confirmarDuplicada = false, fechaDelCobro = true, emitirConFechaDelCobro = false }, userId = null) {
  if (!conversionId || !paymentId) return null;
  const monto = Number(importe) || 0;
  if (monto <= 0) return null;

  const { rows: dup } = await query(
    `SELECT * FROM invoices WHERE payment_id = $1 AND estado <> 'cancelada' LIMIT 1`, [paymentId]);
  if (dup[0]) return dup[0];

  // A veces la factura se crea ANTES de vincular el cobro (p. ej. la admin la emite a
  // mano y luego se asocia el pago de Stripe). Si ya hay una factura de esta venta por
  // ese mismo importe y sin pago vinculado, se le engancha este pago en vez de emitir
  // otra: así queda vinculada y NO se duplica el importe facturado.
  //
  // Pero solo si ESTE cobro es el suyo (13/10, ver HUERFANA_ES_DE): una venta a
  // plazos tiene varios cobros del mismo importe, y la factura del pago inicial no
  // puede quedarse con la cuota de la semana siguiente.
  //
  // Y nunca una ANULADA (CRM#1230): al borrar el cobro de una factura anulada
  // esta se queda sin cobro, pero ya no respalda ningun dinero; engancharle el
  // cobro siguiente lo dejaria con una factura a cero.
  const { rows: huerfana } = await query(
    `SELECT h.* FROM invoices h
       JOIN conversion_payments cp ON cp.id = $3
      WHERE h.conversion_id = $1 AND h.payment_id IS NULL
        AND h.tipo = 'normal' AND h.estado <> 'cancelada' AND h.anulada_at IS NULL
        AND ABS(h.total - $2::numeric) < 0.01
        AND ${HUERFANA_ES_DE('h', 'cp')}
      ORDER BY h.id LIMIT 1`,
    [conversionId, monto, paymentId]
  );
  if (huerfana[0]) {
    const { rows: upd } = await query(
      `UPDATE invoices SET payment_id = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [huerfana[0].id, paymentId]
    );
    return upd[0] || huerfana[0];
  }

  const conv = await _convDataParaFactura(conversionId);
  if (!conv) return null;

  // Los datos fiscales que dio el alumno (CRM#764). La emisión automática los trae
  // en `datosFiscales`; cualquier otro camino (la cola, «Emitir hasta», la
  // pausa de la auditoría, «Cobrada» en una proforma, el cobro a mano) los
  // busca aquí. Así la factura sale SIEMPRE con lo que contestó, la emita quien
  // la emita (CRM#764, 18/11: desde la cola salía con la ficha, NIF «—»).
  const datosCliente = datosFiscales || await datosDelAlumno(conversionId);

  // Fecha real del cobro → la factura sale PAGADA con esa fecha (el dinero ya entró).
  const { rows: payRows } = await query(
    `SELECT cp.fecha, cp.metodo, cp.notas,
            sp.metadata AS stripe_metadata
       FROM conversion_payments cp
       LEFT JOIN stripe_payments sp ON sp.conversion_payment_id = cp.id
      WHERE cp.id = $1
      ORDER BY sp.id DESC NULLS LAST
      LIMIT 1`,
    [paymentId]
  );
  const fechaPago = payRows[0]?.fecha || null;
  const metodoPago = payRows[0]?.metodo || null;
  const notasPago = payRows[0]?.notas || null;
  const stripeMeta = payRows[0]?.stripe_metadata || {};
  const originalAmount = Number(stripeMeta.original_amount);
  const originalCurrency = String(stripeMeta.original_currency || '').toUpperCase();
  const foreignStripePayment = Number.isFinite(originalAmount)
    && originalAmount > 0
    && originalCurrency
    && originalCurrency !== 'EUR';

  // CRM-ISEIE#950/CRM#1336: si quien factura pide la fecha del cobro (en vez de
  // la de hoy), se usa SOLO si no deja la factura por detrás de la última de la
  // serie — mismo margen que «Cambiar fechas» (margenDeFecha, CRM#1318), mirado
  // hacia delante para el número que tocaría ahora. Si no cabe, sale con hoy,
  // igual que siempre.
  let fechaEmisionDeseada = null;
  if (emitirConFechaDelCobro && fechaPago) {
    const { ano: anoSerie, serie: serieActual } = await margenParaProximoNumero(conv.project_id);
    fechaEmisionDeseada = await fechaParaNumeroNuevo({ query }, { ano: anoSerie, serie: serieActual, fechaBorrador: fechaPago });
  }

  // No auto-facturar pagos ANTERIORES al inicio de facturación de la sociedad (su
  // primera factura emitida). Evita facturas retroactivas de cobros previos al
  // arranque. Si la sociedad aún no factura, no bloquea (permite el primer arranque).
  if (fechaPago) {
    const { rows: chk } = await query(
      `SELECT 1 FROM projects pr
         JOIN invoices f ON f.issuer_id = pr.sociedad_emisora_id
           AND f.tipo <> 'proforma' AND f.numero IS NOT NULL
        WHERE pr.id = $1
        GROUP BY pr.id
       HAVING $2::date < MIN(f.fecha_emision)`, [conv.project_id, fechaPago]);
    if (chk.length) return null;
  }

  // ¿La conversión tiene una PROFORMA? → convertirla en factura (por el total, con
  // su número reservado). El correlativo fiscal queda continuo.
  // Solo una proforma CON numero: la que una gestora deja esperando aprobacion es
  // un borrador sin numero, y convertirla daria una factura sin numero.
  const prof = await proformaQueSeConvierte(conversionId);
  // Una proforma lleva los datos que puso una persona: la convierte una persona.
  if (prof && datosFiscales) {
    throw new AppError('Esta venta tiene una proforma: se convierte desde la cola.', 409, 'TIENE_PROFORMA');
  }
  if (prof) {
    // Pasar la proforma a factura tambien es emitir (#765).
    await exigirFacturacionActiva({ paymentId });
    return await _convertirProformaEnFactura(prof, conv, paymentId, fechaPago, datosCliente);
  }

  // ¿Ya hay una factura por el TOTAL de la conversión (ex-proforma o completa)?
  // No se crea otra por pago: solo se marca pagada cuando la venta queda saldada.
  //
  // Una ANULADA no cubre nada (CRM#1230): tras anular la factura del total y
  // borrar su cobro, el cobro bueno se quedaba sin factura y «Generar factura»
  // (o la factura automática) devolvía la anulada. Lo mismo en las tres
  // consultas de abajo y en VENTA_YA_FACTURADA_LO_CUBRE.
  const { rows: facTot } = await query(
    `SELECT id, numero, estado FROM invoices WHERE conversion_id = $1 AND tipo = 'normal' AND estado <> 'cancelada'
       AND anulada_at IS NULL
       AND total >= (SELECT importe_total FROM conversions WHERE id = $1) - 0.01 ORDER BY id DESC LIMIT 1`,
    [conversionId]);
  // Salvo que la venta ya se facture COBRO A COBRO (Diego, 20/11/2026): si alguna
  // cuota ya tiene su factura propia (ligada a su cobro y por menos que la venta),
  // cada cobro lleva la suya aunque otra factura diga el total. Pasó con Laura
  // (Psiko): la 0136 por los 950 € al entrar la inicial, la 0224 de la cuota 1, y la
  // cuota 2, cobrada por Stripe, se quedaba sin factura y fuera de la cola.
  const { rows: porCobro } = facTot[0] ? await query(
    `SELECT 1 FROM invoices WHERE conversion_id = $1 AND tipo = 'normal' AND estado <> 'cancelada'
       AND anulada_at IS NULL
       AND payment_id IS NOT NULL AND total < (SELECT importe_total FROM conversions WHERE id = $1) - 0.01 LIMIT 1`,
    [conversionId]) : { rows: [] };
  if (facTot[0] && !porCobro.length) {
    // Pero solo si lo ya facturado cubre lo realmente cobrado.
    //
    // Si el total apuntado en la venta se quedo corto, esa primera factura pasa
    // el listón y toda cuota posterior se da por facturada sin estarlo: el cobro
    // se queda en la cola para siempre y quien pulsa "generar factura" recibe de
    // vuelta la factura vieja, con lo que la pantalla dice que se genero una que
    // no existe.
    const { rows: [cuadre] } = await query(
      `SELECT (SELECT COALESCE(sum(total), 0) FROM invoices
                WHERE conversion_id = $1 AND tipo = 'normal' AND estado <> 'cancelada'
                  AND anulada_at IS NULL) AS facturado,
              (SELECT COALESCE(sum(importe), 0) FROM conversion_payments
                WHERE conversion_id = $1) AS cobrado`,
      [conversionId]);
    const cubierto = Number(cuadre.facturado) + 0.01 >= Number(cuadre.cobrado);
    if (cubierto) {
      const saldada = Number(conv.importe_pagado) >= Number(conv.importe_total) - 0.01;
      if (saldada && facTot[0].estado !== 'pagada') { try { await markPaid(facTot[0].id, fechaPago); } catch { /* noop */ } }
      return facTot[0];
    }
    // Hay dinero cobrado que ninguna factura recoge. No se emite a ciegas: puede
    // ser que el total de la venta este corto, o que el cobro este duplicado.
    // Se dice cual es el descuadre y se deja decidir a quien factura (`saltarTotal`).
    if (!saltarTotal) {
      throw new AppError(
        `Esta venta ya tiene la factura nº ${facTot[0].numero} y entre todas suman `
        + `${Number(cuadre.facturado).toFixed(2)} €, pero lleva cobrados `
        + `${Number(cuadre.cobrado).toFixed(2)} €. O el total de la venta se quedo corto, `
        + `o ese cobro esta duplicado. Revisalo antes de facturar.`,
        409, 'TOTAL_CORTO');
    }
  }

  // Servicios académicos: exentos de IVA. La factura sale sin IVA (base = monto).
  const ivaPct = 0;
  const base = monto;
  const ivaImporte = 0;
  // Concepto FIJO: "Producto/servicio: servicio académico, <programa>". Si el pago
  // es una cuota (notas "Cuota N") → "...mensualidad N de <programa>".
  const prog = nombrePrograma(conv);
  const mCuota = /cuota\s*(\d+)/i.exec(String(notasPago || ''));
  const conceptoBase = mCuota
    ? `Producto/servicio: servicio académico, mensualidad ${mCuota[1]} de ${prog}`
    : `Producto/servicio: servicio académico, ${prog}`;
  const concepto = foreignStripePayment
    ? `${conceptoBase} (${originalAmount.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${originalCurrency}; liquidación neta Stripe: ${monto.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR)`
    : conceptoBase;

  const inv = await create({
    projectId: conv.project_id,
    conversionId,
    paymentId,
    // La fecha del cobro, si se pidió y la serie lo permite (ver más arriba);
    // si no, `create` pone la de hoy, como siempre.
    fechaEmision: fechaEmisionDeseada,
    // El aviso de posible duplicada (CRM-ISEIE#500) vale tambien aqui. Desde lan aqui. Desde la
    // cola, quien factura lo confirma; la emision automatica no confirma nunca,
    // asi que no emite y el cobro se queda en la cola con ese motivo.
    confirmarDuplicada,
    leadId: conv.lead_id,
    // Fecha de emisión = la del COBRO (Diego, 09/12/2026), salga sola (Stripe,
    // factura automática, cola de la pausa) o la emita una persona desde la
    // cola, aunque el pago se registre días después. Si es anterior a la última
    // de la serie, la de esa última, y se avisa (`aviso_fecha`). La proforma no
    // pasa por aquí: lleva la fecha del día en que se hace.
    fechaSiCabe: fechaDelCobro ? fechaPago : null,
    // Lo que dio el alumno manda. Si sale con la ficha y le falta algo, la
    // factura anterior de la misma venta (#1249).
    ...(datosCliente ? clienteDeLaFactura(conv, datosCliente)
      : await completarConFacturaAnterior(conversionId, clienteDeLaFactura(conv))),
    clienteTelefono: telefonoClienteFactura(conv),
    // Con adicionales (la apostilla, CRM#1298) el cobro sale desglosado en sus
    // líneas; el IVA, uno solo para toda la factura, como siempre.
    items: await lineasDeLaFactura({ conversionId, monto: base, conceptoFormacion: concepto, paymentId }),
    baseImponible: base,
    ivaPct,
    ivaImporte,
    ivaIncluido: false,
    total: monto,
    notas: foreignStripePayment
      ? `Cobro internacional: ${originalAmount.toFixed(2)} ${originalCurrency}. Importe neto liquidado por Stripe: ${monto.toFixed(2)} EUR.`
      : null,
    leyendaIva: 'Operación exenta de IVA conforme a la normativa aplicable.',
    // Método REAL del pago (el que eligió el usuario al cobrar). 'fraccionado' es
    // el PLAN de la venta, no un método: si el pago no trae método, cae a Tarjeta.
    metodoPago: (metodoPago && METODOS_PAGO_VALIDOS.includes(metodoPago)) ? metodoPago
      : conv.metodo_pago === 'fraccionado' ? 'tarjeta'
      : (METODOS_PAGO_VALIDOS.includes(conv.metodo_pago) ? conv.metodo_pago : 'otro'),
  }, userId);
  // Un pago recibido → factura PAGADA (no 'emitida'), con la fecha del cobro.
  if (inv?.id) {
    try { await markPaid(inv.id, fechaPago); inv.estado = 'pagada'; inv.fecha_pago = fechaPago; } catch { /* no bloqueante */ }
  }
  // Salio sola (#452): queda dicho en la factura, con que datos. Solo la
  // automatica: la que emite una persona con los datos del alumno no «salio sola».
  if (inv?.id && datosFiscales?.id) {
    await query('UPDATE invoices SET datos_fiscales_id = $2 WHERE id = $1', [inv.id, datosFiscales.id]);
    inv.datos_fiscales_id = datosFiscales.id;
  }
  return inv;
}

// LEGACY (compat): auto-emisión "1 factura por conversión al total". Se conserva
// para llamadas sin info de pago. El flujo nuevo usa emitirFacturaDePago.
export async function autoEmitirPorPago(conversionId, userId = null) {
  if (!conversionId) return null;
  const existing = await findByConversion(conversionId);
  if (existing && existing.estado !== 'cancelada') {
    if (existing.estado === 'borrador') return await numerarBorrador(existing.id);
    return existing; // ya numerada
  }
  const conv = await _convDataParaFactura(conversionId);
  if (!conv) return null;

  const { rows: itemRows } = await query(
    `SELECT descripcion, cantidad, precio_unitario FROM conversion_items WHERE conversion_id = $1 ORDER BY orden`,
    [conversionId]);
  const items = itemRows.length
    ? itemRows.map((it) => ({ descripcion: it.descripcion, cantidad: Number(it.cantidad) || 1, precio_unitario: Number(it.precio_unitario) || 0 }))
    : [{ descripcion: conv.producto_contratado || 'Servicio', cantidad: 1, precio_unitario: Number(conv.importe_total) || 0 }];

  const ivaPct = conv.iva_exento ? 0 : Number(conv.iva_pct ?? 21);
  return await create({
    projectId: conv.project_id,
    conversionId,
    leadId: conv.lead_id,
    clienteNombre: nombreClienteFactura(conv),
    clienteTipo: conv.cliente_tipo || null,
    clienteNif: conv.identificacion_fiscal || undefined,
    clienteDireccion: conv.direccion_fiscal || undefined,
    clienteCiudad: conv.ciudad_fiscal || undefined,
    clienteCp: conv.codigo_postal_fiscal || undefined,
    clientePais: paisClienteFactura(conv.pais_fiscal, conv),
    clienteEmail: conv.lead_email || null,
    clienteTelefono: telefonoClienteFactura(conv),
    items,
    baseImponible: Number(conv.base_imponible ?? conv.importe_total) || 0,
    ivaPct,
    ivaImporte: Number(conv.iva_importe ?? 0) || 0,
    ivaIncluido: !!conv.iva_incluido,
    total: Number(conv.importe_total) || 0,
    leyendaIva: ivaPct === 0 ? 'Operación exenta de IVA conforme a la normativa aplicable.' : null,
    // 'fraccionado' es el PLAN de la venta, no el método de un pago concreto: la
    // factura del pago usa el método real (por defecto Tarjeta en pagos online).
    metodoPago: conv.metodo_pago === 'fraccionado' ? 'tarjeta'
      : (METODOS_PAGO_VALIDOS.includes(conv.metodo_pago) ? conv.metodo_pago : 'otro'),
  }, userId);
}

// Completar datos fiscales del cliente en una factura YA emitida (que salió
// numerada con datos incompletos por el auto-emit). No toca la numeración.
export async function completarDatosCliente(id, patch = {}) {
  const inv = await findById(id);
  if (!inv) throw new AppError('Factura no encontrada', 404, 'INVOICE_NOT_FOUND');
  if (inv.estado === 'cancelada') throw new AppError('La factura está cancelada', 400, 'INVOICE_CANCELLED');
  exigirNifEscrito(patch.clienteNif, inv.cliente_nif, patch.clientePais ?? inv.cliente_pais);
  // Emitida (CRM#793): se rellena lo que le falta —la auto-emitida al cobrar sale
  // sin NIF ni dirección—, pero lo que ya tiene no se cambia.
  if (esFacturaEmitida(inv)) {
    const COLS = {
      clienteNombre: 'cliente_nombre', clienteNif: 'cliente_nif', clienteDireccion: 'cliente_direccion',
      clienteCiudad: 'cliente_ciudad', clienteCp: 'cliente_cp', clientePais: 'cliente_pais',
      clienteEmail: 'cliente_email', clienteTelefono: 'cliente_telefono',
    };
    // Un NIF de relleno («0000», «00000000T») o que no vale cuenta como que
    // falta (CRM#1396): si no, la factura no se podría ni enviar ni arreglar.
    const leFalta = (col) => vacio(inv[col])
      || (col === 'cliente_nif' && motivoNifNoValido(inv.cliente_nif, inv.cliente_pais) !== null);
    const cambia = Object.entries(COLS).filter(([k, col]) => patch[k] !== undefined
      && !leFalta(col) && String(patch[k] ?? '').trim() !== String(inv[col]).trim());
    if (cambia.length) {
      throw new AppError(
        `La factura ${inv.codigo || ''} ya está emitida: se pueden rellenar los datos que le faltan, `
        + 'pero no cambiar los que ya tiene. Si están mal, anúlala indicando el motivo y emite otra.',
        409, 'FACTURA_EMITIDA');
    }
  }
  const merged = {
    cliente_nombre: patch.clienteNombre ?? inv.cliente_nombre,
    cliente_nif: patch.clienteNif ?? inv.cliente_nif,
    cliente_direccion: patch.clienteDireccion ?? inv.cliente_direccion,
    cliente_ciudad: patch.clienteCiudad ?? inv.cliente_ciudad,
    cliente_cp: patch.clienteCp ?? inv.cliente_cp,
    cliente_pais: patch.clientePais ?? inv.cliente_pais,
    cliente_email: patch.clienteEmail ?? inv.cliente_email,
    cliente_telefono: patch.clienteTelefono ?? inv.cliente_telefono,
  };
  const { rows } = await query(
    `UPDATE invoices SET cliente_nombre=$2, cliente_nif=$3, cliente_direccion=$4, cliente_ciudad=$5,
        cliente_cp=$6, cliente_pais=$7, cliente_email=$8, cliente_telefono=$9,
        pdf_path = NULL, updated_at = NOW()
      WHERE id = $1 RETURNING *`,
    [id, merged.cliente_nombre, merged.cliente_nif, merged.cliente_direccion, merged.cliente_ciudad,
     merged.cliente_cp, merged.cliente_pais, merged.cliente_email, merged.cliente_telefono]
  );
  if (inv.lead_id) {
    await query(
      `UPDATE leads SET
         identificacion_fiscal = COALESCE(NULLIF($1,'—'), identificacion_fiscal),
         direccion_fiscal      = COALESCE(NULLIF($2,'—'), direccion_fiscal),
         ciudad_fiscal         = COALESCE(NULLIF($3,'—'), ciudad_fiscal),
         codigo_postal_fiscal  = COALESCE(NULLIF($4,'—'), codigo_postal_fiscal),
         pais_fiscal           = COALESCE(NULLIF($5,'—'), pais_fiscal),
         updated_at = NOW()
       WHERE id = $6`,
      [merged.cliente_nif, merged.cliente_direccion, merged.cliente_ciudad, merged.cliente_cp, merged.cliente_pais, inv.lead_id]
    );
  }
  return rows[0];
}

// Validar y emitir un borrador: completa datos del cliente (si vienen), exige
// que no falte nada, y RECIÉN AHÍ asigna numero/codigo (correlativo fiscal).
export async function emitirBorrador(id, patch = {}) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: sel } = await client.query(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [id]);
    const inv = sel[0];
    if (!inv) throw new AppError('Factura no encontrada', 404, 'INVOICE_NOT_FOUND');
    if (inv.estado !== 'borrador') throw new AppError('Solo un borrador se puede emitir', 400, 'NOT_DRAFT');

    // Completar datos del cliente que vengan en el patch (camelCase del frontend).
    const merged = {
      cliente_nombre: patch.clienteNombre ?? inv.cliente_nombre,
      cliente_nif: patch.clienteNif ?? inv.cliente_nif,
      cliente_direccion: patch.clienteDireccion ?? inv.cliente_direccion,
      cliente_ciudad: patch.clienteCiudad ?? inv.cliente_ciudad,
      cliente_cp: patch.clienteCp ?? inv.cliente_cp,
      cliente_pais: patch.clientePais ?? inv.cliente_pais,
      cliente_email: patch.clienteEmail ?? inv.cliente_email,
      cliente_telefono: patch.clienteTelefono ?? inv.cliente_telefono,
    };
    // Sin DNI/NIF se emite (Diego, 09/12/2026): no bloquea el trabajo, solo que
    // la factura salga hacia el cliente (nif-para-salir.js). Uno mal escrito
    // ahora sí se rechaza, como en cualquier formulario (CRM#1396, punto 2).
    exigirNifEscrito(patch.clienteNif, inv.cliente_nif, merged.cliente_pais);
    // Ni el DNI ni la dirección paran la emisión (Diego, 09/12/2026): solo el
    // nombre y los conceptos. Lo demás bloquea descargarla o enviarla.
    const faltan = invoiceFaltantes({ ...inv, ...merged }, { estricto: true })
      .filter((f) => f === 'nombre del cliente' || f === 'conceptos');
    if (faltan.length > 0) {
      throw new AppError(`No se puede emitir. Falta: ${faltan.join(', ')}.`, 400, 'DRAFT_INCOMPLETE');
    }

    // La misma regla que al crearla: un borrador de una venta tampoco sale por
    // mas de lo cobrado. El borrador no cuenta en lo facturado (aun no lo esta).
    // En otra divisa, `total` esta en euros solo si se dio su importe en euros
    // (`total_divisa` puesto); si no, no hay con que comparar.
    if (inv.tipo === 'normal' && inv.conversion_id && !patch.permitirMasDeLoCobrado
        && (!inv.moneda || inv.moneda === 'EUR' || inv.total_divisa != null)) {
      const cuadre = await cuadreDeVenta(inv.conversion_id);
      const motivo = cuadre && motivoParaNoFacturarDeMas({
        total: inv.total, base: inv.base_imponible, ivaPct: inv.iva_pct,
        ivaIncluido: inv.iva_incluido, ...cuadre,
      });
      if (motivo) throw new AppError(motivo, 409, 'MAS_QUE_LO_COBRADO');
    }

    // Y la misma que al crearla: ¿hay ya una factura igual de este cliente? Con
    // los datos ya completados y sin contarse a si misma (CRM-ISEIE#500).
    if (inv.tipo === 'normal') {
      await frenarSiPosibleDuplicada({
        nombre: merged.cliente_nombre, nif: merged.cliente_nif, total: inv.total,
        fecha: inv.fecha_emision || null, conversionId: inv.conversion_id || null, excluirId: inv.id,
      }, { confirmada: vieneConfirmada(patch), exec: (sql, params) => client.query(sql, params) });
    }

    // Gating fiscal del emisor (igual que en create): NIF inválido bloquea.
    if (inv.issuer_id) {
      const r = await client.query(`SELECT * FROM invoice_issuers WHERE id = $1`, [inv.issuer_id]);
      const fiscal = issuerFiscalStatus(r.rows[0]);
      if (!fiscal.ready) {
        throw new AppError(
          `No se puede emitir: el CIF/NIF de la sociedad emisora no tiene formato válido. Corrígelo en Configuración → Empresas emisoras.`,
          400, 'ISSUER_NIF_INVALID');
      }
    }

    // Con la facturacion pausada por la auditoria no se emite (#765).
    await exigirFacturacionActiva({ paymentId: inv.payment_id || null });

    // Numeración fiscal AHORA (el borrador nunca consumió número).
    // Respeta un número YA reservado (borrador con hueco reservado, p.ej. 0612);
    // si no tenía, asigna el siguiente de la secuencia.
    const ano = inv.numero != null ? inv.ano : anoEnMadrid();
    const serie = (inv.serie && inv.serie.trim()) || 'A';
    const numero = inv.numero != null ? inv.numero : await nextNumero(client, inv.project_id, inv.issuer_id || null, ano, serie);
    const codigo = inv.codigo || `${ano}/${String(numero).padStart(4, '0')}`;
    // Con número reservado conserva su fecha. Con número NUEVO, la suya solo si
    // no va por detrás de la última de la serie; si no, hoy: un borrador
    // guardado el día 10 y emitido el 24 salía con fecha del 10 y el número del
    // 24 (CRM#764, 24/11). Y en los dos casos, en el orden del número.
    const fecha = inv.numero != null
      ? (inv.fecha_emision || new Date())
      : await fechaParaNumeroNuevo(client, { ano, serie, fechaBorrador: inv.fecha_emision || null });
    await exigirFechaEnOrden(client, {
      ano, serie, numero, excluirId: inv.id,
      fecha: fecha instanceof Date ? null : fecha,
    });

    const { rows } = await client.query(
      `UPDATE invoices SET
         cliente_nombre = $2, cliente_nif = $3, cliente_direccion = $4,
         cliente_ciudad = $5, cliente_cp = $6, cliente_pais = $7,
         cliente_email = $8, cliente_telefono = $9,
         ano = $10, numero = $11, codigo = $12,
         fecha_emision = $13, estado = 'emitida', updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id, merged.cliente_nombre, merged.cliente_nif, merged.cliente_direccion,
       merged.cliente_ciudad, merged.cliente_cp, merged.cliente_pais,
       merged.cliente_email, merged.cliente_telefono,
       ano, numero, codigo, fecha]
    );

    // Persistir datos fiscales en el lead para próximas facturas.
    if (inv.lead_id) {
      await client.query(
        `UPDATE leads SET
           identificacion_fiscal = COALESCE(NULLIF($1,'—'), identificacion_fiscal),
           direccion_fiscal      = COALESCE(NULLIF($2,'—'), direccion_fiscal),
           ciudad_fiscal         = COALESCE(NULLIF($3,'—'), ciudad_fiscal),
           codigo_postal_fiscal  = COALESCE(NULLIF($4,'—'), codigo_postal_fiscal),
           pais_fiscal           = COALESCE(NULLIF($5,'—'), pais_fiscal),
           updated_at = NOW()
         WHERE id = $6`,
        [merged.cliente_nif, merged.cliente_direccion, merged.cliente_ciudad,
         merged.cliente_cp, merged.cliente_pais, inv.lead_id]
      );
    }

    await client.query('COMMIT');
    return rows[0];
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Un cobro es «de Stripe» cuando tiene enganchado un cargo de Stripe cobrado:
// entonces su importe es el que cobro Stripe, dinero real, y nada de la factura
// lo cambia (15/10, venta 643 de MultiCRM). Un cobro apuntado a mano no entra
// aqui aunque diga «tarjeta_stripe»: ese importe lo tecleo una persona.
const ES_COBRO_DE_STRIPE = (cp) => `EXISTS (
          SELECT 1 FROM stripe_payments sp
           WHERE sp.conversion_payment_id = ${cp}.id AND sp.status = 'succeeded')`;

/** El cobro de una factura: su importe y si entro por Stripe. Null si no tiene. */
export async function cobroDeLaFactura(invoiceId) {
  const { rows: [r] } = await query(
    `SELECT cp.id, cp.importe, ${ES_COBRO_DE_STRIPE('cp')} AS de_stripe
       FROM invoices i
       JOIN conversion_payments cp ON cp.id = i.payment_id
      WHERE i.id = $1`,
    [invoiceId]
  );
  return r ? { id: r.id, importe: Number(r.importe), deStripe: !!r.de_stripe } : null;
}

// Edición COMPLETA de una factura en BORRADOR (solo admin/superadmin vía ruta).
// Permite cambiar cliente, conceptos, importes, fecha, emisor, moneda… Nunca toca
// una factura ya emitida (fiscalmente inmutable). Los importes llegan ya
// recalculados server-side desde el controller.
export async function updateBorrador(id, data, { soloBorrador = true } = {}) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: sel } = await client.query(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [id]);
    const inv = sel[0];
    if (!inv) throw new AppError('Factura no encontrada', 404, 'INVOICE_NOT_FOUND');
    exigirNifEscrito(data.clienteNif, inv.cliente_nif, data.clientePais ?? inv.cliente_pais);
    // Ni el importe, ni el número, ni el cliente, ni la fecha de una emitida
    // (CRM#793, Diego 18/11/2026). Borradores y proformas, como siempre.
    // Diego, 19/11/2026: «editar las facturas en general» para admin y superadmin.
    // La corrección (soloBorrador=false, ruta /corregir con su permiso) vuelve a
    // dejar corregir una emitida; la edición de borrador sigue sin tocarlas.
    if (soloBorrador) exigirNoEmitida(inv, 'cambiar');
    // soloBorrador=false → corrección admin de una factura ya emitida/pagada
    // (mantiene su número fiscal; se usa para enmendar datos/IVA/concepto).
    if (soloBorrador && inv.estado !== 'borrador') throw new AppError('Solo se pueden editar facturas en borrador (una factura emitida es inmutable).', 400, 'NOT_DRAFT');

    // EL NUMERO DE FACTURA se puede cambiar.
    //
    // Diego, 19/09: «LA GESTORA TIENE QUE PODER CAMBIAR EL NUMERO DE FACTURA».
    //
    // La pantalla ya lo mandaba —InvoiceCreatePage manda numero en el cuerpo—
    // pero esta consulta no guardaba ni numero ni codigo. El servidor respondia
    // «guardado», guardaba lo demas y tiraba el numero sin decir nada: la
    // gestora lo cambiaba, recargaba, y seguia saliendo el viejo. Un descarte
    // silencioso es peor que un error, porque nadie sabe que hay que avisar.
    //
    // Se apoya en reservarNumero, que toma el cerrojo de la serie y, si el
    // numero ya esta cogido, dice QUIEN lo tiene. Un numero repetido en una
    // serie fiscal no es un aviso, es un problema.
    //
    // Solo para facturas YA numeradas: un borrador coge su numero al emitirse,
    // y adelantarlo aqui chocaria con ese momento.
    let numeroFinal = inv.numero;
    let codigoFinal = inv.codigo;
    if (inv.numero != null && data.numero != null && Number(data.numero) !== Number(inv.numero)) {
      numeroFinal = await reservarNumero(client, inv.project_id, inv.issuer_id, inv.ano, inv.serie, data.numero);
      // El prefijo se conserva tal cual: la serie PRO numera «PRO-2026/0032»,
      // y las demas «2026/0126». Se reemplaza solo la cola.
      const prefijo = String(inv.codigo || '').replace(/\d{4}\/\d+$/, '');
      codigoFinal = prefijo + inv.ano + '/' + String(numeroFinal).padStart(4, '0');
    }

    // Y LA FECHA, EN SU SITIO (Diego, 14/12/2026: subirla de número para abrir
    // huecos, sí, «mientras cumplan las fechas y numeración»). Si cambia el
    // número o la fecha de una factura numerada, la fecha tiene que caber entre
    // la anterior y la siguiente de la serie: la misma regla de «Cambiar fecha».
    // Antes solo lo avisaba la pantalla; el servidor guardaba lo que le llegara.
    // Si no cambia ninguna de las dos, no se mira: corregir el NIF de una factura
    // vieja no puede fallar por cómo estén las de alrededor.
    if (inv.numero != null && (numeroFinal !== inv.numero || data.fechaEmision)) {
      const { rows: [hoyEs] } = await client.query(
        'SELECT fecha_emision::date::text AS f FROM invoices WHERE id = $1', [id]);
      const fechaNueva = data.fechaEmision ? String(data.fechaEmision).slice(0, 10) : null;
      const cambiaFecha = !!fechaNueva && fechaNueva !== hoyEs?.f;
      if (numeroFinal !== inv.numero || cambiaFecha) {
        await exigirFechaEnOrden(client, {
          ano: inv.ano, serie: inv.serie, numero: numeroFinal,
          fecha: fechaNueva || hoyEs?.f || null, excluirId: id,
        });
      }
    }

    // Snapshot del emisor si cambia; si no, conserva el actual.
    let iss = { id: inv.issuer_id, razon_social: inv.issuer_razon_social, nif: inv.issuer_nif, direccion: inv.issuer_direccion, ciudad: inv.issuer_ciudad, cp: inv.issuer_cp, pais: inv.issuer_pais };
    if (data.issuerId && data.issuerId !== inv.issuer_id) {
      const r = await client.query(`SELECT * FROM invoice_issuers WHERE id = $1`, [data.issuerId]);
      if (r.rows[0]) { const e = r.rows[0]; iss = { id: e.id, razon_social: e.razon_social, nif: e.nif, direccion: e.direccion, ciudad: e.ciudad, cp: e.cp, pais: e.pais }; }
    }
    const g = (k, d) => (data[k] !== undefined ? data[k] : d);
    const { rows } = await client.query(
      `UPDATE invoices SET
         cliente_nombre=$2, cliente_nif=$3, cliente_direccion=$4, cliente_ciudad=$5, cliente_cp=$6, cliente_pais=$7,
         cliente_email=$8, cliente_telefono=$9,
         items=$10, base_imponible=$11, iva_pct=$12, iva_importe=$13, iva_incluido=$14, total=$15,
         fecha_emision=$16, notas=$17, metodo_pago=$18, pie_pago=$19, leyenda_iva=$20, moneda=$21,
         issuer_id=$22, issuer_razon_social=$23, issuer_nif=$24, issuer_direccion=$25, issuer_ciudad=$26, issuer_cp=$27, issuer_pais=$28,
         project_id=$29, total_divisa=$30,
         -- Faltaba, y era invisible: cambiar de persona fisica a empresa se
         -- guardaba en la pantalla pero no en la factura, asi que el PDF seguia
         -- saliendo con nombre y apellidos.
         cliente_tipo=$31, numero=$32, codigo=$33, updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [id,
       g('clienteNombre', inv.cliente_nombre), g('clienteNif', inv.cliente_nif), g('clienteDireccion', inv.cliente_direccion),
       g('clienteCiudad', inv.cliente_ciudad), g('clienteCp', inv.cliente_cp), g('clientePais', inv.cliente_pais),
       g('clienteEmail', inv.cliente_email), g('clienteTelefono', inv.cliente_telefono),
       JSON.stringify(g('items', inv.items)), g('baseImponible', inv.base_imponible), g('ivaPct', inv.iva_pct),
       g('ivaImporte', inv.iva_importe), g('ivaIncluido', inv.iva_incluido), g('total', inv.total),
       g('fechaEmision', inv.fecha_emision), g('notas', inv.notas), g('metodoPago', inv.metodo_pago),
       g('piePago', inv.pie_pago), g('leyendaIva', inv.leyenda_iva), g('moneda', inv.moneda),
       iss.id, iss.razon_social, iss.nif, iss.direccion, iss.ciudad, iss.cp, iss.pais,
       g('projectId', inv.project_id),
       g('totalDivisa', inv.total_divisa),
       g('clienteTipo', inv.cliente_tipo), numeroFinal, codigoFinal]);
    // Movida a otro número (un hueco): si era la última, el contador vuelve al
    // más alto que queda, o la siguiente se saltaba su número (09/12/2026: la
    // 0351 pasó a la 0348 y el contador se quedó en 351).
    if (numeroFinal !== inv.numero) {
      const { rows: mx } = await client.query(
        `SELECT COALESCE(MAX(numero), 0) AS m FROM invoices WHERE ano = $1 AND serie = $2`, [inv.ano, inv.serie]);
      await client.query(
        `UPDATE invoice_sequences SET ultimo_numero = $1
          WHERE ano = $2 AND serie = $3 AND ultimo_numero > $1`,
        [mx[0].m, inv.ano, inv.serie]);
    }
    // Corrección de una emitida: invalida el PDF cacheado para que se regenere
    // con los datos nuevos la próxima vez que se descargue.
    if (!soloBorrador) {
      await client.query(`UPDATE invoices SET pdf_path = NULL WHERE id = $1`, [id]);
      rows[0].pdf_path = null;
      // Si la factura corresponde a un pago concreto y cambió el importe, se sincroniza
      // el pago, la cuota y el total pagado de la conversión → así en la ficha del
      // cliente aparece el monto corregido (ej.: era 300 y se puso 250, se corrige).
      const nuevoTotal = Number(rows[0].total);
      const viejoTotal = Number(inv.total);
      const cambiaElTotal = inv.payment_id && Number.isFinite(nuevoTotal) && Math.abs(nuevoTotal - viejoTotal) > 0.001;
      // SALVO SI EL COBRO ES DE STRIPE (15/10, venta 643 de MultiCRM). Ese cobro
      // es lo que cobro Stripe: dinero real, con el IVA dentro si lo lleva. Una
      // factura no lo cambia. Antes se sincronizaba igual, y corregir la 2026/0196
      // para ponerle el IVA convirtio un cobro de 412,25 € en uno de 498,82.
      const { rows: [cobro] } = cambiaElTotal
        ? await client.query(
          `SELECT cp.importe, ${ES_COBRO_DE_STRIPE('cp')} AS de_stripe
             FROM conversion_payments cp WHERE cp.id = $1`, [inv.payment_id])
        : { rows: [] };
      if (cambiaElTotal && cobro?.de_stripe) {
        // Llevar la factura a lo cobrado se puede (es arreglarla); otro importe no.
        if (Math.abs(nuevoTotal - Number(cobro.importe)) > 0.01) {
          const eur = (n) => `${Number(n).toFixed(2)} €`;
          throw new AppError(
            `Esta factura es de un cobro de Stripe de ${eur(cobro.importe)} y su total tiene que ser ese: `
            + `es lo que pago el cliente, con el IVA dentro si lo lleva. Con estos cambios saldria de ${eur(nuevoTotal)}. `
            + 'Si lleva IVA, marca «El precio ya incluye IVA». Si el importe de verdad es otro, '
            + 'hace falta una factura rectificativa, no cambiar el cobro.',
            409, 'COBRO_DE_STRIPE');
        }
      } else if (cambiaElTotal) {
        await client.query(`UPDATE conversion_payments SET importe = $1 WHERE id = $2`, [nuevoTotal, inv.payment_id]);
        await client.query(`UPDATE conversion_installments SET importe_cobrado = $1 WHERE payment_id = $2 AND fecha_cobro IS NOT NULL`, [nuevoTotal, inv.payment_id]);
        // La venta del COBRO, y su cobrado desde los pagos (#692). Antes sumaba
        // la diferencia con el total de la FACTURA, que no tiene por qué ser lo
        // que decía el cobro, y el desfase se quedaba en la venta.
        const { rows: [delCobro] } = await client.query(
          'SELECT conversion_id FROM conversion_payments WHERE id = $1', [inv.payment_id]);
        if (delCobro?.conversion_id) await recalcularCobrado(client, delCobro.conversion_id);
      }
    }
    await client.query('COMMIT');
    return rows[0];
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Conversiones (cursos contratados) de un lead → para pre-rellenar conceptos de
// la factura/presupuesto. Trae el curso, el importe y el precio de catálogo.
export async function getLeadConversions(leadId) {
  const { rows } = await query(
    `SELECT c.id, c.producto_contratado, c.producto_contratado_id,
            c.importe_total, c.importe_pagado, c.metodo_pago, c.fecha_conversion,
            p.nombre AS producto_nombre, p.precio AS producto_precio,
            -- Lo cobrado que aun no tiene factura: es lo que propone «Nueva
            -- factura» en una venta que ya ha cobrado algo (06/10, la 87).
            (${COBRADO_DE_LA_VENTA} - ${FACTURADO_DE_LA_VENTA}) AS por_facturar
       FROM conversions c
       LEFT JOIN products p ON p.id = c.producto_contratado_id
      WHERE c.lead_id = $1
      ORDER BY c.fecha_conversion DESC NULLS LAST, c.id DESC`,
    [leadId]
  );
  return rows;
}

export async function getLeadFiscalData(leadId, { conversionId = null } = {}) {
  const { rows } = await query(
    `SELECT id, nombre, email, telefono,
            identificacion_fiscal, direccion_fiscal,
            ciudad_fiscal, codigo_postal_fiscal, pais_fiscal,
            cliente_tipo, nif_iva_vies, vies_validado
     FROM leads WHERE id = $1 AND deleted_at IS NULL`,
    [leadId]
  );
  const lead = rows[0] || null;
  if (!lead || !conversionId) return lead;
  // La factura de una venta cuyo alumno dio sus datos fiscales (CRM#764): salen
  // los suyos, como en la emision automatica y en la cola. Solo si la venta es
  // de este cliente.
  const df = await datosDelAlumno(conversionId);
  if (!df || Number(df.lead_id) !== Number(leadId)) return lead;
  return {
    ...lead,
    nombre: df.nombre || lead.nombre,
    email: df.email || lead.email,
    identificacion_fiscal: df.nif,
    direccion_fiscal: df.direccion,
    ciudad_fiscal: df.ciudad,
    codigo_postal_fiscal: df.codigo_postal,
    pais_fiscal: df.pais,
    cliente_tipo: df.cliente_tipo || lead.cliente_tipo,
    datos_del_alumno: true,
  };
}

// ─── Emisores (multi-empresa) ────────────────────────────────────────────────
export async function listIssuers(projectId) {
  // Sin proyecto → TODAS las sociedades activas (para el filtro por sociedad, admin).
  const { rows } = projectId
    ? await query(
        `SELECT * FROM invoice_issuers i
          WHERE i.activo = true
            AND ( i.project_id = $1
                  OR i.id = (SELECT sociedad_emisora_id FROM projects WHERE id = $1) )
          ORDER BY es_default DESC, razon_social ASC`,
        [projectId])
    : await query(
        `SELECT * FROM invoice_issuers WHERE activo = true ORDER BY razon_social ASC`);
  // Enriquecemos con el estado fiscal (gating España): ready + qué falta.
  return rows.map((r) => ({ ...r, fiscal_status: issuerFiscalStatus(r) }));
}

export async function getIssuer(id) {
  const { rows } = await query(`SELECT * FROM invoice_issuers WHERE id = $1`, [id]);
  return rows[0] || null;
}

export async function getDefaultIssuer(projectId) {
  // La sociedad del proyecto es su emisor por defecto (spec: cada proyecto factura por su sociedad).
  const { rows } = await query(
    `SELECT * FROM invoice_issuers i
      WHERE i.activo = true
        AND ( i.id = (SELECT sociedad_emisora_id FROM projects WHERE id = $1) OR i.project_id = $1 )
      ORDER BY (i.id = (SELECT sociedad_emisora_id FROM projects WHERE id = $1)) DESC, es_default DESC, id ASC
      LIMIT 1`,
    [projectId]
  );
  return rows[0] || null;
}

/**
 * El margen de fecha para la PRÓXIMA factura de un proyecto (CRM-ISEIE#950): el
 * mismo cálculo que `margenDeFecha` (CRM#1318, «Cambiar fechas»), pero para un
 * número que todavía no existe —el que tocaría ahora—, sin reservarlo. Lo usa
 * la cola para avisar si «Emitir con la fecha del cobro» va a poder cumplirse
 * o si la serie ya tiene una factura con fecha más adelantada.
 */
export async function margenParaProximoNumero(projectId) {
  const ano = new Date().getFullYear();
  const iss = await getDefaultIssuer(projectId);
  const serie = (iss?.serie && iss.serie.trim()) || 'A';
  const { rows: [t] } = await query(
    `SELECT GREATEST(
              COALESCE((SELECT MAX(ultimo_numero) FROM invoice_sequences WHERE ano = $1 AND serie = $2), 0),
              COALESCE((SELECT MAX(numero) FROM invoices WHERE ano = $1 AND serie = $2 AND numero IS NOT NULL), 0)
            ) AS usado`,
    [ano, serie]);
  const numero = Number(t?.usado || 0) + 1;
  return { ano, serie, ...(await margenDeFecha({ query }, { ano, serie, numero })) };
}

export async function createIssuer(d, userId) {
  const { rows } = await query(
    `INSERT INTO invoice_issuers
       (project_id, razon_social, nif, direccion, ciudad, cp, pais, email, telefono, iban, logo_url, pie_default, es_default, serie, created_by, bic)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
    [d.projectId || null, d.razonSocial, d.nif, d.direccion || null, d.ciudad || null, d.cp || null,
     d.pais || 'España', d.email || null, d.telefono || null, d.iban || null, d.logoUrl || null,
     d.pieDefault || null, !!d.esDefault, (d.serie && d.serie.trim()) || null, userId, (d.bic && d.bic.trim()) || null]
  );
  return rows[0];
}

export async function updateIssuer(id, d) {
  // Update parcial: solo toca los campos presentes en `d` (no pisa el resto con null).
  const COLS = {
    razonSocial: 'razon_social', nif: 'nif', direccion: 'direccion', ciudad: 'ciudad',
    cp: 'cp', pais: 'pais', email: 'email', telefono: 'telefono', iban: 'iban', bic: 'bic',
    logoUrl: 'logo_url', logoKey: 'logo_key', pieDefault: 'pie_default',
    esDefault: 'es_default', activo: 'activo', serie: 'serie',
  };
  const sets = [];
  const params = [id];
  for (const [key, col] of Object.entries(COLS)) {
    if (Object.prototype.hasOwnProperty.call(d, key)) {
      params.push(d[key]);
      sets.push(`${col} = $${params.length}`);
    }
  }
  if (!sets.length) return getIssuer(id);
  sets.push('updated_at = NOW()');
  const { rows } = await query(
    `UPDATE invoice_issuers SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
    params
  );
  return rows[0];
}

export async function deleteIssuer(id) {
  await query(`UPDATE invoice_issuers SET activo = false, updated_at = NOW() WHERE id = $1`, [id]);
}

// ── Regímenes fiscales + coletillas parametrizadas (editables desde panel) ───
export async function listRegimenes(projectId) {
  const { rows } = await query(
    `SELECT * FROM fiscal_regimenes WHERE activo = true AND (project_id IS NULL OR project_id = $1)
     ORDER BY orden ASC, id ASC`, [projectId]);
  return rows;
}

// Motor fiscal (REQ-FIS-02): resuelve el régimen aplicable según producto + cliente.
// Devuelve { clave, regimen } — `regimen` trae iva_pct + coletilla parametrizados.
export async function resolveRegimen(projectId, { productId, pais, cp, provincia, tipo, viesValido } = {}) {
  // ¿El producto tiene un régimen exento (formación exenta en España)?
  let productoExento = false;
  if (productId) {
    const { rows } = await query(
      `SELECT fr.aplica_iva FROM products p
        LEFT JOIN fiscal_regimenes fr ON fr.id = p.regimen_fiscal_id
        WHERE p.id = $1`, [productId]);
    if (rows[0] && rows[0].aplica_iva === false) productoExento = true;
  }
  const clave = resolveRegimenClave({ productoExento, pais, cp, provincia, tipo, viesValido: !!viesValido });
  // Régimen del proyecto si existe, si no el global.
  const { rows } = await query(
    `SELECT * FROM fiscal_regimenes
      WHERE clave = $1 AND activo = true AND (project_id = $2 OR project_id IS NULL)
      ORDER BY (project_id = $2) DESC NULLS LAST LIMIT 1`, [clave, projectId]);
  return { clave, regimen: rows[0] || null };
}
export async function updateRegimen(id, d) {
  const COLS = { nombre: 'nombre', aplicaIva: 'aplica_iva', ivaPct: 'iva_pct', coletilla: 'coletilla', orden: 'orden', activo: 'activo' };
  const sets = []; const params = [id];
  for (const [k, col] of Object.entries(COLS)) {
    if (Object.prototype.hasOwnProperty.call(d, k)) { params.push(d[k]); sets.push(`${col} = $${params.length}`); }
  }
  if (!sets.length) { const r = await query(`SELECT * FROM fiscal_regimenes WHERE id=$1`, [id]); return r.rows[0]; }
  sets.push('updated_at = NOW()');
  const { rows } = await query(`UPDATE fiscal_regimenes SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params);
  return rows[0];
}
export async function createRegimen(d) {
  const { rows } = await query(
    `INSERT INTO fiscal_regimenes (project_id, clave, nombre, aplica_iva, iva_pct, coletilla, orden)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [d.projectId || null, d.clave || null, d.nombre || 'Régimen', !!d.aplicaIva, Number(d.ivaPct) || 0, d.coletilla || null, Number(d.orden) || 99]);
  return rows[0];
}
export async function deleteRegimen(id) {
  await query(`UPDATE fiscal_regimenes SET activo=false, updated_at=NOW() WHERE id=$1`, [id]);
}

// ── Plantillas visuales (editor Canva) ──────────────────────────────────────
export async function listTemplates(projectId) {
  const { rows } = await query(
    `SELECT t.*, i.razon_social AS issuer_nombre
       FROM invoice_templates t
       LEFT JOIN invoice_issuers i ON i.id = t.issuer_id
      WHERE t.activo = true AND (t.project_id IS NULL OR t.project_id = $1)
      ORDER BY t.es_default DESC, t.id ASC`, [projectId]);
  return rows;
}
export async function getTemplate(id) {
  const { rows } = await query(`SELECT * FROM invoice_templates WHERE id = $1`, [id]);
  return rows[0] || null;
}
// Devuelve la plantilla del emisor; si no tiene, la default del proyecto (o null).
export async function getTemplateForIssuer(issuerId, projectId) {
  if (issuerId) {
    const r = await query(`SELECT * FROM invoice_templates WHERE activo=true AND issuer_id=$1 ORDER BY es_default DESC, id ASC LIMIT 1`, [issuerId]);
    if (r.rows[0]) return r.rows[0];
  }
  const d = await query(
    `SELECT * FROM invoice_templates WHERE activo=true AND (project_id IS NULL OR project_id=$1)
     ORDER BY es_default DESC, id ASC LIMIT 1`, [projectId]);
  return d.rows[0] || null;
}
// Elige la plantilla según la condición por país del cliente. Prioridad:
// 1) plantilla del emisor que matchee el país (espana/extranjero)
// 2) plantilla del emisor sin condición (todos)
// 3) plantilla default del proyecto
export async function getTemplateForInvoice(issuerId, projectId, clientePais) {
  const isSpain = /españa|espana|spain|^es$/i.test(String(clientePais || '').trim());
  const wanted = isSpain ? 'espana' : 'extranjero';
  const { rows } = await query(
    `SELECT * FROM invoice_templates
      WHERE activo = true
        AND (issuer_id = $1 OR issuer_id IS NULL)
        AND (project_id IS NULL OR project_id = $2)
      ORDER BY (issuer_id = $1) DESC NULLS LAST, es_default DESC, id ASC`,
    [issuerId || null, projectId]);
  if (!rows.length) return null;
  return rows.find((t) => t.condicion_pais === wanted)
      || rows.find((t) => !t.condicion_pais || t.condicion_pais === 'todos')
      || rows[0];
}
export async function createTemplate(d, userId) {
  const { rows } = await query(
    `INSERT INTO invoice_templates (project_id, issuer_id, nombre, page_size, layout, es_default, condicion_pais, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [d.projectId || null, d.issuerId || null, d.nombre || 'Plantilla', d.pageSize || 'A4',
     JSON.stringify(d.layout || []), !!d.esDefault, d.condicionPais || null, userId]);
  return rows[0];
}
export async function updateTemplate(id, d) {
  const COLS = { nombre: 'nombre', pageSize: 'page_size', issuerId: 'issuer_id', esDefault: 'es_default', activo: 'activo', condicionPais: 'condicion_pais' };
  const sets = []; const params = [id];
  for (const [k, col] of Object.entries(COLS)) {
    if (Object.prototype.hasOwnProperty.call(d, k)) { params.push(d[k]); sets.push(`${col} = $${params.length}`); }
  }
  if (Object.prototype.hasOwnProperty.call(d, 'layout')) { params.push(JSON.stringify(d.layout)); sets.push(`layout = $${params.length}`); }
  if (!sets.length) return getTemplate(id);
  sets.push('updated_at = NOW()');
  const { rows } = await query(`UPDATE invoice_templates SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params);
  return rows[0];
}
export async function deleteTemplate(id) {
  await query(`UPDATE invoice_templates SET activo=false, updated_at=NOW() WHERE id=$1`, [id]);
}

// Ventas (conversiones) con importe > 0 que aún NO tienen factura emitida (no cancelada).
export async function listVentasSinFactura({ projectId = null, projectIds = null, from = null, to = null, personas = null } = {}) {
  /*
    La MISMA FIRMA que en el CRM hermano, aunque aqui solo haya un proyecto.

    Alli acepta una sociedad entera --CEDIA y sus siete campus-- y aqui no hace
    falta. Pero dos firmas distintas para la misma funcion es justo lo que hace
    que al replicar un cambio de un repo al otro se pase un objeto donde se
    esperaba un numero. Se escriben igual y se acabo.
  */
  const lista = comoLista(projectId, projectIds);
  const { rows } = await query(
    `SELECT c.id AS conversion_id, c.lead_id, l.nombre AS cliente_nombre, c.project_id,
            c.producto_contratado, c.importe_total, c.importe_pagado, c.fecha_conversion, c.metodo_pago,
            -- Su primer cobro: el que espera en la cola. «Factúrala desde la cola»
            -- lleva a esa fila (CRM#1043). La venta no tiene ninguna factura, así
            -- que ninguno de sus cobros la tiene.
            (SELECT cp.id FROM conversion_payments cp
              WHERE cp.conversion_id = c.id
              ORDER BY cp.fecha ASC, cp.id ASC LIMIT 1) AS primer_cobro_id
       FROM conversions c
       JOIN leads l ON l.id = c.lead_id
       -- Una proforma ES una factura de la serie (Diego, 19/11/2026): la venta que
       -- la tiene ya está facturada y no sale aquí.
       LEFT JOIN invoices i ON i.conversion_id = c.id AND i.estado <> 'cancelada'
      WHERE ($1::int[] IS NULL OR c.project_id = ANY($1::int[]))
        AND COALESCE(c.importe_total, 0) > 0
        AND i.id IS NULL
        AND c.factura_no_requerida IS NOT TRUE
        -- El periodo de arriba (#233): con septiembre puesto salían ventas de junio.
        AND ($2::date IS NULL OR c.fecha_conversion::date >= $2::date)
        AND ($3::date IS NULL OR c.fecha_conversion::date <= $3::date)
        -- Con equipo comercial (QA del 09/11/2026), solo las de ella y su
        -- equipo, con la regla de Ventas (conversion_reparto).
        AND ($4::int[] IS NULL OR ${esDeLaGestora('c', '$4')})
      ORDER BY c.fecha_conversion DESC NULLS LAST`,
    [lista, from || null, to || null,
      Array.isArray(personas) && personas.length ? personas.map(Number) : null]
  );
  return rows;
}

export async function getProjectInvoicerData(projectId) {
  // Nota: el emisor real viene del snapshot multi-empresa (issuer_*); esta función
  // solo aporta nombre/defaults del proyecto. No se referencia datos_fiscales
  // porque esa columna no existe en todas las instancias.
  const { rows } = await query(
    `SELECT id, nombre, slug, logo_url,
            factura_pie_default, factura_serie_default, factura_metodo_default
     FROM projects WHERE id = $1`,
    [projectId]
  );
  return rows[0] || null;
}

export async function setSequence(projectId, ano, serie, ultimoNumero) {
  // Por serie, no por emisora ni por proyecto: es UN contador. Se ponen al dia
  // todas las filas de esa serie para que ninguna se quede atras y vuelva a
  // repartir un numero ya usado.
  const upd = await query(
    `UPDATE invoice_sequences SET ultimo_numero = $1 WHERE ano = $2 AND serie = $3`,
    [ultimoNumero, ano, serie]
  );
  if (upd.rowCount === 0) {
    const issuerId = await issuerOfProject(query, projectId);
    await query(
      `INSERT INTO invoice_sequences (project_id, issuer_id, ano, serie, ultimo_numero)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (project_id, ano, serie) DO UPDATE SET ultimo_numero = EXCLUDED.ultimo_numero`,
      [projectId, issuerId || null, ano, serie, ultimoNumero]
    );
  }
}

export async function getSequence(projectId, ano, serie) {
  // Lo mismo que reparte `nextNumero`: el mayor de la serie, contador o factura
  // real. Antes leia la fila de la emisora y podia enseñar un numero por debajo
  // del ultimo emitido de verdad.
  const { rows } = await query(
    `SELECT GREATEST(
              COALESCE((SELECT MAX(ultimo_numero) FROM invoice_sequences
                         WHERE ano = $1 AND serie = $2), 0),
              COALESCE((SELECT MAX(numero) FROM invoices
                         WHERE ano = $1 AND serie = $2 AND numero IS NOT NULL), 0)
            ) AS ultimo_numero`,
    [ano, serie]
  );
  return rows[0]?.ultimo_numero || 0;
}

export async function listSequences(projectId) {
  const issuerId = await issuerOfProject(query, projectId);
  const { rows } = issuerId
    ? await query(`SELECT ano, serie, ultimo_numero FROM invoice_sequences WHERE issuer_id=$1 ORDER BY ano DESC, serie`, [issuerId])
    : await query(`SELECT ano, serie, ultimo_numero FROM invoice_sequences WHERE project_id=$1 ORDER BY ano DESC, serie`, [projectId]);
  return rows;
}

export async function updateProjectFacturacionConfig(projectId, { piePagoDefault, serieDefault, metodoDefault }) {
  const sets = [];
  const params = [];
  let i = 1;
  if (piePagoDefault !== undefined) { sets.push(`factura_pie_default = $${i++}`); params.push(piePagoDefault); }
  if (serieDefault !== undefined) { sets.push(`factura_serie_default = $${i++}`); params.push(serieDefault); }
  if (metodoDefault !== undefined) { sets.push(`factura_metodo_default = $${i++}`); params.push(metodoDefault); }
  if (!sets.length) return;
  params.push(projectId);
  await query(`UPDATE projects SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${i}`, params);
}

// ---------------------------------------------------------------------------
// Corte de facturacion: hasta que dia esta puesta al dia.
// Un cobro se asocia siempre, pero su factura solo sale si la fecha del cobro
// no pasa del corte. Asi la numeracion no se adelanta a quien esta facturando.
// ---------------------------------------------------------------------------
export async function getFacturacionAlDia(projectId) {
  const { rows } = await query(
    `SELECT s.project_id, s.al_dia_hasta, s.stripe_ok_hasta, s.updated_at, s.updated_by, u.nombre AS updated_by_nombre
       FROM invoicing_status s
       LEFT JOIN users u ON u.id = s.updated_by
      WHERE s.project_id = $1`,
    [projectId]
  );
  return rows[0] || { project_id: projectId, al_dia_hasta: null, stripe_ok_hasta: null, updated_at: null, updated_by: null };
}


// Facturas emitidas, normales (nunca proformas), con un abono que ya cubre
// el total pero sin marcar anuladas (CRM-ISEIE#1025) — el hueco histórico de
// antes de que existiera rectificarConAutoAnulacion.
// `personas`: el mismo alcance que «Ventas sin factura», la lista hermana de
// esta pantalla (revisión del PR #1085) — null (quien tiene facturas.emitir/
// gestionar, o una gestora sola sin equipo) ve todas las del campus; un
// array (su equipo, si lleva uno) las recorta con FACTURA_DE.
export async function listFacturasConAbonoTotalSinAnular(projectId, { personas = null } = {}) {
  const params = [projectId];
  let condPersonas = 'TRUE';
  if (Array.isArray(personas)) { params.push(personas.map(Number)); condPersonas = FACTURA_DE(`$${params.length}`); }
  const { rows } = await query(
    `SELECT i.id, i.codigo, i.total, i.fecha_emision, i.cliente_nombre,
            (SELECT COALESCE(SUM(r.total), 0) FROM invoices r
              WHERE r.rectifica_id = i.id AND r.tipo = 'rectificativa' AND r.estado <> 'cancelada'
            ) AS abonado
       FROM invoices i
       LEFT JOIN conversions cv ON cv.id = i.conversion_id
       LEFT JOIN leads l ON l.id = COALESCE(i.lead_id, cv.lead_id)
      WHERE i.project_id = $1
        AND i.tipo = 'normal'
        AND i.anulada_at IS NULL
        AND i.estado <> 'cancelada'
        AND i.total > 0.005
        AND EXISTS (SELECT 1 FROM invoices r
              WHERE r.rectifica_id = i.id AND r.tipo = 'rectificativa' AND r.estado <> 'cancelada')
        AND (SELECT COALESCE(SUM(r.total), 0) FROM invoices r
              WHERE r.rectifica_id = i.id AND r.tipo = 'rectificativa' AND r.estado <> 'cancelada'
            ) <= -i.total + 0.005
        AND ${condPersonas}
      ORDER BY i.fecha_emision ASC`,
    params
  );
  return rows;
}

// Marca a mano una factura que ya cumple la condición de arriba (CRM-ISEIE#1025).
// Revalida en el servidor — no se fía de lo que mandó la pantalla de revisión.
export async function marcarAnuladaPorAbono(id, userId) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [inv] } = await client.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [id]);
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    if (inv.tipo !== 'normal') throw new AppError('Solo se marcan facturas normales, no proformas ni abonos.', 409, 'NO_APLICA');
    if (inv.anulada_at) throw new AppError(`La factura ${inv.codigo || ''} ya está anulada.`, 409, 'YA_ANULADA');
    const { rows: [ultimo] } = await client.query(
      `SELECT id, total FROM invoices
        WHERE rectifica_id = $1 AND tipo = 'rectificativa' AND estado <> 'cancelada'
        ORDER BY created_at DESC LIMIT 1`, [id]);
    const { rows: [ab] } = await client.query(
      `SELECT COALESCE(SUM(total), 0) AS abonado FROM invoices
        WHERE rectifica_id = $1 AND tipo = 'rectificativa' AND estado <> 'cancelada'`, [id]);
    const pendiente = Math.round((Number(inv.total || 0) + Number(ab?.abonado || 0)) * 100) / 100;
    if (!ultimo || pendiente > 0.005) {
      throw new AppError(`${inv.codigo || 'Esta factura'} ya no tiene un abono por el total: revisa de nuevo.`, 409, 'NO_CUMPLE');
    }
    const { rows: [factura] } = await client.query(
      `UPDATE invoices
          SET anulada_at = NOW(), anulada_por = $2,
              motivo_anulacion = $3, anulada_abono_id = $4, updated_at = NOW()
        WHERE id = $1 RETURNING *`,
      [id, userId || null, 'Anulación automática: abono íntegro (marcada a mano, histórica)', ultimo.id]);
    await client.query('COMMIT');
    return factura;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function setFacturacionAlDia(projectId, alDiaHasta, userId, stripeOkHasta = undefined) {
  const { rows } = await query(
    `INSERT INTO invoicing_status (project_id, al_dia_hasta, stripe_ok_hasta, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (project_id) DO UPDATE
        SET al_dia_hasta    = COALESCE(EXCLUDED.al_dia_hasta, invoicing_status.al_dia_hasta),
            stripe_ok_hasta = COALESCE(EXCLUDED.stripe_ok_hasta, invoicing_status.stripe_ok_hasta),
            updated_by      = EXCLUDED.updated_by,
            updated_at      = NOW()
     RETURNING *`,
    [projectId, alDiaHasta, stripeOkHasta ?? null, userId]
  );
  return rows[0];
}

// Proformas que una gestora dejo esperando el visto bueno.
// `personas` (QA del 09/11/2026): con equipo comercial, solo las que ve en
// Facturas (FACTURA_DE). null = todas las del campus, como siempre.
export async function listProformasPendientes(projectId, { personas = null } = {}) {
  const equipo = Array.isArray(personas) && personas.length ? personas.map(Number) : null;
  const { rows } = await query(
    `SELECT i.id, i.total, i.fecha_emision, i.created_at, i.conversion_id,
            i.cliente_nombre, u.nombre AS creada_por
       FROM invoices i
       LEFT JOIN users u ON u.id = i.created_by
       LEFT JOIN conversions cv ON cv.id = i.conversion_id
       LEFT JOIN leads l ON l.id = COALESCE(i.lead_id, cv.lead_id)
      WHERE i.project_id = $1 AND i.tipo = 'proforma'
        AND i.estado = 'borrador' AND i.numero IS NULL
        ${equipo ? `AND ${FACTURA_DE('$2')}` : ''}
      ORDER BY i.created_at ASC`,
    equipo ? [projectId, equipo] : [projectId]
  );
  return rows;
}

/*
  EL MOMENTO DE UN COBRO (CRM#1450 / CRM-ISEIE#1061, 07/12/2026).

  La cola ordenaba los cobros de un mismo día por su id, es decir, por cuándo se
  apuntaron en el CRM. Un cargo de Stripe que no se asoció solo (ficha sin
  correo, tarjeta de otra persona) entraba más tarde, con un id mayor, y se
  quedaba detrás de cobros que en Stripe fueron posteriores: el de las 7 detrás
  del de las 11, y el CRM obligaba a facturar primero el de las 11. En
  producción, el 05/12: el cargo de las 12:17 llevó la 340 y el de las 18:14 la 339.

  El momento es la hora del cargo en Stripe y, si el cobro no viene de Stripe,
  la hora en que se apuntó. A igual día manda el momento; el id solo desempata.
*/
export const MOMENTO_DEL_COBRO = (cp) => `COALESCE(
      (SELECT MIN(sp.stripe_created_at) FROM stripe_payments sp WHERE sp.conversion_payment_id = ${cp}.id),
      ${cp}.created_at)`;

// Cobros que estan esperando factura. Si se pasa hasta, solo los que ya entran
// dentro del corte; sin hasta, todos los que no tienen factura.
/*
  UNA FACTURA SIN PAGO VINCULADO TAMBIEN CUENTA.

  La cola miraba solo `i.payment_id = cp.id`. Pero una factura puede existir por
  ese mismo dinero y tener el `payment_id` a NULL: pasa cuando se emite DESDE LA
  VENTA en vez de desde la cola --`crearDesdeConversion` guarda la venta, no el
  cobro--. El cobro seguia entonces en la cola con su boton de «Generar
  factura», invitando a emitir una segunda por lo mismo. Paso en MultiCRM el
  16/09 con la 2026/0080 de Innovacion Verde Inver.

  Es la MISMA condicion con la que `emitirFacturaDePago` engancha una factura
  huerfana a su cobro: misma venta, sin pago vinculado y por el mismo importe.
  Si el CRM la considera suya para engancharla, la cola tiene que considerarla
  suya para no volver a pedirla.
*/
/*
  PERO UNA FACTURA HUERFANA CUBRE UN SOLO COBRO (13/10).

  Diego: «esta factura del 12 que fue automatica no salio en facturacion». Mirna
  Flores, venta 628 de Psiko Aprende: pago inicial de 150 € el 05/10, facturado
  desde la venta (2026/0177, sin cobro enganchado), y cuota de 150 € por Stripe el
  12/10. La regla de arriba daba la 0177 por buena para CUALQUIER cobro de 150 €
  de esa venta, asi que la cuota desaparecia de la cola sin factura. Y «Generar
  factura» le habria enganchado la 0177 en vez de emitir la suya.

  Ahora la huerfana es de UN cobro: el del mismo importe, todavia sin factura
  propia, con la fecha mas cercana a la de la factura (a igual distancia, el de id
  mas bajo). En los dos casos reales sale bien: la 0177 (06/10) va con el cobro del
  05/10, y la 2026/0004 de la venta 89 (19/07) con el del 19/07, no con los de
  marzo a junio del mismo importe.
*/
const HUERFANA_ES_DE = (h, cp) => `NOT EXISTS (
        SELECT 1 FROM conversion_payments q
         WHERE q.conversion_id = ${cp}.conversion_id
           AND q.id <> ${cp}.id
           AND ABS(q.importe - ${h}.total) < 0.01
           AND NOT EXISTS (SELECT 1 FROM invoices iq
                            WHERE iq.payment_id = q.id AND iq.estado <> 'cancelada')
           AND (ABS(q.fecha - ${h}.fecha_emision::date), q.id)
             < (ABS(${cp}.fecha - ${h}.fecha_emision::date), ${cp}.id))`;

const FACTURA_HUERFANA_LO_CUBRE = `AND NOT EXISTS (
        SELECT 1 FROM invoices h
         WHERE h.conversion_id = cp.conversion_id
           AND h.payment_id IS NULL
           AND h.tipo = 'normal'
           AND h.estado <> 'cancelada'
           -- Una anulada no cubre ningun cobro (CRM#1230).
           AND h.anulada_at IS NULL
           AND ABS(h.total - cp.importe) < 0.01
           AND ${HUERFANA_ES_DE('h', 'cp')})`;

/*
  Y UNA FACTURA QUE YA CUBRE LA VENTA ENTERA, TAMBIEN (06/10).

  Es el otro caso en que `emitirFacturaDePago` no emite nada: la venta ya tiene
  una factura por su total y entre todas cubren lo cobrado. «Generar factura»
  devuelve entonces esa misma... y el cobro seguia en la cola. Paso en MultiCRM
  con Delia Garcia Moratilla (CEDIA): Dayana pulsaba, salia la 0188 y Delia
  seguia ahi.

  La misma condicion que alli, para que la cola y el boton digan lo mismo.
*/
// Salvo que la venta ya se facture cobro a cobro (20/11/2026): la misma excepción
// que en `emitirFacturaDePago`, para que la cola y el botón digan lo mismo.
export const VENTA_YA_FACTURADA_LO_CUBRE = `AND NOT (
        NOT EXISTS (SELECT 1 FROM invoices pc
                     WHERE pc.conversion_id = cp.conversion_id
                       AND pc.tipo = 'normal' AND pc.estado <> 'cancelada'
                       AND pc.anulada_at IS NULL
                       AND pc.payment_id IS NOT NULL
                       AND pc.total < (SELECT v2.importe_total FROM conversions v2
                                        WHERE v2.id = cp.conversion_id) - 0.01)
        AND EXISTS (SELECT 1 FROM invoices t
                 WHERE t.conversion_id = cp.conversion_id
                   AND t.tipo = 'normal' AND t.estado <> 'cancelada'
                   -- Una anulada no cubre la venta (CRM#1230).
                   AND t.anulada_at IS NULL
                   AND t.total >= (SELECT v.importe_total FROM conversions v
                                    WHERE v.id = cp.conversion_id) - 0.01)
        AND (SELECT COALESCE(SUM(s.total), 0) FROM invoices s
              WHERE s.conversion_id = cp.conversion_id
                AND s.tipo = 'normal' AND s.estado <> 'cancelada'
                AND s.anulada_at IS NULL) + 0.01
            >= (SELECT COALESCE(SUM(p.importe), 0) FROM conversion_payments p
                 WHERE p.conversion_id = cp.conversion_id))`;

export async function listPagosSinFactura(projectId, hasta = null) {
  const params = [projectId];
  let filtroFecha = '';
  if (hasta) { params.push(hasta); filtroFecha = 'AND cp.fecha <= $2'; }
  // Los cobros anteriores al ejercicio que se esta facturando no entran en la
  // cola: son de la facturacion anterior y aqui no van a llevar factura nunca.
  const desdeEjercicio = `AND cp.fecha >= make_date(
      (SELECT COALESCE(MAX(sq.ano), EXTRACT(YEAR FROM ${DIA_DE_HOY_SQL})::int)
         FROM invoice_sequences sq WHERE sq.project_id = $1), 1, 1)`;
  // Y tampoco los que ya estan facturados fuera del CRM: al_dia_hasta marca
  // hasta donde esta hecho el trabajo.
  const yaHecho = `AND cp.fecha > COALESCE(
      (SELECT st.al_dia_hasta FROM invoicing_status st WHERE st.project_id = $1),
      DATE '1900-01-01')`;
  // La cola se calcula primero, igual que antes (MATERIALIZED), y el momento
  // después, solo sobre sus cobros.
  const { rows } = await query(
    `WITH cola AS MATERIALIZED (
     SELECT cp.id AS payment_id, cp.conversion_id, cp.importe, cp.fecha,
            cp.notas,
            l.nombre AS cliente, c.producto_contratado,
            COALESCE(uv.nombre, u.nombre) AS gestora,
            -- De quién es el cobro (la misma regla que FACTURA_DE): para recortar
            -- la cola a una líder de equipo comercial.
            COALESCE(c.vendedora_id, l.responsable_id) AS gestora_id,
            EXISTS (SELECT 1 FROM stripe_payments sp
                     WHERE sp.conversion_payment_id = cp.id) AS de_stripe,
            cp.created_at AS apuntado_at
       FROM conversion_payments cp
       JOIN conversions c ON c.id = cp.conversion_id
       LEFT JOIN leads l ON l.id = c.lead_id
       LEFT JOIN users u ON u.id = l.responsable_id
       LEFT JOIN users uv ON uv.id = c.vendedora_id
      WHERE c.project_id = $1
        ${filtroFecha}
        ${desdeEjercicio}
        ${yaHecho}
        AND NOT EXISTS (SELECT 1 FROM invoices i
                         WHERE i.payment_id = cp.id AND i.estado <> 'cancelada')
        ${FACTURA_HUERFANA_LO_CUBRE}
        ${VENTA_YA_FACTURADA_LO_CUBRE}
      -- Este orden se queda aunque el final sea otro: sin él, Postgres elige un
      -- plan diez veces más lento (12 → 120 ms en producción).
      ORDER BY cp.fecha ASC, cp.id ASC
     ),
     con_momento AS (
       SELECT cola.*,
              COALESCE((SELECT MIN(sp.stripe_created_at) FROM stripe_payments sp
                         WHERE sp.conversion_payment_id = cola.payment_id),
                       cola.apuntado_at) AS momento
         FROM cola
     )
     SELECT * FROM con_momento
      ORDER BY fecha ASC, momento ASC, payment_id ASC`,
    params
  );
  if (!rows.length) return rows;
  // «Llegó tarde» aparte, en una consulta pequeña: dentro de la cola subía el
  // coste estimado por encima del umbral del JIT de Postgres, y la cola pasaba
  // de 9 a 160 ms en producción solo por compilarla.
  const desde = rows.reduce((m, r) => (String(r.fecha) < m ? String(r.fecha) : m), String(rows[0].fecha));
  const { rows: facturas } = await query(
    `SELECT COALESCE(i.codigo, i.numero::text) AS numero, i.created_at, cp.fecha,
            ${MOMENTO_DEL_COBRO('cp')} AS momento
       FROM invoices i
       JOIN conversion_payments cp ON cp.id = i.payment_id
       JOIN conversions c ON c.id = cp.conversion_id
      WHERE c.project_id = $1
        AND i.tipo = 'normal' AND i.estado <> 'cancelada'
        AND cp.fecha >= $2::date`,
    [projectId, desde]
  );
  return rows.map((r) => ({ ...r, factura_posterior: facturaPosterior(r, facturas) }));
}

/**
 * «Llegó tarde» (CRM#1450): la primera factura emitida de un cobro POSTERIOR a
 * `cobro` que ya existía cuando `cobro` se apuntó en el CRM. Esa factura no se
 * renumera; este cobro sale con el número siguiente y la cola lo avisa. Null si
 * no la hay.
 */
export function facturaPosterior(cobro, facturas) {
  const ms = (x) => new Date(x).getTime();
  const dia = String(cobro.fecha).slice(0, 10);
  const candidatas = (facturas || []).filter((f) => {
    if (!(ms(f.created_at) < ms(cobro.apuntado_at))) return false;
    const d = String(f.fecha).slice(0, 10);
    return d > dia || (d === dia && ms(f.momento) > ms(cobro.momento));
  });
  if (!candidatas.length) return null;
  candidatas.sort((a, b) => ms(a.created_at) - ms(b.created_at));
  return candidatas[0].numero;
}

// ¿Queda algun cobro pendiente de facturar ANTERIOR a este? Si lo hay, este no
// puede emitir todavia: la numeracion tiene que salir en orden de fecha.
//
// `saltarEsperandoDatos` (la emisión automática, CRM#764 / ISEIE#452, 24/11): no
// cuentan los cobros de ventas cuya factura espera los datos fiscales del alumno
// (hasta 7 días) o a una persona (revisión). Si contaran, un solo alumno sin
// contestar paraba TODAS las facturas automáticas del campus: el día 7 tampoco
// salía la de quien tenía la ficha completa. Saltárselos no desordena la serie:
// la factura sale con la fecha del día en que se emite, así que número y fecha
// siguen subiendo juntos cuando la de ese alumno salga después.
export async function hayPendientesAnteriores(projectId, fecha, paymentId, { saltarEsperandoDatos = false } = {}) {
  const esperando = saltarEsperandoDatos
    ? `AND NOT EXISTS (SELECT 1 FROM factura_datos_fiscales fd
                        WHERE fd.conversion_id = cp.conversion_id
                          AND fd.estado IN ('pendiente', 'revision'))`
    : '';
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1
         FROM conversion_payments cp
         JOIN conversions c ON c.id = cp.conversion_id
        WHERE c.project_id = $1
          AND cp.id <> $3
          -- A igual día, por el momento del cobro (CRM#1450); el id solo desempata.
          AND (cp.fecha < $2::date
               OR (cp.fecha = $2::date
                   AND (${MOMENTO_DEL_COBRO('cp')}, cp.id)
                     < (SELECT ${MOMENTO_DEL_COBRO('yo')}, yo.id FROM conversion_payments yo WHERE yo.id = $3)))
          AND cp.fecha > COALESCE(
                (SELECT st.al_dia_hasta FROM invoicing_status st WHERE st.project_id = $1),
                DATE '1900-01-01')
          AND cp.fecha >= make_date(
                (SELECT COALESCE(MAX(sq.ano), EXTRACT(YEAR FROM ${DIA_DE_HOY_SQL})::int)
                   FROM invoice_sequences sq WHERE sq.project_id = $1), 1, 1)
          AND NOT EXISTS (SELECT 1 FROM invoices i
                           WHERE i.payment_id = cp.id AND i.estado <> 'cancelada')
          ${FACTURA_HUERFANA_LO_CUBRE}
          ${VENTA_YA_FACTURADA_LO_CUBRE}
          ${esperando}
     ) AS hay`,
    [projectId, fecha, paymentId || 0]
  );
  return !!rows[0]?.hay;
}

// Paridad con MultiCRM (28/09): la pedia la pantalla (aviso de huecos) y
// no existia, asi que «siguiente-numero» caia en '/:id' y daba 500.
/**
 * Que numero saldria ahora, sin reservarlo.
 *
 * Para que la pantalla pueda decir «el siguiente disponible es el X» antes de
 * emitir. No toca el contador: solo mira. Si entre que se consulta y se emite
 * alguien coge ese numero, la reserva lo detecta y avisa --por eso la
 * comprobacion de verdad vive en `reservarNumero`, no aqui--.
 */
export async function siguienteLibre({ projectId, issuerId = null, ano = null }) {
  const y = ano || anoEnMadrid();
  const { rows: [cfg] } = await query(
    // La columna es `factura_serie_default`, NO `serie_factura`. Con el nombre
    // mal la consulta fallaba, el catch se lo tragaba y devolvia 'FAC': la
    // pantalla decia «el siguiente disponible es 2026/0001» cuando la serie
    // CEDIA iba por la 119. Un numero sugerido equivocado es peor que ninguno.
    // Si no se ha elegido emisora todavia, se mira la POR DEFECTO del proyecto:
    // es la que usaria la factura de verdad. Sin esto, la pantalla sugeria la
    // serie generica del proyecto --«A», numero 1-- cuando esa factura iba a
    // salir en la serie CEDIA por la 119. Un numero sugerido que no es el que
    // va a salir engaña mas que ayuda.
    `SELECT COALESCE(
              (SELECT e.serie FROM invoice_issuers e WHERE e.id = $2),
              (SELECT e2.serie FROM invoice_issuers e2
                WHERE e2.project_id = p.id AND e2.es_default LIMIT 1),
              (SELECT e3.serie FROM invoice_issuers e3 WHERE e3.id = p.sociedad_emisora_id),
              p.factura_serie_default, 'FAC') AS serie
       FROM projects p WHERE p.id = $1`,
    [projectId, issuerId]
  );
  const serie = cfg?.serie || 'FAC';
  const { rows: [t] } = await query(
    `SELECT GREATEST(
              COALESCE((SELECT MAX(ultimo_numero) FROM invoice_sequences WHERE ano = $1 AND serie = $2), 0),
              COALESCE((SELECT MAX(numero) FROM invoices WHERE ano = $1 AND serie = $2 AND numero IS NOT NULL), 0)
            ) AS usado`,
    [y, serie]
  );
  const n = Number(t.usado) + 1;
  // Los huecos: numeros que faltan por debajo del tope. Si alguien numero a
  // mano saltandose uno, conviene verlo --una serie fiscal no deberia tenerlos--.
  const { rows: huecos } = await query(
    `SELECT g AS n FROM generate_series(1, $3) g
      WHERE NOT EXISTS (SELECT 1 FROM invoices i WHERE i.ano = $1 AND i.serie = $2 AND i.numero = g)
      ORDER BY g LIMIT 10`,
    [y, serie, Number(t.usado)]
  );
  // Y las ANULADAS (CRM#793): su número no es un hueco —la factura sigue ahí,
  // con su abono—, pero se dicen con su motivo para que nadie las busque. Solo
  // las de este campus: el motivo puede llevar datos del cliente.
  const { rows: anuladas } = await query(
    `SELECT numero, codigo, motivo_anulacion AS motivo, anulada_at::date::text AS fecha
       FROM invoices
      WHERE ano = $1 AND serie = $2 AND project_id = $3 AND numero IS NOT NULL
        AND tipo <> 'proforma' AND anulada_at IS NOT NULL
      ORDER BY numero LIMIT 20`,
    [y, serie, projectId]
  );
  return {
    ano: y,
    serie,
    siguiente: n,
    codigo: `${y}/${String(n).padStart(4, '0')}`,
    huecos: huecos.map((h) => Number(h.n)),
    anuladas: anuladas.map((a) => ({ ...a, numero: Number(a.numero) })),
  };
}

/**
 * Marcar a mano que una factura ya se entrego al cliente. NO ENVIA NADA.
 *
 * Diego, 14/09: «añadir: factura enviada o no». Y sigue en pie su regla de
 * antes: «no enviemos NADA por correo». Las dos cosas conviven porque esto es
 * un APUNTE, no un envio: las facturas salen por donde salgan --WhatsApp, el
 * correo de cada uno-- y aqui solo queda constancia de cuales estan hechas.
 *
 * De 206 facturas, CERO tenian `sent_at`: el dato existia y no lo usaba nadie,
 * porque lo unico que lo rellenaba era un envio que no se hace.
 *
 * El estado fiscal no se toca. «emitida» pasa a «enviada» y al revuelta vuelve,
 * pero una PAGADA se queda pagada: que se la hayas mandado no cambia que este
 * cobrada, y pisarlo seria falsear la contabilidad.
 */
export async function marcarEntregada(id, { entregada, userId }) {
  const { rows } = await query(
    `UPDATE invoices
        SET sent_at = CASE WHEN $2 THEN COALESCE(sent_at, NOW()) ELSE NULL END,
            sent_to_email = CASE WHEN $2 THEN sent_to_email ELSE NULL END,
            estado = CASE
                       WHEN $2 AND estado = 'emitida' THEN 'enviada'
                       WHEN NOT $2 AND estado = 'enviada' THEN 'emitida'
                       ELSE estado
                     END,
            updated_at = NOW()
      WHERE id = $1
      RETURNING id, codigo, estado, sent_at`,
    [id, !!entregada]
  );
  return rows[0] || null;
}
