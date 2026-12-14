import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { hoyEnMadrid } from '../../shared/utils/diaDeMadrid.js';

/*
  QUÉ DOCUMENTO SALE AL COBRAR UNA CUOTA, Y QUÉ DOCUMENTO TIENE CADA UNA (CRM#1338).

  Soporte del 360 #1 y #9, ISEIE #6: en las ventas a cuotas las gestoras no
  sabían si al registrar un cobro les iba a salir una factura, una proforma o
  nada, ni por qué. Ana y Fabiola tuvieron que preguntar.

  Aquí NADA escribe: es el mismo camino que recorre un cobro de verdad
  (`autoInvoice` → `alCobrar` → `emitirDeLaFila`), mirado sin tocar la base, para
  decirlo ANTES de guardar. Por orden:

    1. La venta tiene una PROFORMA con número: el cobro no saca otra factura. La
       proforma pasa a ser la factura (mismo número, por el total) cuando se
       marca «Cobrada» o se emite desde la cola.
    2. La venta ya tiene una FACTURA POR EL TOTAL: no sale otra; se va marcando
       pagada.
    3. Factura automática apagada, o no en este campus: el cobro va a la COLA de
       facturación y la factura la emite una persona.
    4. Encendida:
         · sin petición de datos y la venta ya se facturaba a mano → cola;
         · «Enviar factura automáticamente: Sí» → se le piden los datos fiscales
           al alumno; sale sola cuando conteste (o el día N, con su ficha);
         · faltan datos fiscales en la ficha → revisión: la gestora los completa;
         · esperando al alumno / en revisión → lo que diga su estado;
         · con datos: sale YA, salvo que la frene algo (emisor sin CIF, la
           facturación en pausa, cobros anteriores esperando su turno o una
           posible duplicada).

  El número que se enseña es el siguiente libre de la serie AHORA: una
  estimación (otra factura emitida antes lo adelanta), y se dice así.
*/

const euros = (n) => `${Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const fechaCorta = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso instanceof Date ? iso.toISOString() : iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};
const hoy = () => hoyEnMadrid();

/** Las facturas de la venta que deciden qué sale: la proforma y la del total. */
async function documentosDeLaVenta(conversionId) {
  const { rows: [v] } = await query(
    `SELECT id, project_id, importe_total FROM conversions WHERE id = $1`, [conversionId]);
  if (!v) return null;
  const { rows } = await query(
    `SELECT id, codigo, tipo, estado, total, payment_id
       FROM invoices
      WHERE conversion_id = $1 AND estado NOT IN ('cancelada', 'borrador')
        AND anulada_at IS NULL
      ORDER BY id`,
    [conversionId]);
  const proforma = rows.find((f) => f.tipo === 'proforma' && f.codigo) || null;
  // Una factura sin cobro enlazado por el total de la venta (o más) la cubre entera.
  const porElTotal = rows.find((f) => f.tipo === 'normal' && f.payment_id == null
    && Number(f.total) + 0.01 >= Number(v.importe_total)) || null;
  const porCobro = new Map(rows.filter((f) => f.tipo !== 'proforma' && f.payment_id != null)
    .map((f) => [Number(f.payment_id), f]));
  return { venta: v, proforma, porElTotal, porCobro };
}

const ref = (f) => (f ? { id: f.id, codigo: f.codigo } : null);

/** El siguiente número libre de la serie del campus, o null si no se puede saber. */
async function numeroPrevisto(projectId) {
  try {
    const { siguienteLibre } = await import('../invoices/invoices.model.js');
    return (await siguienteLibre({ projectId }))?.codigo || null;
  } catch (err) {
    logger.warn({ err: err.message, projectId }, 'documento del cobro: no se pudo calcular el siguiente número');
    return null;
  }
}

/** Va a la cola: quién la emite, dicho para quien está cobrando. */
function aLaCola({ porque, puedeEmitir, numero, importe }) {
  return {
    documento: 'ninguno',
    cuando: 'a_mano',
    titulo: 'Al guardar no sale factura todavía',
    porque,
    que_hacer: puedeEmitir
      ? `Al guardar, aquí mismo podrás emitir su factura por ${euros(importe)}${numero ? ` (la siguiente libre ahora es la ${numero})` : ''}. Si no, queda en la cola de facturación.`
      : 'El cobro queda en la cola de facturación y de ahí sale su factura, con su número. No tienes que hacer nada más (ni una proforma).',
    numero_previsto: puedeEmitir ? numero : null,
  };
}

/**
 * Qué documento saldrá al registrar un cobro de `importe` el día `fecha` en la
 * venta. Solo lee. `puedeEmitir`: si quien pregunta tiene «Emitir desde la cola».
 */
/**
 * Los números que faltan en la serie del campus (CRM#1454), con su código:
 * «2026/0339». Vacío si no hay o no se puede saber.
 */
async function huecosDeLaSerie(projectId) {
  try {
    const { siguienteLibre } = await import('../invoices/invoices.model.js');
    const s = await siguienteLibre({ projectId });
    return (s?.huecos || []).map((n) => `${s.ano}/${String(n).padStart(4, '0')}`);
  } catch {
    return [];
  }
}

/**
 * Si la factura de este cobro iría después de un número que falta en la serie
 * (CRM#1454, Diego 07/12/2026): se dice ANTES de guardar. Una vez emitida, una
 * factura no se renumera; con el hueco a la vista se puede emitir con el número
 * que falta (si es el suyo) o avisar.
 */
export function avisoDeHueco(huecos) {
  if (!huecos?.length) return null;
  const lista = huecos.length === 1 ? `falta la ${huecos[0]}` : `faltan las ${huecos.slice(0, -1).join(', ')} y ${huecos[huecos.length - 1]}`;
  return {
    numeros: huecos,
    texto: `En la serie ${lista}: la factura de este cobro saldría después del hueco. `
      + 'Si ese número es el de este cobro, emítela con él desde la cola; si no, avisa a administración antes.',
  };
}

export async function documentoAlCobrar(conversionId, opciones = {}) {
  const doc = await documentoSinMirarHuecos(conversionId, opciones);
  // Sin número nuevo (va con la proforma, o la venta ya está facturada por el total), no hay hueco que saltar.
  if (!doc || doc.documento === 'proforma' || doc.cuando === 'ya_facturada') return doc;
  const { rows: [v] } = await query('SELECT project_id FROM conversions WHERE id = $1', [conversionId]);
  const hueco = v ? avisoDeHueco(await huecosDeLaSerie(v.project_id)) : null;
  return hueco ? { ...doc, hueco_antes: hueco } : doc;
}

async function documentoSinMirarHuecos(conversionId, { importe, fecha = hoy(), puedeEmitir = false } = {}) {
  const docs = await documentosDeLaVenta(conversionId);
  if (!docs) return null;
  const { venta, proforma, porElTotal } = docs;

  if (proforma) {
    return {
      documento: 'proforma', cuando: 'a_mano', proforma: ref(proforma),
      titulo: `Este cobro va con la proforma ${proforma.codigo}`,
      porque: `La venta tiene la proforma ${proforma.codigo} por el total. Cobrar una cuota no saca otra factura: al emitir este cobro desde la cola de facturación, la proforma pasa a ser la factura, con el mismo número.`,
      que_hacer: puedeEmitir
        ? 'Al guardar, aquí mismo podrás emitirla. No hagas otra proforma ni otra factura.'
        : 'No hagas otra proforma ni otra factura: la emite administración desde la cola.',
      numero_previsto: null,
    };
  }
  if (porElTotal) {
    return {
      documento: 'ninguno', cuando: 'ya_facturada', factura: ref(porElTotal),
      titulo: `No sale otra factura: la venta ya está facturada en la ${porElTotal.codigo}`,
      porque: `La ${porElTotal.codigo} es por el total de la venta. Cada cobro la va dejando pagada.`,
      que_hacer: null,
      numero_previsto: null,
    };
  }

  const cfg = await import('../factura-automatica/factura-automatica.config.js');
  const fa = await import('../factura-automatica/factura-automatica.model.js');
  const numero = await numeroPrevisto(venta.project_id);
  const campus = await fa.campusDeLaVenta(conversionId);

  if (!cfg.activa() || !campus || !cfg.activaEn(campus)) {
    return aLaCola({
      porque: 'En este campus las facturas no salen solas: las emite una persona desde la cola de facturación.',
      puedeEmitir, numero, importe,
    });
  }

  const fila = await fa.deLaVenta(conversionId);
  const v = await fa.venta(conversionId);
  if (!fila) {
    const { problemas, deLaFicha, conRespaldo } = await import('../factura-automatica/datos-fiscales.js');
    const yaFacturada = await fa.yaTieneFacturas(conversionId);
    if (yaFacturada && v?.factura_no_requerida) {
      return aLaCola({
        porque: 'La venta está marcada «no requiere factura»: sus cobros no se facturan solos.',
        puedeEmitir, numero, importe,
      });
    }
    // Una venta que ya tenía facturas (CRM#1451): el cobro sale solo, sin pedir nada
    // al alumno, con su ficha y, lo que falte, con su última factura.
    const respaldo = yaFacturada ? await fa.datosDeLaUltimaFactura(conversionId) : null;
    const { enviaElCrm } = await import('../factura-automatica/factura-automatica.envio.js');
    if (!yaFacturada && enviaElCrm(v)) {
      return {
        documento: 'ninguno', cuando: 'mas_tarde',
        titulo: 'La factura sale sola cuando el alumno dé sus datos fiscales',
        porque: `Al guardar, el CRM le manda al alumno un formulario para sus datos fiscales. Si no contesta en ${cfg.diasDePlazo()} días, se usa su ficha si está completa.`,
        que_hacer: 'No tienes que hacer nada. Si el alumno no recibe el correo, revisa su email en la ficha.',
        numero_previsto: null,
      };
    }
    const faltan = problemas(conRespaldo(deLaFicha(v || {}), respaldo));
    if (faltan.length) {
      return {
        documento: 'ninguno', cuando: 'mas_tarde',
        titulo: 'No sale factura: faltan datos fiscales del alumno',
        porque: `En su ficha ${faltan.join(', ')}.`,
        que_hacer: 'Complétalos en la venta («Datos fiscales») y la factura saldrá sola. Mientras, el cobro queda en la cola.',
        numero_previsto: null,
      };
    }
  } else if (fila.estado === 'pendiente') {
    return {
      documento: 'ninguno', cuando: 'mas_tarde',
      titulo: 'La factura sale sola cuando el alumno dé sus datos fiscales',
      porque: `Ya se le pidieron sus datos fiscales y aún no ha contestado${fila.caduca_at ? `; como tarde, el ${fechaCorta(fila.caduca_at)} se usa su ficha si está completa` : ''}.`,
      que_hacer: 'No tienes que hacer nada.',
      numero_previsto: null,
    };
  } else if (fila.estado === 'revision') {
    return {
      documento: 'ninguno', cuando: 'a_mano',
      titulo: 'No sale factura: la de esta venta está en revisión',
      porque: fila.motivo_revision ? `Motivo: ${fila.motivo_revision}.` : 'Alguien tiene que revisar sus datos fiscales.',
      que_hacer: 'Revisa los datos fiscales en la venta. Mientras, el cobro queda en la cola de facturación.',
      numero_previsto: null,
    };
  }

  // Con datos: sale ya, salvo que algo la frene. Lo mismo que mira `emitirDeLaFila`.
  if (!String(v?.emisor_nif || '').trim() || /^PENDIENTE-CIF-/i.test(String(v?.emisor_nif))) {
    return aLaCola({
      porque: 'La sociedad que factura en este campus no tiene el CIF puesto, así que no puede salir sola. Avisa a administración.',
      puedeEmitir: false, numero, importe,
    });
  }
  try {
    const { pausaAbierta } = await import('../facturacion-auditoria/facturacion-auditoria.pausa.js');
    if (await pausaAbierta()) {
      return {
        documento: 'ninguno', cuando: 'mas_tarde',
        titulo: 'La factura saldrá sola, pero ahora no',
        porque: 'La facturación está en pausa por una revisión de facturas.',
        que_hacer: 'No tienes que hacer nada: sale sola en cuanto se reanude.',
        numero_previsto: null,
      };
    }
  } catch { /* sin la tabla de pausas, se factura como siempre */ }
  const { puedeFacturarAhora } = await import('../invoices/invoices.service.js');
  if (!(await puedeFacturarAhora(venta.project_id, fecha, null, { saltarEsperandoDatos: true }))) {
    return {
      documento: 'ninguno', cuando: 'mas_tarde',
      titulo: 'La factura saldrá sola en su turno',
      porque: 'Hay cobros anteriores de este campus esperando su factura, y se facturan por orden de fecha.',
      que_hacer: 'No tienes que hacer nada.',
      numero_previsto: null,
    };
  }
  try {
    const { buscarPosibleDuplicada, porQueSeParece } = await import('../invoices/posible-duplicada.js');
    const datos = (await fa.datosParaFacturar(conversionId)) || null;
    const otra = await buscarPosibleDuplicada({
      nombre: datos?.nombre || v?.nombre || null, nif: datos?.nif || v?.identificacion_fiscal || null,
      total: Number(importe), fecha, conversionId,
    });
    if (otra) {
      return {
        documento: 'ninguno', cuando: 'a_mano',
        titulo: 'No saldrá sola: se parece a otra factura',
        porque: `La ${otra.numero} es del mismo importe (${euros(otra.importe)}), de hace 7 días o menos, y ${porQueSeParece(otra)}.`,
        que_hacer: 'Si es otra cuota de verdad, en la cola de facturación se emite confirmándolo.',
        numero_previsto: null,
      };
    }
  } catch (err) {
    logger.warn({ err: err.message, conversionId }, 'documento del cobro: no se pudo mirar la posible duplicada');
  }
  return {
    documento: 'factura', cuando: 'ya',
    titulo: numero
      ? `Al guardar sale la factura ${numero} por ${euros(importe)}`
      : `Al guardar sale su factura por ${euros(importe)}`,
    porque: `Sale sola con los datos fiscales de ${v?.nombre || 'el alumno'}${numero ? '. El número es el siguiente libre ahora: si se emite otra antes, será el siguiente' : ''}.`,
    que_hacer: 'Queda «Por enviar»: la envías tú o administración.',
    numero_previsto: numero,
  };
}

/**
 * El documento de cada cuota de la venta, para la ficha: su factura, la de la
 * venta entera, la proforma o «sin factura» con lo que toca hacer.
 */
export async function documentosDeLasCuotas(conversionId, { puedeEmitir = false } = {}) {
  const docs = await documentosDeLaVenta(conversionId);
  if (!docs) return null;
  const { proforma, porElTotal, porCobro } = docs;
  const { rows: cuotas } = await query(
    `SELECT id, numero, payment_id, fecha_cobro FROM conversion_installments
      WHERE conversion_id = $1 ORDER BY numero`, [conversionId]);
  return cuotas.map((c) => {
    const cobrada = !!c.fecha_cobro && c.payment_id != null;
    const propia = cobrada ? porCobro.get(Number(c.payment_id)) : null;
    if (propia) {
      return { cuota_id: c.id, tipo: 'factura', factura: ref(propia), texto: `Factura ${propia.codigo}`, accion: null };
    }
    if (porElTotal) {
      return { cuota_id: c.id, tipo: 'factura_total', factura: ref(porElTotal), texto: `En la factura ${porElTotal.codigo} (por el total)`, accion: null };
    }
    if (proforma) {
      return {
        cuota_id: c.id, tipo: 'proforma', factura: ref(proforma), texto: `Proforma ${proforma.codigo} (por el total)`,
        // Cobrada: al emitir su cobro desde la cola, la proforma pasa a factura
        // (mismo número). «Cobrada» de la proforma NO: apuntaría el cobro otra vez.
        ...(cobrada ? { payment_id: Number(c.payment_id), accion: puedeEmitir ? 'emitir' : 'en_cola' } : { accion: null }),
      };
    }
    if (!cobrada) return { cuota_id: c.id, tipo: 'pendiente', factura: null, texto: 'Sin factura hasta que se cobre', accion: null };
    return {
      cuota_id: c.id, tipo: 'sin_factura', factura: null, payment_id: Number(c.payment_id),
      texto: 'Sin factura', accion: puedeEmitir ? 'emitir' : 'en_cola',
    };
  });
}
