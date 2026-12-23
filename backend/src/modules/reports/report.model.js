import { query } from '../../shared/config/db.js';
import { yCompartidas } from '../conversions/compartidas.js';
// La parte de cada gestora en una venta compartida: UNA sola forma (#875).
import { esDeLaGestora, pesoDeLaGestora, sinGestora } from '../conversions/parteDeGestora.js';
// El país de entrada de un prospecto (#221).
import { sqlPaisDelLead, sqlPaisDeLaVenta } from '../leads/pais.js';
import { categoriaEnSql, CATEGORIAS, SIN_ORIGEN } from '../leads/canal.js';
// Lo cobrado de una venta es la suma de sus pagos (#692), no `importe_pagado`.
import { COBRADO_DE } from '../conversions/cobrado.js';
import { FACTURA_REAL } from '../invoices/clase.sql.js';

// A que proyectos se acota un informe.
//
// Hasta ahora solo habia dos opciones: UN proyecto, o todos. Carlos pidio la
// tercera —una SOCIEDAD entera, con todos sus campus— porque es como se
// factura: una sociedad, un NIF, una serie. Mirar CEDIA por campus no cuadra
// con como declara.
//
// Se resuelve con una lista en vez de con un id suelto:
//
//     projectIds = [7]        un proyecto           (lo de siempre)
//     projectIds = [1,3,7,9]  una sociedad entera   (lo nuevo)
//     projectIds = null       todos                 (lo de siempre)
//
// `= ANY($n::int[])` sirve para los tres casos, asi que no hay dos caminos que
// puedan desviarse el uno del otro. El `projectId` suelto se sigue aceptando y
// se convierte en lista de uno, para no tener que tocar a la vez las veinte
// llamadas que ya existen.
function comoLista(projectId, projectIds) {
  if (Array.isArray(projectIds) && projectIds.length) return projectIds.map(Number);
  if (projectId) return [Number(projectId)];
  return null;
}

// «Todos los proyectos» NO incluye los de pruebas: un curso inventado
// con tres ventas falsas metido en el total es lo contrario de lo que
// sirve un informe. Elegido a dedo, o por su sociedad, se ve entero.
const SIN_PRUEBAS = (col = 'project_id') =>
  `${col} NOT IN (SELECT id FROM projects WHERE es_prueba)`;

// Overview por proyecto + rango fechas
//
// CON `asesoraId`, RECORTADO A ESA GESTORA. Diego, 19/10/2026: hasta hoy la
// funcion aceptaba el parametro y no lo aplicaba, y «Tu semana» le contaba a
// cada gestora los prospectos y las ventas de TODO el equipo como suyos (Diana,
// semana del 12 al 18/10: 408 prospectos y 8 ventas; los suyos eran 32 y 0).
//   · Prospectos: los que lleva ella (`leads.responsable_id`).
//   · Ventas y dinero: su parte de cada venta (`conversion_reparto`, con el
//     peso de las compartidas), la misma regla que el ranking. Una venta a
//     medias cuenta 0,5 y la mitad de sus importes.
// Sin `asesoraId` no cambia nada: es lo de siempre, para todo el ambito.
export async function overview({ projectId, projectIds, from, to, asesoraId }) {
  const params = [];
  let idx = 1;
  const lista = comoLista(projectId, projectIds);
  const pFilter = lista ? `AND project_id = ANY($${idx++}::int[])` : `AND ${SIN_PRUEBAS()}`;
  if (lista) params.push(lista);
  const fromParam = from ? `$${idx++}` : 'NULL';
  if (from) params.push(from);
  const toParam = to ? `$${idx++}` : 'NULL';
  if (to) params.push(to);
  // El parametro de la gestora va el ULTIMO y lo usan TODAS las consultas que
  // reciben `params`: Postgres rechaza un parametro que sobra.
  const pAses = asesoraId ? `$${idx++}` : null;
  if (asesoraId) params.push(idsDe(asesoraId));
  const deLaGestora = (alias = '') => (pAses ? `AND ${alias}responsable_id = ANY(${pAses}::int[])` : '');
  // Su parte de la venta: 1 sin gestora (la venta es una para la casa).
  const PESO = (cv = 'conversions') => (pAses ? pesoDeLaGestora(cv, pAses) : '1');
  const suVenta = (cv = 'conversions') => (pAses ? `AND ${esDeLaGestora(cv, pAses)}` : '');

  // Leads: total + por estado + por canal + por gestor
  const { rows: leadsKpi } = await query(
    `SELECT
       COUNT(*) as total,
       COUNT(*) FILTER (WHERE status = 'nuevo') as nuevo,
       COUNT(*) FILTER (WHERE status = 'por_contactar') as por_contactar,
       COUNT(*) FILTER (WHERE status = 'contactado') as contactado,
       COUNT(*) FILTER (WHERE status = 'en_seguimiento') as en_seguimiento,
       COUNT(*) FILTER (WHERE status = 'convertido') as convertido,
       COUNT(*) FILTER (WHERE status = 'no_interesado') as no_interesado
     FROM leads
     WHERE deleted_at IS NULL ${pFilter} ${deLaGestora()}
       AND (${fromParam}::date IS NULL OR created_at >= ${fromParam}::date)
       AND (${toParam}::date IS NULL OR created_at <= ${toParam}::date + INTERVAL '1 day')`,
    params
  );

  const { rows: byCanal } = await query(
    `SELECT COALESCE(lu.canal_detectado::text, 'sin_canal') as canal, COUNT(*)::int as total
     FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
     LEFT JOIN lead_utms lu ON lu.lead_id = l.id
     WHERE 1=1 ${pFilter.replace('project_id', 'l.project_id')} ${deLaGestora('l.')}
       AND (${fromParam}::date IS NULL OR l.created_at >= ${fromParam}::date)
       AND (${toParam}::date IS NULL OR l.created_at <= ${toParam}::date + INTERVAL '1 day')
     GROUP BY lu.canal_detectado ORDER BY total DESC`,
    params
  );

  const { rows: byGestor } = await query(
    `SELECT COALESCE(u.nombre, 'Sin asignar') as gestor,
            COUNT(l.id)::int as total,
            COUNT(l.id) FILTER (WHERE l.status = 'convertido')::int as convertidos
     FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
     LEFT JOIN users u ON u.id = l.responsable_id
     WHERE 1=1 ${pFilter.replace('project_id', 'l.project_id')} ${deLaGestora('l.')}
       AND (${fromParam}::date IS NULL OR l.created_at >= ${fromParam}::date)
       AND (${toParam}::date IS NULL OR l.created_at <= ${toParam}::date + INTERVAL '1 day')
     GROUP BY u.nombre ORDER BY total DESC`,
    params
  );

  // Conversiones: total + importes. Con gestora, SUM(peso) y no COUNT(*): una
  // venta compartida es media venta para cada una.
  const { rows: convKpi } = await query(
    `SELECT
       ${pAses ? `COALESCE(SUM(${PESO()}), 0)::float8` : 'COUNT(*)::int'} as total,
       COALESCE(SUM(importe_total * ${PESO()}), 0)::numeric as ventas_brutas,
       COALESCE(SUM(${COBRADO_DE('conversions')} * ${PESO()}), 0)::numeric as cobrado,
       -- Venta a venta y nunca por debajo de 0 (#692): una venta cobrada de
       -- más no resta de lo que deben las demás. Lo de más va aparte.
       COALESCE(SUM(GREATEST(importe_total - ${COBRADO_DE('conversions')}, 0) * ${PESO()}), 0)::numeric as por_cobrar,
       COALESCE(SUM(GREATEST(${COBRADO_DE('conversions')} - importe_total, 0) * ${PESO()}), 0)::numeric as cobrado_de_mas
     FROM conversions
     WHERE 1=1 ${pFilter} ${suVenta()}
       AND (${fromParam}::date IS NULL OR fecha_conversion >= ${fromParam}::date)
       AND (${toParam}::date IS NULL OR fecha_conversion <= ${toParam}::date)`,
    params
  );

  // Top productos por ingresos
  const { rows: topProductos } = await query(
    `SELECT COALESCE((SELECT pr.nombre FROM products pr WHERE pr.id = conversions.producto_contratado_id),
                    NULLIF(TRIM(regexp_replace(regexp_replace(regexp_replace(producto_contratado, '^[[:space:]]*Producto/servicio:[[:space:]]*servicio[[:space:]]+acad[eé]mico[,;]?[[:space:]]*', '', 'i'), '^[[:space:]]*pago[[:space:]]+(de[[:space:]]+)?(la[[:space:]]+)?(mensualidad|cuota|matr[ií]cula)[^,]*[,]?[[:space:]]*', '', 'i'), '^[[:space:]]*servicio[[:space:]]+acad[eé]mico[[:space:]]*$', '', 'i')), ''), '— sin producto —') as producto,
            ${pAses ? `COALESCE(SUM(${PESO()}), 0)::float8` : 'COUNT(*)::int'} as ventas,
            COALESCE(SUM(importe_total * ${PESO()}), 0)::numeric as total,
            COALESCE(SUM(${COBRADO_DE('conversions')} * ${PESO()}), 0)::numeric as cobrado
     FROM conversions
     WHERE 1=1 ${pFilter} ${suVenta()}
       AND (${fromParam}::date IS NULL OR fecha_conversion >= ${fromParam}::date)
       AND (${toParam}::date IS NULL OR fecha_conversion <= ${toParam}::date)
     GROUP BY COALESCE((SELECT pr.nombre FROM products pr WHERE pr.id = conversions.producto_contratado_id),
                       NULLIF(TRIM(regexp_replace(regexp_replace(regexp_replace(producto_contratado, '^[[:space:]]*Producto/servicio:[[:space:]]*servicio[[:space:]]+acad[eé]mico[,;]?[[:space:]]*', '', 'i'), '^[[:space:]]*pago[[:space:]]+(de[[:space:]]+)?(la[[:space:]]+)?(mensualidad|cuota|matr[ií]cula)[^,]*[,]?[[:space:]]*', '', 'i'), '^[[:space:]]*servicio[[:space:]]+acad[eé]mico[[:space:]]*$', '', 'i')), ''), '— sin producto —')
     ORDER BY total DESC LIMIT 10`,
    params
  );

  // Trend mensual de ingresos cobrados (12 meses) - usa solo projectId
  const trendParams = lista ? [lista] : [];
  const trendFilter = lista ? `AND c.project_id = ANY($1::int[])` : `AND ${SIN_PRUEBAS('c.project_id')}`;
  // Con gestora, su parte de cada cobro. Lleva su propio numero de parametro:
  // esta consulta no usa las fechas.
  let pesoTrend = '1';
  let filtroTrend = '';
  if (pAses) {
    trendParams.push(idsDe(asesoraId));
    const ph = `$${trendParams.length}`;
    pesoTrend = pesoDeLaGestora('c', ph);
    filtroTrend = `AND ${esDeLaGestora('c', ph)}`;
  }
  const { rows: trend } = await query(
    `SELECT to_char(date_trunc('month', fecha), 'YYYY-MM') as mes,
            COALESCE(SUM(importe * ${pesoTrend}), 0)::numeric as ingresos
     FROM conversion_payments cp
     JOIN conversions c ON c.id = cp.conversion_id
     WHERE fecha >= CURRENT_DATE - INTERVAL '12 months'
       ${trendFilter} ${filtroTrend}
     GROUP BY mes ORDER BY mes`,
    trendParams
  );

  // Cuanto pone cada campus (#120).
  //
  // Con una sociedad elegida, «145.221 EUR» no dice de donde salen. Aqui va el
  // mismo periodo y el mismo filtro, partido por proyecto: las mismas cifras
  // que los KPI de arriba, para que sumen y se pueda comprobar.
  //
  // Se sale de `projects` y no de `conversions` para que un campus SIN ventas
  // en el periodo tambien salga, con ceros. Un campus que no aparece se lee
  // como que no existe, y lo que pasa es que no vendio.
  const { rows: porProyecto } = await query(
    `SELECT p.id AS project_id, p.nombre,
            COALESCE(l.total, 0)::int      AS leads,
            COALESCE(cv.total, 0)::int     AS ventas,
            COALESCE(cv.facturado, 0)::numeric AS facturado,
            COALESCE(cv.cobrado, 0)::numeric   AS cobrado
       FROM projects p
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS total FROM leads
          WHERE deleted_at IS NULL AND project_id = p.id ${deLaGestora()}
            AND (${fromParam}::date IS NULL OR created_at >= ${fromParam}::date)
            AND (${toParam}::date IS NULL OR created_at <= ${toParam}::date + INTERVAL '1 day')
       ) l ON TRUE
       LEFT JOIN LATERAL (
         SELECT ${pAses ? `SUM(${PESO()})::float8` : 'COUNT(*)::int'} AS total,
                SUM(importe_total * ${PESO()})  AS facturado,
                SUM(${COBRADO_DE('conversions')} * ${PESO()}) AS cobrado
           FROM conversions
          WHERE project_id = p.id ${suVenta()}
            AND (${fromParam}::date IS NULL OR fecha_conversion >= ${fromParam}::date)
            AND (${toParam}::date IS NULL OR fecha_conversion <= ${toParam}::date)
       ) cv ON TRUE
      WHERE ${lista ? `p.id = ANY($1::int[])` : SIN_PRUEBAS('p.id')}
      ORDER BY cv.cobrado DESC NULLS LAST, p.nombre`,
    // Se reusan los mismos parametros, en el mismo orden: la lista va primero
    // cuando la hay, y luego las dos fechas.
    params
  );

  // Tasa conversion = convertidos / total leads
  const tl = Number(leadsKpi[0].total || 0);
  const conv = Number(leadsKpi[0].convertido || 0);
  const tasa_conversion = tl > 0 ? Math.round((conv / tl) * 1000) / 10 : 0;

  return {
    leads: leadsKpi[0],
    leads_por_canal: byCanal,
    leads_por_gestor: byGestor,
    conversions: convKpi[0],
    top_productos: topProductos,
    // `pg` devuelve NUMERIC como CADENA, y Recharts entonces ordena el eje como
    // texto: «9481.50» le sale mayor que «23076.96» y la linea se sale por
    // arriba del recuadro. Se devuelven numeros, como ya hace la serie del panel.
    ingresos_mensual: trend.map((r) => ({ mes: r.mes, ingresos: Number(r.ingresos) })),
    por_proyecto: porProyecto.map((r) => ({
      ...r,
      facturado: Number(r.facturado),
      cobrado: Number(r.cobrado),
    })),
    tasa_conversion,
  };
}

// ── Helpers de filtro para los reportes descargables ─────────────────────
// De quien es cada fila, para cuando una gestora mira sus propios informes.
// En las consultas de leads manda el responsable; en las de ventas y cobros, la
// vendedora de la venta y, si no tiene, el responsable del lead — el mismo
// criterio que usa el panel de asesoras.
// Se resuelve con subconsulta al lead y no con el alias `l` porque hay consultas
// (resumenMensual, formacionesMasVendidas) que no lo tienen en el FROM.
//
// Devuelve un PREDICADO, no una columna: con las ventas compartidas «de quien
// es esto» ya no se responde con un solo identificador. Una venta repartida
// entre dos gestoras es de las dos, y la vista conversion_reparto es la que
// sabe resolverlo --una fila por venta y gestora, tenga reparto o no--.
// `asesoraId` puede ser una persona o una LISTA (09/11/2026): el equipo de una
// administradora con gestoras a su cargo. Por eso todas las comparaciones van
// con `= ANY($n::int[])` y el parámetro se empuja siempre como lista.
const idsDe = (v) => [].concat(v).map(Number);

function filtroAsesora(projectCol, ph) {
  // Nivel PROSPECTO: la ficha es de su gestora, y tambien de quien comparte su
  // venta. Si no, quien puso la mitad de una venta no veria ni al cliente.
  if (projectCol.startsWith('l.')) {
    return `(l.responsable_id = ANY(${ph}::int[])
             OR EXISTS (SELECT 1 FROM conversion_reparto r
                         WHERE r.lead_id = l.id AND r.vendedora_id = ANY(${ph}::int[]) AND r.compartida))`;
  }
  // Nivel VENTA. Sustituye al COALESCE(vendedora_id, responsable_id) de antes:
  // hace lo mismo cuando la venta no esta repartida, y ademas encuentra las que
  // si lo estan.
  return esDeLaGestora(projectCol.startsWith('c.') ? 'c' : '', ph);
}

function buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, dateCol, projectCol = 'project_id') {
  const params = [];
  const cond = [];
  let idx = 1;
  const lista = comoLista(projectId, projectIds);
  if (lista) { cond.push(`${projectCol} = ANY($${idx++}::int[])`); params.push(lista); }
  else cond.push(SIN_PRUEBAS(projectCol));
  if (from) { cond.push(`${dateCol}::date >= $${idx++}::date`); params.push(from); }
  if (to) { cond.push(`${dateCol}::date <= $${idx++}::date`); params.push(to); }
  // Si viene asesora, el informe se recorta a lo suyo. Lo impone el controlador
  // cuando quien pregunta es una gestora, asi que no puede pedir lo de otra.
  // El parametro se referencia dos veces en el caso del prospecto, pero se
  // empuja UNA: en Postgres $1 puede repetirse dentro de la misma consulta.
  if (asesoraId) { cond.push(filtroAsesora(projectCol, `$${idx++}`)); params.push(idsDe(asesoraId)); }
  // País de entrada (#221): el del prospecto, o el del prospecto de la venta.
  // (`paisEntrada` y no `pais`: `pais` es el del teléfono, el de «Ventas por país».)
  if (paisEntrada) { cond.push(`${filtroPais(projectCol)} = $${idx++}`); params.push(paisEntrada); }
  return { where: cond.length ? 'WHERE ' + cond.join(' AND ') : '', params };
}

// El país de entrada en el nivel del informe, con la misma regla que
// `filtroAsesora`: `l.` es el prospecto; `c.` o nada, la venta (#221).
function filtroPais(projectCol) {
  if (projectCol.startsWith('l.')) return sqlPaisDelLead('l');
  return sqlPaisDeLaVenta(projectCol.startsWith('c.') ? 'c' : '');
}

// La zona de la aplicacion, la misma que usa el listado de prospectos. Sin
// esto el informe partia el dia a medianoche UTC y los listados a medianoche
// de Madrid: un lead de las 22:50 del dia 30 caia en meses distintos segun
// quien preguntara, y la tabla no cuadraba con la descarga.
const TZ = process.env.APP_TIMEZONE || 'Europe/Madrid';
const ENTRY = `(COALESCE(l.fecha_solicitud, l.created_at) AT TIME ZONE '${TZ}')`;

// ── SEGUIMIENTO Y TIEMPOS ───────────────────────────────────────────────────
//
// Dos preguntas distintas, y por eso van separadas en la respuesta:
//
//   LA COHORTE   de los que ENTRARON en el periodo: a cuantos se les hizo
//                seguimiento, cuanto se tardo en tocarles y cuanto en venderles.
//                Sigue a las MISMAS personas, asi que los porcentajes y los
//                tiempos significan algo.
//
//   LA ACTIVIDAD lo que se hizo DURANTE el periodo, entrara quien entrara. Es
//                el trabajo del mes, no el resultado de una cohorte.
//
// Mezclarlas es lo que hace que un panel diga «60 % contactados» y nadie sepa
// si es de los que entraron o de los que se tocaron.
//
// Se usa la MEDIANA, no la media: el CRM se cargo con historico y hay leads de
// hace un ano contactados ayer. Una sola fila asi se lleva la media al garete;
// la mediana ni se entera.
export async function seguimientoYTiempos({ projectId, projectIds, from, to, asesoraId }) {
  const lista = comoLista(projectId, projectIds);
  const par = [];
  let i = 1;
  const pProj = lista ? `AND l.project_id = ANY($${i++}::int[])` : `AND ${SIN_PRUEBAS('l.project_id')}`;
  if (lista) par.push(lista);
  const pDesde = from ? `$${i++}` : null;
  if (from) par.push(from);
  const pHasta = to ? `$${i++}` : null;
  if (to) par.push(to);
  const pAses = asesoraId ? `AND l.responsable_id = ANY($${i++}::int[])` : '';
  if (asesoraId) par.push(idsDe(asesoraId));

  const entre = (col) => [
    pDesde ? `AND ${col} >= ${pDesde}::date` : '',
    pHasta ? `AND ${col} <= ${pHasta}::date` : '',
  ].join(' ');

  const { rows: coh } = await query(
    `WITH cohorte AS (
       SELECT l.id, ${ENTRY} AS entro
         FROM leads l
        WHERE l.deleted_at IS NULL ${pProj} ${pAses} ${entre(`${ENTRY}::date`)}
     ),
     -- Una nota interna no es haber contactado a nadie: para el «tiempo hasta
     -- el primer contacto» solo cuentan llamada, WhatsApp y correo.
     primer AS (
       SELECT li.lead_id, MIN(li.fecha AT TIME ZONE '${TZ}') AS primera
         FROM lead_interactions li JOIN cohorte co ON co.id = li.lead_id
        WHERE li.tipo <> 'nota' GROUP BY li.lead_id
     ),
     tocado AS (
       SELECT DISTINCT li.lead_id FROM lead_interactions li JOIN cohorte co ON co.id = li.lead_id
     ),
     -- La primera venta de cada persona, con LA MISMA regla que la tasa de
     -- cierre (#39). Son las tres condiciones de VENTA_CERRADA
     -- (sin comillas invertidas: esto vive dentro de una plantilla de JS y una
     -- sola la cierra a media consulta):
     --
     --   sin mensualidades  pagar la cuota de algo ya comprado no es
     --                      convertirse otra vez;
     --   con algun cobro    una conversion sin un euro cobrado es una
     --                      intencion, no una venta;
     --   posterior a entrar una carga de clientes viejos —metidos con fecha
     --                      de hoy y venta de enero— parecia que compraban
     --                      nada mas llegar.
     --
     -- Faltaban las dos ultimas, y por eso este panel decia «compraron 3 de
     -- 20» justo debajo de una tasa de cierre que decia «2 de 20». Dos cuentas
     -- de lo mismo, en la misma pantalla, con numeros distintos: es lo que el
     -- #39 da como razon de que no se crea ninguno de los dos.
     venta AS (
       SELECT cv.lead_id, MIN(cv.fecha_conversion) AS vendida
         FROM conversions cv JOIN cohorte co ON co.id = cv.lead_id
        WHERE cv.es_mensualidad IS NOT TRUE
          AND cv.fecha_conversion >= co.entro::date
          AND EXISTS (SELECT 1 FROM conversion_payments p WHERE p.conversion_id = cv.id)
        GROUP BY cv.lead_id
     )
     SELECT count(*)::int AS entraron,
            count(t.lead_id)::int AS con_seguimiento,
            count(p.lead_id)::int AS contactados,
            count(v.lead_id)::int AS compraron,
            percentile_cont(0.5) WITHIN GROUP (
              ORDER BY EXTRACT(EPOCH FROM (p.primera - co.entro))) AS mediana_primer_contacto_seg,
            percentile_cont(0.5) WITHIN GROUP (
              ORDER BY (v.vendida - co.entro::date)) AS mediana_dias_venta
       FROM cohorte co
       LEFT JOIN primer p ON p.lead_id = co.id
       LEFT JOIN tocado t ON t.lead_id = co.id
       LEFT JOIN venta  v ON v.lead_id = co.id`,
    par
  );

  const { rows: act } = await query(
    `SELECT count(*)::int AS toques,
            count(DISTINCT li.lead_id)::int AS personas,
            count(*) FILTER (WHERE li.tipo = 'whatsapp')::int AS whatsapp,
            count(*) FILTER (WHERE li.tipo = 'llamada')::int  AS llamada,
            count(*) FILTER (WHERE li.tipo = 'email')::int    AS email,
            count(*) FILTER (WHERE li.tipo = 'nota')::int     AS nota
       FROM lead_interactions li
       JOIN leads l ON l.id = li.lead_id
      WHERE l.deleted_at IS NULL ${pProj} ${pAses}
            ${entre(`(li.fecha AT TIME ZONE '${TZ}')::date`)}`,
    par
  );

  // ESCRITO CONTRA VOZ (#180, gemela de CRM#128).
  //
  // Diego: «en los canales de ventas hay que diferenciar cuanto es escrito, por
  // voz en el caso de WhatsApp, si envian audios o no». Y no es curiosidad: el
  // documento comercial dice que el saludo del dia 1 «funciona mejor en nota de
  // voz, sube mucho la tasa de respuesta». Hasta ahora eso se repetia de oidas
  // porque no habia forma de contarlo.
  //
  // Sale de `wa_mensajes`, no de `lead_interactions`: la interaccion apunta que
  // hubo un WhatsApp, pero no de que tipo. El dato ya estaba guardado.
  //
  // Solo lo SALIENTE. Lo que se mide es lo que hace la gestora, no lo que le
  // mandan: contar los audios que recibe diria que trabaja mas quien tiene
  // clientes habladores.
  //
  // `sticker` no cuenta como escrito ni como voz — no es un mensaje comercial —
  // y las fotos y documentos van a su propia columna: mandar el dossier no es
  // «escribir», y meterlo en el mismo saco desdibujaria justo lo que se compara.
  const { rows: vozTexto } = await query(
    `SELECT count(*) FILTER (WHERE m.tipo = 'texto')::int    AS escrito,
            count(*) FILTER (WHERE m.tipo = 'audio')::int    AS voz,
            count(*) FILTER (WHERE m.tipo IN ('imagen', 'video', 'documento'))::int AS adjunto
       FROM wa_mensajes m
       JOIN wa_conversaciones c ON c.id = m.conversacion_id
       JOIN leads l ON l.id = c.lead_id
      WHERE m.direccion = 'saliente'
        AND l.deleted_at IS NULL ${pProj} ${pAses}
            ${entre(`(m.ts AT TIME ZONE '${TZ}')::date`)}`,
    par
  ).catch((err) => {
    // Sin las tablas de WhatsApp —un CRM donde no se ha instalado— el informe
    // entero no puede caerse por una fila de mas.
    if (err.code !== '42P01') throw err;
    return { rows: [{ escrito: 0, voz: 0, adjunto: 0 }] };
  });

  // EL EMBUDO: cuantos llegan al seguimiento 1, al 2, al 3...
  //
  // Es lo que convierte «99 % con seguimiento» en algo accionable: enseña
  // DONDE se cae la gente. Y de cada nivel, cuantos acabaron comprando y
  // cuanto se tardo desde el toque anterior.
  //
  // Los niveles son ACUMULATIVOS: quien llega al 3 esta contado tambien en el
  // 1 y en el 2, porque «llego al tercero» quiere decir que paso por los otros.
  // Por eso la columna de compras baja sola segun se profundiza.
  //
  // El numero de seguimiento sale del ORDEN de los contactos, no del paso
  // comercial: hoy el CRM no guarda a que paso corresponde cada toque. Cuando
  // exista la agenda por persona (#89/#90) se podra atar cada contacto a su
  // paso y esto dejara de ser una aproximacion.
  const { rows: emb } = await query(
    `WITH cohorte AS (
       SELECT l.id, ${ENTRY} AS entro
         FROM leads l
        WHERE l.deleted_at IS NULL ${pProj} ${pAses} ${entre(`${ENTRY}::date`)}
     ),
     toques AS (
       SELECT li.lead_id, (li.fecha AT TIME ZONE '${TZ}') AS cuando,
              ROW_NUMBER() OVER (PARTITION BY li.lead_id ORDER BY li.fecha, li.id) AS n
         FROM lead_interactions li JOIN cohorte co ON co.id = li.lead_id
        WHERE li.tipo <> 'nota'
     ),
     -- Misma regla que arriba y que la tasa de cierre (#39): sin
     -- mensualidades, con algun cobro y posterior a la entrada. Si el embudo
     -- contara distinto, la columna «compraron» de cada escalon no sumaria lo
     -- que dice el bloque de arriba y la tabla se leeria como rota.
     compro AS (
       SELECT DISTINCT cv.lead_id FROM conversions cv JOIN cohorte co ON co.id = cv.lead_id
        WHERE cv.es_mensualidad IS NOT TRUE
          AND cv.fecha_conversion >= co.entro::date
          AND EXISTS (SELECT 1 FROM conversion_payments p WHERE p.conversion_id = cv.id)
     ),
     -- Cuanto se tardo desde el contacto anterior; para el primero, desde que
     -- entro la persona.
     hueco AS (
       SELECT t.lead_id, t.n,
              EXTRACT(EPOCH FROM (t.cuando - COALESCE(
                LAG(t.cuando) OVER (PARTITION BY t.lead_id ORDER BY t.n), co.entro))) AS seg
         FROM toques t JOIN cohorte co ON co.id = t.lead_id
     )
     SELECT t.n::int AS nivel,
            count(DISTINCT t.lead_id)::int AS personas,
            count(DISTINCT t.lead_id) FILTER (WHERE cp.lead_id IS NOT NULL)::int AS compraron,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY h.seg) AS mediana_desde_anterior_seg
       FROM toques t
       LEFT JOIN compro cp ON cp.lead_id = t.lead_id
       LEFT JOIN hueco h ON h.lead_id = t.lead_id AND h.n = t.n
      WHERE t.n <= 6
      GROUP BY t.n ORDER BY t.n`,
    par
  );

  const c0 = coh[0];
  const entraron = Number(c0.entraron);
  const pct = (n) => (entraron > 0 ? Math.round((Number(n) * 1000) / entraron) / 10 : 0);
  return {
    cohorte: {
      entraron,
      con_seguimiento: Number(c0.con_seguimiento),
      contactados: Number(c0.contactados),
      compraron: Number(c0.compraron),
      pct_con_seguimiento: pct(c0.con_seguimiento),
      pct_contactados: pct(c0.contactados),
      pct_compraron: pct(c0.compraron),
      // Segundos y dias, en numeros: la pantalla decide como se leen.
      mediana_primer_contacto_seg: c0.mediana_primer_contacto_seg == null
        ? null : Number(c0.mediana_primer_contacto_seg),
      mediana_dias_venta: c0.mediana_dias_venta == null
        ? null : Number(c0.mediana_dias_venta),
      embudo: emb.map((r) => ({
        nivel: Number(r.nivel),
        personas: Number(r.personas),
        compraron: Number(r.compraron),
        pct: pct(r.personas),
        tasa: Number(r.personas) > 0
          ? Math.round((Number(r.compraron) * 1000) / Number(r.personas)) / 10 : 0,
        mediana_desde_anterior_seg: r.mediana_desde_anterior_seg == null
          ? null : Number(r.mediana_desde_anterior_seg),
      })),
    },
    actividad: {
      toques: Number(act[0].toques),
      personas: Number(act[0].personas),
      por_tipo: {
        whatsapp: Number(act[0].whatsapp),
        llamada: Number(act[0].llamada),
        email: Number(act[0].email),
        nota: Number(act[0].nota),
      },
      // Cuantas veces se toca a cada persona, de media. Aqui la media SI vale:
      // no hay cola larga, y «2,3 toques por persona» se entiende solo.
      toques_por_persona: Number(act[0].personas) > 0
        ? Math.round((Number(act[0].toques) * 10) / Number(act[0].personas)) / 10 : 0,
      // Lo que sale por WhatsApp, separado (#180). El porcentaje se calcula
      // sobre escrito + voz y no sobre el total: un dossier mandado no compite
      // con una nota de voz, y meterlo en el divisor haria bajar el numero por
      // trabajar bien.
      whatsapp_saliente: {
        escrito: Number(vozTexto[0].escrito),
        voz: Number(vozTexto[0].voz),
        adjunto: Number(vozTexto[0].adjunto),
        pct_voz: (Number(vozTexto[0].escrito) + Number(vozTexto[0].voz)) > 0
          ? Math.round((Number(vozTexto[0].voz) * 1000)
              / (Number(vozTexto[0].escrito) + Number(vozTexto[0].voz))) / 10
          : 0,
      },
    },
  };
}

// ── LA TASA DE CIERRE ───────────────────────────────────────────────────────
//
// De los prospectos que ENTRARON en el periodo, cuantos han comprado.
//
// Se escribe UNA vez y de aqui la usan todas las pantallas. Antes habia cinco
// definiciones distintas y sobre el mismo periodo (enero→11 de agosto de 2026)
// daban desde 10,75 % hasta 15,40 %, asi que la gestora veia dos porcentajes
// distintos de lo mismo en la misma pantalla y no se creia ninguno.
//
// Las tres decisiones que la definen, y por que:
//
// · El numerador esta DENTRO del denominador. Tres de las cinco dividian las
//   ventas del periodo entre los leads del periodo, que son dos grupos
//   distintos de gente: 10 ventas de 2026 son de leads entrados antes. Eso no
//   es un porcentaje —con la captacion parada y ventas de cartera vieja puede
//   pasar del 100 %—. Aqui se cuentan leads contra leads.
//
// · Vale la VENTA, no el estado del lead. El estado 'convertido' se pone a mano
//   y se queda: 297 leads lo tienen, pero solo 256 tienen venta con cobro.
//
// · La venta tiene que tener algun cobro y no ser una mensualidad. 52
//   conversiones del periodo no tienen ni un euro cobrado: son proformas que el
//   cliente no llego a pagar, y contarlas como cierres es contar humo.
//
// La venta ademas ha de ser POSTERIOR a la entrada del lead. Sin eso, la carga
// masiva de clientes viejos —metidos con fecha de julio y venta de enero—
// aparecia como si hubieran comprado nada mas llegar.
const VENTA_CERRADA = (entry) => `EXISTS (
  SELECT 1 FROM conversions cv
   WHERE cv.lead_id = l.id
     AND cv.fecha_conversion >= ${entry}::date
     AND NOT cv.es_mensualidad
     AND EXISTS (SELECT 1 FROM conversion_payments p WHERE p.conversion_id = cv.id))`;

// Ojo con el mes en curso: el 84 % de los que compran lo hacen en la misma
// semana de entrar y el 95 % dentro del mes, asi que un mes cerrado ya no se
// mueve — pero el que esta corriendo SIEMPRE sale bajo. Por eso cada fila dice
// si esta madura o no, y quien pinte un baremo no debe puntuar las que no lo
// esten: seria empezar el mes en rojo por definicion.
const DIAS_PARA_MADURAR = 30;

// Una fila por mes de ENTRADA + el total. No hace medias de medias: el total
// se calcula sobre la suma, que no es lo mismo cuando los meses son desiguales.
export async function tasaDeCierre({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const f = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, ENTRY, 'l.project_id');
  const { rows } = await query(
    `SELECT to_char(date_trunc('month', ${ENTRY}), 'YYYY-MM') AS mes,
            COUNT(*)::int AS leads,
            COUNT(*) FILTER (WHERE ${VENTA_CERRADA(ENTRY)})::int AS cerrados,
            -- Madura = ha pasado un mes desde que se cerro el mes de entrada.
            (date_trunc('month', ${ENTRY}) + INTERVAL '1 month'
               + INTERVAL '${DIAS_PARA_MADURAR} days' <= NOW()) AS madura
       FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
       ${f.where}
      GROUP BY 1, 4
      ORDER BY 1`,
    f.params
  );

  const meses = rows.map((r) => ({
    mes: r.mes,
    leads: r.leads,
    cerrados: r.cerrados,
    tasa: r.leads > 0 ? Math.round((r.cerrados * 10000) / r.leads) / 100 : 0,
    madura: r.madura,
  }));

  const leads = meses.reduce((s, m) => s + m.leads, 0);
  const cerrados = meses.reduce((s, m) => s + m.cerrados, 0);
  return {
    leads,
    cerrados,
    tasa: leads > 0 ? Math.round((cerrados * 10000) / leads) / 100 : 0,
    meses,
    // Para que la pantalla pueda explicar el numero sin repetir la regla.
    definicion: 'De los prospectos que entraron en el periodo, los que han comprado: '
      + 'venta con algún cobro, posterior a su entrada y sin contar mensualidades.',
  };
}

// Los dos sumandos, uno a uno, para el «¿de dónde sale?». `lado` dice cual:
// 'cerrados' son los que compraron y 'todos' el total de entrados.
export async function detalleTasaDeCierre({ projectId, projectIds, from, to, asesoraId, paisEntrada = null, lado = 'cerrados', limit = 500 }) {
  const f = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, ENTRY, 'l.project_id');
  const soloCerrados = lado === 'cerrados' ? `AND ${VENTA_CERRADA(ENTRY)}` : '';
  const where = f.where ? `${f.where} ${soloCerrados}` : (soloCerrados ? `WHERE ${soloCerrados.slice(4)}` : '');
  const { rows } = await query(
    `SELECT l.id, l.nombre, l.email, l.telefono,
            ${ENTRY}::date AS entrada,
            u.nombre AS gestora,
            (SELECT MIN(cv.fecha_conversion) FROM conversions cv
              WHERE cv.lead_id = l.id AND cv.fecha_conversion >= ${ENTRY}::date
                AND NOT cv.es_mensualidad
                AND EXISTS (SELECT 1 FROM conversion_payments p WHERE p.conversion_id = cv.id)) AS fecha_venta
       FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
       LEFT JOIN users u ON u.id = l.responsable_id
       ${where}
      ORDER BY entrada DESC, l.id DESC
      LIMIT ${Number(limit) || 500}`,
    f.params
  );
  return rows;
}

// El reporte general mezcla dos hechos con fechas distintas:
// - prospecto sin venta: fecha de entrada;
// - cliente con venta: fecha de conversión.
// Filtrar todo por la fecha de entrada hacía que una importación de ventas
// históricas pareciera generar cientos de ventas el día de la importación.
function buildGeneralFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const params = [];
  const cond = [];
  let idx = 1;
  const lista = comoLista(projectId, projectIds);
  // Estos dos informes son de LEADS: una fila por contacto. Se filtran por fecha
  // de ENTRADA, la misma regla que anuncia el panel, para que el numero de filas
  // sea exactamente el de "leads recibidos" y los dos cuadren.
  //
  // Antes se usaba una fecha mixta —la de la venta si el lead habia comprado, la
  // de entrada si no— y colaba leads antiguos que compraron dentro del rango: en
  // julio de 2026 el panel decia 1.638 y la descarga traia 1.649.
  //
  // Esas ventas no se pierden: salen en los informes de ventas, que filtran por
  // fecha de venta.
  const reportDate = `${ENTRY}::date`;
  if (lista) { cond.push(`l.project_id = ANY($${idx++}::int[])`); params.push(lista); }
  // Una gestora solo ve sus contactos: los suyos o los de sus ventas.
  if (asesoraId) {
    const ph = `$${idx++}`;
    cond.push(`(COALESCE(conv.vendedora_id, l.responsable_id) = ANY(${ph}::int[])
                OR EXISTS (SELECT 1 FROM conversion_reparto r
                            WHERE r.lead_id = l.id AND r.vendedora_id = ANY(${ph}::int[]) AND r.compartida))`);
    params.push(idsDe(asesoraId));
  }
  if (from) { cond.push(`${reportDate} >= $${idx++}::date`); params.push(from); }
  if (to) { cond.push(`${reportDate} <= $${idx++}::date`); params.push(to); }
  if (paisEntrada) { cond.push(`${sqlPaisDelLead('l')} = $${idx++}`); params.push(paisEntrada); }
  return { where: cond.length ? 'WHERE ' + cond.join(' AND ') : '', params };
}

// País: leads no tiene columna 'pais'. pais_fiscal si existe, si no lo derivamos
// del prefijo internacional del teléfono.
const PAIS = `COALESCE(NULLIF(l.pais_fiscal, ''), CASE
    WHEN l.telefono LIKE '+34%' THEN 'España'
    WHEN l.telefono LIKE '+52%' THEN 'México'
    WHEN l.telefono LIKE '+57%' THEN 'Colombia'
    WHEN l.telefono LIKE '+593%' THEN 'Ecuador'
    WHEN l.telefono LIKE '+51%' THEN 'Perú'
    WHEN l.telefono LIKE '+54%' THEN 'Argentina'
    WHEN l.telefono LIKE '+56%' THEN 'Chile'
    WHEN l.telefono LIKE '+58%' THEN 'Venezuela'
    WHEN l.telefono LIKE '+591%' THEN 'Bolivia'
    WHEN l.telefono LIKE '+598%' THEN 'Uruguay'
    WHEN l.telefono LIKE '+595%' THEN 'Paraguay'
    WHEN l.telefono LIKE '+502%' THEN 'Guatemala'
    WHEN l.telefono LIKE '+503%' THEN 'El Salvador'
    WHEN l.telefono LIKE '+504%' THEN 'Honduras'
    WHEN l.telefono LIKE '+505%' THEN 'Nicaragua'
    WHEN l.telefono LIKE '+506%' THEN 'Costa Rica'
    WHEN l.telefono LIKE '+507%' THEN 'Panamá'
    WHEN l.telefono LIKE '+1%' THEN 'USA/Canadá'
    ELSE NULL END)`;

// 1) RESUMEN MENSUAL
export async function resumenMensual({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const e = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, ENTRY, 'l.project_id');
  const c = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'fecha_conversion', 'project_id');
  const cSql = c.where.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + e.params.length}`);
  // Con gestora, su PARTE de cada venta (#1257): la compartida le cuenta la mitad.
  // Su parametro va el ultimo.
  const params = [...e.params, ...c.params];
  let peso = '1';
  if (asesoraId) {
    params.push(idsDe(asesoraId));
    peso = pesoDeLaGestora('conversions', `$${params.length}`);
  }
  const { rows } = await query(
    `WITH entrados AS (
       SELECT to_char(date_trunc('month', ${ENTRY}), 'YYYY-MM') AS mes, COUNT(*)::int AS prospectos
       FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l ${e.where} GROUP BY 1
     ), convertidos AS (
       SELECT to_char(date_trunc('month', fecha_conversion), 'YYYY-MM') AS mes,
              COUNT(*)::int AS convertidos,
              COALESCE(SUM(importe_total * ${peso}),0)::numeric AS ventas,
              COALESCE(SUM(${COBRADO_DE('conversions')} * ${peso}),0)::numeric AS cobrado
       FROM conversions ${cSql} GROUP BY 1
     )
     SELECT COALESCE(e.mes, c.mes) AS mes,
            COALESCE(e.prospectos,0) AS prospectos,
            COALESCE(c.convertidos,0) AS convertidos,
            CASE WHEN COALESCE(e.prospectos,0) > 0
                 THEN ROUND(COALESCE(c.convertidos,0)::numeric / e.prospectos * 100, 1)
                 ELSE 0 END AS tasa_conversion,
            COALESCE(c.ventas,0) AS ventas,
            COALESCE(c.cobrado,0) AS cobrado
     FROM entrados e FULL OUTER JOIN convertidos c ON e.mes = c.mes
     ORDER BY mes`,
    params
  );
  return rows;
}

// 2) PROSPECTOS (por entrada, con valor estimado)
export async function prospectosReport({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const { where, params } = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, ENTRY, 'l.project_id');
  const { rows } = await query(
    `SELECT p.nombre AS proyecto, l.nombre, l.telefono, l.email, l.status AS estado, l.pais_origen AS pais_entrada,
            prod.nombre AS producto, prod.precio AS valor_estimado, prod.moneda,
            u.nombre AS responsable, ${ENTRY} AS fecha_entrada
     FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
     LEFT JOIN products prod ON prod.id = l.producto_interes_id
     LEFT JOIN users u ON u.id = l.responsable_id
     LEFT JOIN projects p ON p.id = l.project_id
     ${where}
     ORDER BY fecha_entrada DESC`,
    params
  );
  return rows;
}

// 3) VENTAS: una fila por conversión, filtrada por fecha de venta.
// Los pagos/abonos pertenecen al reporte de cobros y no deben inflar ventas.
export async function ventasReport({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const { where, params } = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'c.fecha_conversion', 'c.project_id');
  const { rows } = await query(
    `SELECT c.id AS venta_id,
            c.fecha_conversion AS fecha_venta,
            l.nombre AS cliente,
            c.producto_contratado AS formacion,
            c.importe_total AS venta_total,
            cob.cobrado,
            GREATEST(c.importe_total - cob.cobrado, 0) AS pendiente,
            CASE
              WHEN cob.cobrado >= c.importe_total THEN 'Pagada'
              WHEN cob.cobrado > 0 THEN 'Pago parcial'
              ELSE 'Pendiente'
            END AS estado_pago,
            ${PAIS} AS pais,
            l.pais_origen AS pais_entrada,
            c.metodo_pago,
            l.status AS estado,
            u.nombre AS responsable,
            p.nombre AS proyecto
     FROM conversions c
     CROSS JOIN LATERAL (SELECT ${COBRADO_DE('c')} AS cobrado) cob
     LEFT JOIN leads l ON l.id = c.lead_id
     -- Se atribuye a la vendedora de la VENTA; si no la tiene, al responsable del lead.
     LEFT JOIN users u ON u.id = COALESCE(c.vendedora_id, l.responsable_id)
     LEFT JOIN projects p ON p.id = c.project_id
     ${where}
     ORDER BY c.fecha_conversion DESC, c.id DESC`,
    params
  );
  return rows;
}

// 4) GENERAL (prospectos + estimado + real)
export async function generalReport({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const { where, params } = buildGeneralFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada });
  const { rows } = await query(
    `SELECT p.nombre AS proyecto, l.nombre, l.telefono, l.email, l.status AS estado, l.pais_origen AS pais_entrada,
            ${PAIS} AS pais,
            prod.nombre AS producto_interes, prod.precio AS valor_estimado,
            conv.producto_contratado, conv.importe_total AS venta_total,
            conv.cobrado AS venta_cobrado,
            GREATEST(conv.importe_total - conv.cobrado, 0) AS venta_pendiente,
            conv.metodo_pago, conv.fecha_conversion AS fecha_venta,
            COALESCE(uv.nombre, u.nombre) AS responsable, ${ENTRY} AS fecha_entrada
     FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
     LEFT JOIN products prod ON prod.id = l.producto_interes_id
     LEFT JOIN users u ON u.id = l.responsable_id
     LEFT JOIN projects p ON p.id = l.project_id
     LEFT JOIN LATERAL (
       -- Lo cobrado, de sus pagos (#692). Sin venta, conv es NULL entero.
       SELECT c.*, ${COBRADO_DE('c')} AS cobrado FROM conversions c WHERE c.lead_id = l.id
       ORDER BY c.fecha_conversion DESC LIMIT 1
     ) conv ON TRUE
     -- Si la venta tiene vendedora propia, ella manda sobre el responsable del lead.
     LEFT JOIN users uv ON uv.id = conv.vendedora_id
     ${where}
     ORDER BY fecha_entrada DESC`,
    params
  );
  return rows;
}

// 5) GENERAL + FACTURACIÓN
export async function generalFacturacionReport({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const { where, params } = buildGeneralFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada });
  const { rows } = await query(
    `SELECT p.nombre AS proyecto, l.nombre, l.telefono, l.status AS estado,
            prod.nombre AS producto_interes, prod.precio AS valor_estimado,
            conv.producto_contratado, conv.importe_total AS venta_total,
            conv.cobrado AS venta_cobrado,
            GREATEST(conv.importe_total - conv.cobrado, 0) AS venta_pendiente,
            conv.fecha_conversion AS fecha_venta,
            COALESCE(fac.num_facturas, 0) AS num_facturas,
            COALESCE(fac.facturado, 0) AS facturado,
            fac.codigos AS facturas,
            COALESCE(uv.nombre, u.nombre) AS responsable, ${ENTRY} AS fecha_entrada
     FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
     LEFT JOIN products prod ON prod.id = l.producto_interes_id
     LEFT JOIN users u ON u.id = l.responsable_id
     LEFT JOIN projects p ON p.id = l.project_id
     LEFT JOIN LATERAL (
       -- Lo cobrado, de sus pagos (#692). Sin venta, conv es NULL entero.
       SELECT c.*, ${COBRADO_DE('c')} AS cobrado FROM conversions c WHERE c.lead_id = l.id
       ORDER BY c.fecha_conversion DESC LIMIT 1
     ) conv ON TRUE
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS num_facturas,
              COALESCE(SUM(i.total),0)::numeric AS facturado,
              string_agg(i.codigo, ', ' ORDER BY i.numero) AS codigos
       FROM invoices i
       WHERE i.conversion_id = conv.id AND i.estado <> 'cancelada' AND i.tipo = 'normal'
     ) fac ON TRUE
     -- Si la venta tiene vendedora propia, ella manda sobre el responsable del lead.
     LEFT JOIN users uv ON uv.id = conv.vendedora_id
     ${where}
     ORDER BY fecha_entrada DESC`,
    params
  );
  return rows;
}

// 6) COBROS POR MES (cuotas)
export async function cobrosMensuales({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const { where, params } = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'cp.fecha', 'c.project_id');
  const { rows } = await query(
    `SELECT to_char(date_trunc('month', cp.fecha), 'YYYY-MM') AS mes,
            cp.fecha, l.nombre AS cliente, c.producto_contratado AS producto,
            cp.importe, c.metodo_pago, p.nombre AS proyecto
     FROM conversion_payments cp
     JOIN conversions c ON c.id = cp.conversion_id
     LEFT JOIN leads l ON l.id = c.lead_id
     LEFT JOIN projects p ON p.id = c.project_id
     ${where}
     ORDER BY cp.fecha DESC, cp.id DESC`,
    params
  );
  return rows;
}

// 6b) LO MISMO, NETO DE REEMBOLSOS: para el conector de Claude (puerta 3,
// CRM#806). Son los mismos cobros que «cobrosMensuales» (`tipo: 'cobro'`) y,
// además, cada reembolso en negativo y por SU fecha (`tipo: 'reembolso'`): así la
// suma de un mes es lo que de verdad se quedó ese mes. La pantalla de Reportes
// sigue con «cobrosMensuales» tal cual.
//
// Un reembolso que llega de Stripe (`origen = 'stripe'`) se guarda en la moneda
// ORIGINAL del cargo, mientras que su cobro está en euros liquidados: si el cargo
// era en otra moneda, se pasa a euros con la proporción de ese cargo. Sin esto,
// un reembolso de 100.000 COP restaba 100.000 € (revisión de la PR, 16/11).
export async function cobrosMensualesNetos(filtros) {
  const cobros = await cobrosMensuales(filtros);
  const { where, params } = buildFilter(filtros, 'cr.fecha', 'c.project_id');
  const { rows: reembolsos } = await query(
    `SELECT to_char(date_trunc('month', cr.fecha), 'YYYY-MM') AS mes,
            cr.fecha, l.nombre AS cliente, c.producto_contratado AS producto,
            -(CASE WHEN conv.factor IS NOT NULL THEN ROUND(cr.importe * conv.factor, 2) ELSE cr.importe END) AS importe,
            'reembolso' AS metodo_pago, p.nombre AS proyecto
     FROM conversion_refunds cr
     JOIN conversions c ON c.id = cr.conversion_id
     LEFT JOIN leads l ON l.id = c.lead_id
     LEFT JOIN projects p ON p.id = c.project_id
     LEFT JOIN LATERAL (
       SELECT sp.amount / (sp.metadata->>'original_amount')::numeric AS factor
         FROM stripe_payments sp
        WHERE cr.origen = 'stripe' AND cr.payment_id IS NOT NULL
          AND sp.conversion_payment_id = cr.payment_id
          AND (sp.metadata->>'original_amount') ~ '^[0-9.]+$'
          AND (sp.metadata->>'original_amount')::numeric > 0
        LIMIT 1
     ) conv ON true
     ${where}
     ORDER BY cr.fecha DESC, cr.id DESC`,
    params
  );
  const hora = (f) => new Date(f).getTime();
  return [
    ...cobros.map((r) => ({ ...r, tipo: 'cobro' })),
    ...reembolsos.map((r) => ({ ...r, tipo: 'reembolso' })),
  ].sort((a, b) => hora(b.fecha) - hora(a.fecha));
}

// 7) VENTAS POR VENDEDORA. Ojo con las dos fechas: lo VENDIDO se cuenta por la
// fecha de la venta, pero lo COBRADO se cuenta por la fecha de cada pago. Antes
// se sumaba el importe_pagado de las ventas del rango, que mete en el periodo
// dinero cobrado en otros meses (y deja fuera lo que se cobra ahora de ventas
// antiguas). "Sin asignar" cuando la venta no tiene vendedora ni el lead gestora.
export async function ventasVendedora({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const v = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'c.fecha_conversion', 'c.project_id');
  const pgo = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'cp.fecha', 'c.project_id');
  // El segundo bloque de parametros va detras del primero.
  const off = v.params.length;
  const wherePago = pgo.where.replace(/\$(\d+)/g, (_, n) => '$' + (Number(n) + off));

  const { rows } = await query(
    // Por la vista y no por COALESCE(vendedora_id, responsable_id): una venta
    // atendida entre dos vale MEDIA para cada una, en ventas y en dinero. Asi
    // este informe sigue sumando el total real de la empresa en vez de contar
    // la misma venta dos veces. SUM(peso) puede dar 3,5 — es correcto.
    `WITH ventas AS (
       SELECT r.vendedora_id AS uid,
              COALESCE(SUM(r.peso), 0)::float8 AS ventas,
              COUNT(DISTINCT c.lead_id)::int AS clientes,
              COALESCE(SUM(c.importe_total * r.peso), 0)::numeric AS total,
              -- De los pagos y nunca por debajo de 0, venta a venta (#692).
              COALESCE(SUM(GREATEST(c.importe_total - ${COBRADO_DE('c')}, 0) * r.peso), 0)::numeric AS pendiente
         FROM conversions c
         JOIN conversion_reparto r ON r.conversion_id = c.id
         LEFT JOIN leads l ON l.id = c.lead_id
         ${v.where}
        GROUP BY 1
     ),
     cobros AS (
       SELECT r.vendedora_id AS uid,
              COALESCE(SUM(cp.importe * r.peso), 0)::numeric AS cobrado
         FROM conversion_payments cp
         JOIN conversions c ON c.id = cp.conversion_id
         JOIN conversion_reparto r ON r.conversion_id = c.id
         LEFT JOIN leads l ON l.id = c.lead_id
         ${wherePago}
        GROUP BY 1
     )
     SELECT COALESCE(u.nombre, 'Sin asignar') AS vendedora,
            COALESCE(v.ventas, 0) AS ventas,
            COALESCE(v.clientes, 0) AS clientes,
            COALESCE(v.total, 0) AS total,
            COALESCE(cb.cobrado, 0) AS cobrado,
            COALESCE(v.pendiente, 0) AS pendiente
       FROM ventas v
       -- -1 hace de clave para las ventas sin vendedora: NULL nunca casa con NULL
       FULL OUTER JOIN cobros cb ON COALESCE(cb.uid, -1) = COALESCE(v.uid, -1)
       LEFT JOIN users u ON u.id = COALESCE(v.uid, cb.uid)
      ORDER BY cobrado DESC`,
    [...v.params, ...pgo.params]
  );
  return rows;
}

// La venta se atribuye a su vendedora; si no la tiene, al responsable del lead.

// DETALLE: una fila por venta, para descargar.
export async function ventasPorAsesoraReport({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const { where, params } = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'c.fecha_conversion', 'c.project_id');
  const { rows } = await query(
    `SELECT COALESCE(u.nombre, '— sin asesora —') AS asesora,
            c.fecha_conversion AS fecha_venta,
            l.nombre AS cliente,
            l.email AS cliente_email,
            l.telefono AS cliente_telefono,
            ${PAIS} AS pais,
            l.pais_origen AS pais_entrada,
            c.producto_contratado AS formacion,
            c.importe_total AS venta_total,
            cob.cobrado,
            GREATEST(c.importe_total - cob.cobrado, 0) AS pendiente,
            CASE
              WHEN cob.cobrado >= c.importe_total THEN 'Pagada'
              WHEN cob.cobrado > 0 THEN 'Pago parcial'
              ELSE 'Pendiente'
            END AS estado_pago,
            c.metodo_pago,
            (SELECT COUNT(*) FROM conversion_payments cp WHERE cp.conversion_id = c.id)::int AS num_cobros,
            (SELECT COUNT(*) FROM conversion_installments ci
              WHERE ci.conversion_id = c.id AND ci.fecha_cobro IS NULL)::int AS cuotas_pendientes,
            (SELECT COUNT(*) FROM invoices i
              WHERE i.conversion_id = c.id AND i.estado NOT IN ('cancelada','borrador'))::int AS facturas,
            l.status AS estado_lead,
            ${ENTRY}::date AS fecha_entrada,
            p.nombre AS proyecto
       FROM conversions c
       CROSS JOIN LATERAL (SELECT ${COBRADO_DE('c')} AS cobrado) cob
       LEFT JOIN leads l ON l.id = c.lead_id
       LEFT JOIN users u ON u.id = COALESCE(c.vendedora_id, l.responsable_id)
       LEFT JOIN projects p ON p.id = c.project_id
       ${where}
      ORDER BY COALESCE(u.nombre, 'zzz') ASC, c.fecha_conversion DESC, c.id DESC`,
    params
  );
  return rows;
}

// AGREGADO: por asesora y mes. Es lo que se ve en el panel.
// Fecha de emision de la factura de un cobro, y la de la factura que ABRE una
// venta (la de su primer cobro). Se usan cuando el informe cuenta «por factura»
// en vez de «por cobro». Las proformas no cuentan: no son factura, y un cobro
// sin facturar queda NULL y se cae del recuento.
//
// Estan aqui fuera a proposito: el panel y el popup del detalle tienen que usar
// la MISMA definicion. Cuando cada uno tenia la suya, la tabla decia 18
// mensualidades y al entrar salian 16.
const FEC_COBRO = `(SELECT i.fecha_emision FROM invoices i
                     WHERE i.payment_id = cp.id AND i.tipo <> 'proforma'
                     ORDER BY i.fecha_emision, i.id LIMIT 1)`;
// CUANDO QUEDA COBRADA: el mas tardio entre emitir la factura y cobrarla.
//
// Es el criterio de las hojas de contabilidad y no coincide con ninguno de los
// otros dos. Una factura de julio cobrada en agosto es ingreso de AGOSTO --hasta
// que entra el dinero no es ingreso-- pero una de julio cobrada en junio es de
// JULIO, porque hasta que no hay factura tampoco lo es.
//
// Ojo: GREATEST en Postgres IGNORA los nulos, asi que un cobro sin factura cae
// en su propia fecha. Es justo lo que se quiere.
const FEC_COBRO_CERRADO = `GREATEST(cp.fecha, (SELECT i.fecha_emision FROM invoices i
                     WHERE i.payment_id = cp.id AND i.tipo <> 'proforma'
                     ORDER BY i.fecha_emision, i.id LIMIT 1))`;
const FEC_VENTA_CERRADO = `GREATEST(c.fecha_conversion, (SELECT i.fecha_emision FROM invoices i
                     JOIN conversion_payments cpf ON cpf.id = i.payment_id
                    WHERE cpf.conversion_id = c.id AND i.tipo <> 'proforma'
                    ORDER BY cpf.fecha, cpf.id, i.fecha_emision, i.id LIMIT 1))`;
const FEC_VENTA = `(SELECT i.fecha_emision FROM invoices i
                     JOIN conversion_payments cpf ON cpf.id = i.payment_id
                    WHERE cpf.conversion_id = c.id AND i.tipo <> 'proforma'
                    ORDER BY cpf.fecha, cpf.id, i.fecha_emision, i.id LIMIT 1)`;

/*
  LO FACTURADO. Del 30/09 al 08/10 fue la medida del ranking de gestoras; desde
  el 08/10 el ranking va por lo COBRADO (ver `miPuesto`), y lo facturado sigue
  saliendo al lado, como dato.

  · El TOTAL de la factura, IVA incluido: el número que lleva el papel. Para
    medir sin IVA basta con cambiar esta línea por `i.base_imponible`.
  · Por la fecha de EMISIÓN, sin importar cuándo se cobró ni cuándo se vendió.
  · Los abonos (rectificativas) restan: van en negativo y conservan su venta.
  · No cuentan proformas, borradores ni anuladas.
  · A cada gestora, su parte (`conversion_reparto`: la vendedora, o si no la
    responsable del cliente; en una venta compartida, su porcentaje).
  · Una factura que no cuelga de ninguna venta no cuenta: no tiene gestora.

  Y ES LO QUE CUENTA EL DASHBOARD desde el 10/10 (#224). Diego: «el Dashboard
  cuenta lo FACTURADO, también en el bloque del equipo, porque hay ventas sin
  gestora que tienen que facturarse». Por eso se exporta: `getFacturado`
  (sales.service.js) la importa de aquí en vez de escribir otra. Una sola
  definición; si se cambia esta línea, cambian el informe y el Dashboard a la vez.
*/
export const IMPORTE_FACTURADO = 'i.total';
// Una proforma con número es una factura de la serie fiscal, pendiente de
// cobro (Diego, 19/11): cuenta como facturado igual que una normal. Si no
// paga, se anula con su abono, y entre las dos queda en cero. (CRM#1324 /
// CRM-ISEIE#938, 15/12.)
export const FACTURA_QUE_CUENTA = `i.tipo IN ('normal', 'rectificativa', 'proforma')
          AND i.estado NOT IN ('cancelada', 'borrador') AND i.numero IS NOT NULL`;

/*
  DE DÓNDE SALE CADA EURO COBRADO. Diego, 19/10/2026: «cifras separadas».

  El caso que lo destapó: en el reporte de la semana del 12 al 18/10 Diana salía
  la primera con 2.100 € cobrados, 0 ventas, 0 % de conversión y 125 €
  facturados. 1.975 € eran una transferencia del 16/10 de la venta #676, que es
  del 30/09 (factura 2026/0853, también del 30/09), y los otros 125 € una cuota
  de la #527. Nada estaba mal contado: cada columna usa su fecha —las ventas la
  de venta, lo cobrado la de cobro, lo facturado la de la factura— pero la tabla
  no lo decía, y el dinero de una venta vieja solo asomaba en «Cobrado».

  Diego: «eso no hay que acomodar, porque está en orden». Así que NO se toca
  ninguna fecha ni ninguna base: se separa lo cobrado y se dice de dónde viene.
  Cada cobro del periodo cae en UNA caja, y en este orden:

    1. «de ventas del periodo»: el cobro (por su fecha de cobro, dentro del
       periodo) de una venta cuya fecha de venta TAMBIÉN cae en el periodo. Las
       fichas marcadas como mensualidad no entran: no son una venta nueva, y
       tampoco cuentan en Vendido. Una cuota de una venta de ESTE periodo sí va
       aquí: es dinero de una venta del periodo.
    2. «cuotas»: el cobro que salda una cuota de un plan de pago
       (`conversion_installments.payment_id`) o que es de una ficha marcada
       como mensualidad.
    3. «de ventas anteriores»: el resto. Cobros del periodo de ventas fechadas
       antes, sin las cuotas. Si algún cobro fuera fechado ANTES que su venta
       (un anticipo) también cae aquí: no es de una venta del periodo.

  Las tres suman EXACTAMENTE «Cobrado» (la tercera se saca por diferencia, para
  que el redondeo de una venta compartida no deje un céntimo suelto). Las fechas
  son las de la base elegida —con `cobro`, fecha de cobro y fecha de venta; con
  `factura` y `cerrado`, las suyas—: las mismas que ya usan Cobrado y Vendido en
  la misma fila.

  «El periodo» es el de la fila: el MES (recortado al rango pedido) cuando se
  agrupa por mes, como el panel de Reportes; y el RANGO entero cuando se agrupa
  por rango, como el ranking de «Cómo voy» y de los correos. Una venta del
  29/09 cobrada el 02/10 es «del periodo» en la semana del 28/09 al 04/10.

  PENDIENTE: de las ventas del periodo (las que suman en Vendido), su importe
  menos TODO lo cobrado de ellas hasta hoy, sea de la fecha que sea. Una venta
  cobrada de más cuenta 0, no resta.
*/
// Desde cuánto (su parte, en euros) un cobro de una venta anterior sale con su
// número y su fecha («1.975 € · venta #676 del 30/09»), y cuántos como mucho.
export const ANTERIOR_GRANDE = 300;
export const ANTERIORES_A_LA_VISTA = 3;

/** La caja de un cobro `cp` de la venta `c`. Ver el comentario de arriba. */
function claseDelCobro({ DV, DC, pDesde, pHasta, porMes }) {
  const mismoMes = porMes ? `AND to_char((${DV})::date, 'YYYY-MM') = to_char((${DC})::date, 'YYYY-MM')` : '';
  // COALESCE: sin fecha de venta en la base elegida (venta sin facturar
  // contando «por factura») la comparacion da NULL, y NULL no puede perder el
  // cobro: va a la caja siguiente.
  return `CASE WHEN COALESCE(NOT c.es_mensualidad ${mismoMes}
                 AND (${pDesde}::date IS NULL OR (${DV})::date >= ${pDesde}::date)
                 AND (${pHasta}::date IS NULL OR (${DV})::date <= ${pHasta}::date), FALSE) THEN 'periodo'
               WHEN c.es_mensualidad
                 OR EXISTS (SELECT 1 FROM conversion_installments ci WHERE ci.payment_id = cp.id) THEN 'cuotas'
               ELSE 'anteriores' END`;
}

/** Las fechas de venta (DV) y de cobro (DC) de cada base. Una sola definicion. */
function fechasDeLaBase(base) {
  const porFactura = base === 'factura';
  const porCerrado = base === 'cerrado';
  return {
    porFactura,
    DV: porCerrado ? FEC_VENTA_CERRADO : (porFactura ? FEC_VENTA : 'c.fecha_conversion'),
    DC: porCerrado ? FEC_COBRO_CERRADO : (porFactura ? FEC_COBRO : 'cp.fecha'),
  };
}

export async function asesorasPorMes({ projectId, projectIds, from, to, asesoraId, paisEntrada = null, base, agrupar = 'mes' }) {
  // Tres cosas distintas con tres fechas distintas: los leads por su fecha de
  // entrada, las ventas por su fecha de venta y los cobros por su fecha de cobro.
  // Los leads van por su FECHA DE SOLICITUD, no por cuando se metieron en el CRM:
  // con created_at, enero-abril salian con 0 leads y mayo con 11.892 (la carga masiva).
  //
  // base = 'cobro' (por defecto) responde "cuanto dinero entro este mes".
  // base = 'factura' responde "que facture este mes", que es como cuenta el Excel
  // de contabilidad: por fecha de emision de la factura, no por fecha de cobro.
  // Los dos no cuadran (julio 2026: 5/16 por cobro y 5/18 por factura) porque un
  // cobro de junio se puede facturar en julio y al reves.
  // Tres bases, no dos. La tercera --«cerrado»-- es la del Excel de
  // contabilidad: ni «por cobro» ni «por factura» daban sus cifras.
  const { porFactura, DV, DC } = fechasDeLaBase(base);

  // agrupar = 'mes' (el panel de Reportes, una fila por mes y gestora) o
  // 'rango' (una fila por gestora para todo el rango: el ranking). Lo unico que
  // cambia es el cubo; las sumas y las fechas son las mismas.
  const porRango = agrupar === 'rango';
  const CUBO = (col) => (porRango ? `'rango'::text` : `to_char(date_trunc('month', ${col}), 'YYYY-MM')`);

  // Los leads NO cambian nunca de base: siempre por fecha de entrada.
  const fl = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, ENTRY, 'l.project_id');
  const fv = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, DV, 'c.project_id');
  const fc = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, DC, 'c.project_id');
  // Lo facturado va SIEMPRE por la fecha de emision, sea cual sea la base.
  const ff = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'i.fecha_emision', 'c.project_id');
  const off1 = fl.params.length;
  const off2 = off1 + fv.params.length;
  const off3 = off2 + fc.params.length;
  const off4 = off3 + ff.params.length;
  let wv = fv.where.replace(/\$(\d+)/g, (_, n) => '$' + (Number(n) + off1));
  let wc = fc.where.replace(/\$(\d+)/g, (_, n) => '$' + (Number(n) + off2));
  const wf = ff.where.replace(/\$(\d+)/g, (_, n) => '$' + (Number(n) + off3));
  // Sin rango de fechas la subconsulta puede dar NULL y saldria una fila de mes
  // vacio; con rango ya se filtra sola.
  if (porFactura) {
    wv = wv ? `${wv} AND ${DV} IS NOT NULL` : `WHERE ${DV} IS NOT NULL`;
    wc = wc ? `${wc} AND ${DC} IS NOT NULL` : `WHERE ${DC} IS NOT NULL`;
  }
  // Los dos limites del periodo, para decidir si la venta de un cobro es «del
  // periodo». Van SIEMPRE, aunque sean nulos: asi la numeracion no depende de
  // si llega rango.
  const pDesde = `$${off4 + 1}`;
  const pHasta = `$${off4 + 2}`;
  const CLASE = claseDelCobro({ DV, DC, pDesde, pHasta, porMes: !porRango });

  const { rows } = await query(
    `WITH leads_mes AS (
       SELECT ${CUBO(ENTRY)} AS mes,
              -- Si el lead no tiene responsable pero acabo comprando, cuenta para
              -- la vendedora de su venta: si no, sale como '— sin asesora —' con
              -- ventas que si tienen dueña.
              COALESCE(l.responsable_id, (
                SELECT cv.vendedora_id FROM conversions cv
                 WHERE cv.lead_id = l.id AND cv.vendedora_id IS NOT NULL
                 ORDER BY cv.fecha_conversion LIMIT 1)) AS uid,
              COUNT(*)::int AS leads,
              -- Convertido = tiene una venta con fecha igual o posterior a su
              -- entrada. Con status='convertido' a secas se colaba la carga
              -- masiva: clientes viejos metidos con fecha de julio cuya venta
              -- es de enero. Un lead no compra antes de llegar.
              COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM conversions cvx
                 WHERE cvx.lead_id = l.id
                   AND cvx.fecha_conversion >= ${ENTRY}::date))::int AS leads_convertidos
         FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l ${fl.where}
        GROUP BY 1, 2
     ),
     ventas_mes AS (
       SELECT ${CUBO(DV)} AS mes,
              r.vendedora_id AS uid,
              -- SUM(peso) y no COUNT(*): una venta atendida entre dos vale media
              -- para cada una, y asi el mes sigue sumando las ventas reales.
              COALESCE(SUM(r.peso), 0)::float8 AS ventas,
              COUNT(DISTINCT c.lead_id)::int AS clientes,
              COALESCE(SUM(c.importe_total * r.peso), 0) AS vendido,
              -- Lo que les falta por cobrar HOY a estas ventas (ver arriba). De
              -- los cobros registrados y no de c.importe_pagado, que declara de
              -- mas. Una venta cobrada de mas no resta: cuenta 0.
              COALESCE(SUM(GREATEST(c.importe_total - COALESCE((
                SELECT SUM(cpp.importe) FROM conversion_payments cpp
                 WHERE cpp.conversion_id = c.id), 0), 0) * r.peso), 0) AS pendiente
         FROM conversions c
         JOIN conversion_reparto r ON r.conversion_id = c.id
         LEFT JOIN leads l ON l.id = c.lead_id
         ${wv}
          -- Una ficha marcada como mensualidad no es una venta nueva.
          AND NOT c.es_mensualidad
          -- Y una venta sin NINGUN cobro tampoco: es una proforma que el cliente
          -- no llego a pagar. Sin esto se colaban en el recuento del mes.
          AND EXISTS (SELECT 1 FROM conversion_payments cpx WHERE cpx.conversion_id = c.id)
        GROUP BY 1, 2
     ),
     -- Cada cobro, una vez por gestora (con su parte), y en su caja.
     cobros_base AS (
       SELECT ${CUBO(DC)} AS mes,
              r.vendedora_id AS uid,
              cp.importe * r.peso AS imp,
              r.peso,
              c.id AS venta_id,
              c.fecha_conversion AS fecha_venta,
              -- La particion de SIEMPRE (la del Excel y el PDF, que no cambian):
              -- el primer cobro de una venta que no es mensualidad es «de
              -- venta»; el resto, «de cuotas».
              (NOT c.es_mensualidad AND NOT EXISTS (SELECT 1 FROM conversion_payments p0 WHERE p0.conversion_id = cp.conversion_id AND (p0.fecha < cp.fecha OR (p0.fecha = cp.fecha AND p0.id < cp.id)))) AS es_primero,
              -- La nueva, la de las cifras separadas (19/10).
              ${CLASE} AS clase
         FROM conversion_payments cp
         JOIN conversions c ON c.id = cp.conversion_id
         JOIN conversion_reparto r ON r.conversion_id = c.id
         LEFT JOIN leads l ON l.id = c.lead_id
         ${wc}
     ),
     cobros_mes AS (
       SELECT mes, uid,
              COALESCE(SUM(imp), 0) AS cobrado,
              COALESCE(SUM(imp) FILTER (WHERE es_primero), 0) AS cobrado_venta,
              COALESCE(SUM(imp) FILTER (WHERE NOT es_primero), 0) AS cobrado_cuotas,
              COALESCE(SUM(peso) FILTER (WHERE NOT es_primero), 0)::float8 AS mensualidades,
              COALESCE(SUM(imp) FILTER (WHERE clase = 'periodo'), 0) AS cobrado_del_periodo,
              COALESCE(SUM(imp) FILTER (WHERE clase = 'cuotas'), 0) AS cobrado_en_cuotas,
              COALESCE(SUM(peso) FILTER (WHERE clase = 'cuotas'), 0)::float8 AS cobros_en_cuotas,
              -- CUANTOS COBROS (#534): el numero que va con lo cobrado. Antes,
              -- al lado de «18.048 € cobrados» se ponia el numero de ventas
              -- nuevas (43), que cuenta otra cosa. SUM(peso): un cobro de una
              -- venta compartida cuenta su parte en cada gestora y uno en el total.
              COALESCE(SUM(peso), 0)::float8 AS cobros
         FROM cobros_base
        GROUP BY 1, 2
     ),
     -- Lo cobrado de ventas anteriores, venta a venta: las grandes salen con
     -- su numero y su fecha para que se vea de donde viene el dinero.
     anteriores_venta AS (
       SELECT mes, uid, venta_id, fecha_venta, SUM(imp) AS importe,
              row_number() OVER (PARTITION BY mes, uid ORDER BY SUM(imp) DESC, venta_id) AS n
         FROM cobros_base
        WHERE clase = 'anteriores'
        GROUP BY 1, 2, 3, 4
     ),
     anteriores_mes AS (
       SELECT mes, uid,
              COUNT(*)::int AS ventas,
              json_agg(json_build_object('venta_id', venta_id, 'fecha_venta', fecha_venta,
                                         'importe', ROUND(importe, 2)) ORDER BY n)
                FILTER (WHERE n <= ${ANTERIORES_A_LA_VISTA} AND importe >= ${ANTERIOR_GRANDE}) AS grandes
         FROM anteriores_venta
        GROUP BY 1, 2
     ),
     facturas_mes AS (
       SELECT ${CUBO('i.fecha_emision')} AS mes,
              r.vendedora_id AS uid,
              COALESCE(SUM(${IMPORTE_FACTURADO} * r.peso), 0) AS facturado
         FROM invoices i
         JOIN conversions c ON c.id = i.conversion_id
         JOIN conversion_reparto r ON r.conversion_id = c.id
         LEFT JOIN leads l ON l.id = c.lead_id
         ${wf}
          AND ${FACTURA_QUE_CUENTA}
        GROUP BY 1, 2
     ),
     todo AS (
       SELECT mes, uid FROM leads_mes
       UNION SELECT mes, uid FROM ventas_mes
       UNION SELECT mes, uid FROM cobros_mes
       UNION SELECT mes, uid FROM facturas_mes
     )
     SELECT t.mes, t.uid AS asesora_id,
            COALESCE(u.nombre, '— sin asesora —') AS asesora,
            COALESCE(lm.leads, 0) AS leads,
            COALESCE(vm.ventas, 0) AS ventas,
            COALESCE(vm.clientes, 0) AS clientes,
            -- Convertidos = las ventas cerradas ese mes. Si un cliente compra dos
            -- veces son dos conversiones: es la regla del owner y es coherente
            -- con dejar visibles por separado las ventas partidas (Jorge Ortiz
            -- con la 606 y la 616, Andrea Varela con la 574 y la 599). Antes
            -- contaba clientes distintos y esas filas salian con uno de menos.
            COALESCE(vm.ventas, 0) AS leads_convertidos,
            -- Exactamente Convertidos / Leads de esta misma fila. Antes usaba
            -- clientes distintos mientras la columna contaba ventas, y la
            -- division no cuadraba a mano: Diana enseñaba 10 y 3,3 % (9/273).
            CASE WHEN COALESCE(lm.leads, 0) > 0
                 THEN ROUND(COALESCE(vm.ventas, 0)::numeric * 100 / lm.leads, 2)
                 ELSE 0 END AS tasa_conversion,
            ROUND(COALESCE(vm.vendido, 0), 2) AS vendido,
            ROUND(COALESCE(cm.cobrado, 0), 2) AS cobrado,
            ROUND(COALESCE(cm.cobrado_venta, 0), 2) AS cobrado_venta,
            ROUND(COALESCE(cm.cobrado_cuotas, 0), 2) AS cobrado_cuotas,
            COALESCE(cm.mensualidades, 0) AS mensualidades,
            -- Las cifras separadas (19/10). La tercera, por diferencia.
            ROUND(COALESCE(cm.cobrado_del_periodo, 0), 2) AS cobrado_del_periodo,
            ROUND(COALESCE(cm.cobrado, 0), 2)
              - ROUND(COALESCE(cm.cobrado_del_periodo, 0), 2)
              - ROUND(COALESCE(cm.cobrado_en_cuotas, 0), 2) AS cobrado_anteriores,
            ROUND(COALESCE(cm.cobrado_en_cuotas, 0), 2) AS cobrado_en_cuotas,
            COALESCE(cm.cobros_en_cuotas, 0) AS cobros_en_cuotas,
            COALESCE(cm.cobros, 0) AS cobros,
            COALESCE(am.ventas, 0) AS ventas_anteriores,
            COALESCE(am.grandes, '[]'::json) AS anteriores_grandes,
            ROUND(COALESCE(vm.pendiente, 0), 2) AS pendiente,
            ROUND(COALESCE(fm.facturado, 0), 2) AS facturado,
            ROUND(CASE WHEN COALESCE(vm.ventas, 0) > 0
                       THEN COALESCE(vm.vendido, 0) / vm.ventas::numeric ELSE 0 END, 2) AS ticket_medio
       FROM todo t
       LEFT JOIN leads_mes  lm ON lm.mes = t.mes AND lm.uid IS NOT DISTINCT FROM t.uid
       LEFT JOIN ventas_mes vm ON vm.mes = t.mes AND vm.uid IS NOT DISTINCT FROM t.uid
       LEFT JOIN cobros_mes cm ON cm.mes = t.mes AND cm.uid IS NOT DISTINCT FROM t.uid
       LEFT JOIN anteriores_mes am ON am.mes = t.mes AND am.uid IS NOT DISTINCT FROM t.uid
       LEFT JOIN facturas_mes fm ON fm.mes = t.mes AND fm.uid IS NOT DISTINCT FROM t.uid
       LEFT JOIN users u ON u.id = t.uid
      -- Desempate fijo: sin el, dos asesoras con el mismo cobrado salian en
      -- un orden u otro segun el plan que eligiera Postgres, y el mismo
      -- informe podia bajarse dos veces con las filas cambiadas de sitio.
      ORDER BY t.mes DESC, cobrado DESC, asesora, t.uid`,
    [...fl.params, ...fv.params, ...fc.params, ...ff.params, from || null, to || null]
  );
  return rows;
}

// Panel de Reportes: KPIs comparados con el periodo anterior + serie temporal.
export async function panelReportes({ projectId, projectIds, from, to, asesoraId }) {
  const desde = from || '2026-01-01';
  const hasta = to || new Date().toISOString().slice(0, 10);
  const dias = Math.max(1, Math.round((new Date(hasta) - new Date(desde)) / 86400000) + 1);
  // Periodo anterior de la misma longitud, justo antes.
  const finPrev = new Date(new Date(desde).getTime() - 86400000).toISOString().slice(0, 10);
  const iniPrev = new Date(new Date(desde).getTime() - dias * 86400000).toISOString().slice(0, 10);

  // Granularidad: en rangos cortos por dia, luego por semana y al final por mes.
  const grano = dias <= 45 ? 'day' : (dias <= 200 ? 'week' : 'month');

  // Mismo recorte por asesora que el resto de informes. El numero de parametro
  // depende de si ademas viene proyecto.
  //
  // El ambito puede ser un proyecto O una sociedad entera, y aqui se resuelve
  // a lista igual que en el resto del modulo (#120). Antes solo se miraba
  // `projectId`: con una sociedad elegida no llega ese campo sino la lista de
  // sus campus, asi que no filtraba por NADA.
  const lista = comoLista(projectId, projectIds);
  const iAs = lista ? 4 : 3;
  const al = asesoraId ? ` AND l.responsable_id = ANY($${iAs}::int[])` : '';
  const ac = asesoraId
    // La vista resuelve titular y reparto de una vez.
    ? ` AND ${esDeLaGestora('c', `$${iAs}`)}`
    : '';
  const pl = (lista ? 'AND l.project_id = ANY($3::int[])' : `AND ${SIN_PRUEBAS('l.project_id')}`) + al;
  const pc = (lista ? 'AND c.project_id = ANY($3::int[])' : `AND ${SIN_PRUEBAS('c.project_id')}`) + ac;
  const par = (a, b) => [a, b, ...(lista ? [lista] : []), ...(asesoraId ? [idsDe(asesoraId)] : [])];
  // Con gestora, su PARTE de cada venta y de cada cobro (#1257).
  const peso = asesoraId ? pesoDeLaGestora('c', `$${iAs}`) : '1';

  async function bloque(d, h) {
    const { rows: le } = await query(
      `SELECT COUNT(*)::int AS n FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
        WHERE ${ENTRY}::date BETWEEN $1 AND $2 ${pl}`, par(d, h));
    const { rows: ve } = await query(
      `SELECT COUNT(*)::int AS n, COALESCE(SUM(c.importe_total * ${peso}), 0) AS vendido
         FROM conversions c WHERE c.fecha_conversion BETWEEN $1 AND $2 ${pc}`, par(d, h));
    const { rows: co } = await query(
      `SELECT COALESCE(SUM(cp.importe * ${peso}), 0) AS cobrado,
              COALESCE(SUM(cp.importe * ${peso}) FILTER (WHERE (NOT c.es_mensualidad AND NOT EXISTS (SELECT 1 FROM conversion_payments p0 WHERE p0.conversion_id = cp.conversion_id AND (p0.fecha < cp.fecha OR (p0.fecha = cp.fecha AND p0.id < cp.id))))), 0) AS de_venta,
              COALESCE(SUM(cp.importe * ${peso}) FILTER (WHERE (c.es_mensualidad OR EXISTS (SELECT 1 FROM conversion_payments p0 WHERE p0.conversion_id = cp.conversion_id AND (p0.fecha < cp.fecha OR (p0.fecha = cp.fecha AND p0.id < cp.id))))), 0) AS de_cuotas,
              COUNT(*) FILTER (WHERE (c.es_mensualidad OR EXISTS (SELECT 1 FROM conversion_payments p0 WHERE p0.conversion_id = cp.conversion_id AND (p0.fecha < cp.fecha OR (p0.fecha = cp.fecha AND p0.id < cp.id)))))::int AS n_cuotas
         FROM conversion_payments cp JOIN conversions c ON c.id = cp.conversion_id
        WHERE cp.fecha BETWEEN $1 AND $2 ${pc}`, par(d, h));
    const prospectos = le[0].n;
    const ventas = ve[0].n;
    return {
      prospectos,
      ventas,
      vendido: Number(ve[0].vendido),
      ingresos: Number(co[0].cobrado),
      ingresos_venta: Number(co[0].de_venta),
      ingresos_cuotas: Number(co[0].de_cuotas),
      mensualidades: Number(co[0].n_cuotas || 0),
      tasa: prospectos > 0 ? Number((ventas * 100 / prospectos).toFixed(1)) : 0,
    };
  }

  const actual = await bloque(desde, hasta);
  const previo = await bloque(iniPrev, finPrev);
  // Si el periodo anterior cae antes de que empiecen los datos, la comparativa
  // no dice nada: salen porcentajes de 4000% contra cuatro registros sueltos.
  const comparable = iniPrev >= '2026-01-01';
  const variacion = (a, b) => (comparable && b > 0 ? Number((((a - b) / b) * 100).toFixed(1)) : null);

  // Serie temporal, con los huecos rellenos a cero para que la grafica no mienta.
  const { rows: serie } = await query(
    `WITH periodos AS (
       SELECT generate_series(
                date_trunc('${grano}', $1::date),
                date_trunc('${grano}', $2::date),
                ('1 ${grano}')::interval)::date AS p
     ),
     le AS (
       SELECT date_trunc('${grano}', ${ENTRY})::date AS p, COUNT(*)::int AS n
         FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l WHERE ${ENTRY}::date BETWEEN $1 AND $2 ${pl} GROUP BY 1
     ),
     ve AS (
       SELECT date_trunc('${grano}', c.fecha_conversion)::date AS p, COUNT(*)::int AS n,
              COALESCE(SUM(c.importe_total * ${peso}), 0) AS vendido
         FROM conversions c WHERE c.fecha_conversion BETWEEN $1 AND $2 ${pc} GROUP BY 1
     ),
     co AS (
       SELECT date_trunc('${grano}', cp.fecha)::date AS p, COALESCE(SUM(cp.importe * ${peso}), 0) AS cobrado,
              COALESCE(SUM(cp.importe * ${peso}) FILTER (WHERE (NOT c.es_mensualidad AND NOT EXISTS (SELECT 1 FROM conversion_payments p0 WHERE p0.conversion_id = cp.conversion_id AND (p0.fecha < cp.fecha OR (p0.fecha = cp.fecha AND p0.id < cp.id))))), 0) AS de_venta,
              COALESCE(SUM(cp.importe * ${peso}) FILTER (WHERE (c.es_mensualidad OR EXISTS (SELECT 1 FROM conversion_payments p0 WHERE p0.conversion_id = cp.conversion_id AND (p0.fecha < cp.fecha OR (p0.fecha = cp.fecha AND p0.id < cp.id))))), 0) AS de_cuotas
         FROM conversion_payments cp JOIN conversions c ON c.id = cp.conversion_id
        WHERE cp.fecha BETWEEN $1 AND $2 ${pc} GROUP BY 1
     )
     SELECT periodos.p::text AS periodo,
            COALESCE(le.n, 0) AS prospectos,
            COALESCE(ve.n, 0) AS ventas,
            ROUND(COALESCE(ve.vendido, 0), 2) AS vendido,
            ROUND(COALESCE(co.cobrado, 0), 2) AS ingresos,
            ROUND(COALESCE(co.de_venta, 0), 2) AS ingresos_venta,
            ROUND(COALESCE(co.de_cuotas, 0), 2) AS ingresos_cuotas,
            CASE WHEN COALESCE(le.n, 0) > 0
                 THEN ROUND(COALESCE(ve.n, 0)::numeric * 100 / le.n, 1) ELSE 0 END AS tasa
       FROM periodos
       LEFT JOIN le ON le.p = periodos.p
       LEFT JOIN ve ON ve.p = periodos.p
       LEFT JOIN co ON co.p = periodos.p
      ORDER BY periodos.p`,
    par(desde, hasta)
  );

  return {
    rango: { from: desde, to: hasta, dias, grano, comparable },
    kpis: {
      prospectos: { value: actual.prospectos, prev: previo.prospectos, trend: variacion(actual.prospectos, previo.prospectos) },
      ventas:     { value: actual.ventas,     prev: previo.ventas,     trend: variacion(actual.ventas, previo.ventas) },
      vendido:    { value: actual.vendido,    prev: previo.vendido,    trend: variacion(actual.vendido, previo.vendido) },
      ingresos:   { value: actual.ingresos,   prev: previo.ingresos,   trend: variacion(actual.ingresos, previo.ingresos) },
      ingresos_venta:  { value: actual.ingresos_venta,  prev: previo.ingresos_venta,  trend: variacion(actual.ingresos_venta, previo.ingresos_venta) },
      ingresos_cuotas: { value: actual.ingresos_cuotas, prev: previo.ingresos_cuotas, trend: variacion(actual.ingresos_cuotas, previo.ingresos_cuotas) },
      mensualidades:   { value: actual.mensualidades,   prev: previo.mensualidades,   trend: variacion(actual.mensualidades, previo.mensualidades) },
      tasa:       { value: actual.tasa,       prev: previo.tasa,       trend: variacion(actual.tasa, previo.tasa) },
    },
    serie: serie.map((r) => ({
      periodo: r.periodo,
      prospectos: Number(r.prospectos),
      ventas: Number(r.ventas),
      vendido: Number(r.vendido),
      ingresos: Number(r.ingresos),
      ingresos_venta: Number(r.ingresos_venta),
      ingresos_cuotas: Number(r.ingresos_cuotas),
      tasa: Number(r.tasa),
    })),
  };
}

// Pais a partir del prefijo del telefono. leads.pais_fiscal no sirve: tiene
// 'España' por defecto en casi todos los registros, asi que daria 99,9% España
// mientras los telefonos son latinoamericanos.
const PAIS_TEL = `CASE
    WHEN tel = '' OR tel IS NULL THEN '— sin teléfono —'
    -- Norteamérica y Caribe comparten el +1: manda el código de área.
    WHEN tel ~ '^1(809|829|849)[0-9]{7}$' THEN 'República Dominicana'
    WHEN tel ~ '^1868[0-9]{7}$'           THEN 'Trinidad y Tobago'
    WHEN tel ~ '^1(787|939)[0-9]{7}$'     THEN 'Puerto Rico'
    WHEN tel ~ '^1[2-9][0-9]{9}$'         THEN 'EE.UU. / Canadá'
    -- Móviles que llevan un dígito extra tras el prefijo: México el 1, Argentina el 9.
    WHEN tel ~ '^521[0-9]{10}$'      THEN 'México'
    WHEN tel ~ '^52[0-9]{10,11}$'    THEN 'México'
    WHEN tel ~ '^549[0-9]{10,11}$'   THEN 'Argentina'
    WHEN tel ~ '^54[0-9]{10,11}$'    THEN 'Argentina'
    -- Con prefijo internacional y longitud correcta.
    WHEN tel ~ '^34[6-9][0-9]{8}$'   THEN 'España'
    WHEN tel ~ '^57[0-9]{10}$'       THEN 'Colombia'
    WHEN tel ~ '^593[0-9]{8,10}$'    THEN 'Ecuador'
    WHEN tel ~ '^51[0-9]{9}$'        THEN 'Perú'
    WHEN tel ~ '^506[0-9]{8}$'       THEN 'Costa Rica'
    WHEN tel ~ '^507[0-9]{7,11}$'    THEN 'Panamá'
    WHEN tel ~ '^56[0-9]{8,9}$'      THEN 'Chile'
    WHEN tel ~ '^58[0-9]{10}$'       THEN 'Venezuela'
    WHEN tel ~ '^502[0-9]{8}$'       THEN 'Guatemala'
    WHEN tel ~ '^503[0-9]{8}$'       THEN 'El Salvador'
    WHEN tel ~ '^504[0-9]{8}$'       THEN 'Honduras'
    WHEN tel ~ '^505[0-9]{8}$'       THEN 'Nicaragua'
    WHEN tel ~ '^509[0-9]{8}$'       THEN 'Haití'
    WHEN tel ~ '^55[0-9]{10,11}$'    THEN 'Brasil'
    WHEN tel ~ '^591[0-9]{8}$'       THEN 'Bolivia'
    WHEN tel ~ '^595[0-9]{8,9}$'     THEN 'Paraguay'
    WHEN tel ~ '^598[0-9]{8}$'       THEN 'Uruguay'
    WHEN tel ~ '^240[0-9]{9}$'       THEN 'Guinea Ecuatorial'
    WHEN tel ~ '^41[0-9]{9}$'        THEN 'Suiza'
    WHEN tel ~ '^31[0-9]{9}$'        THEN 'Países Bajos'
    WHEN tel ~ '^39[0-9]{9,10}$'     THEN 'Italia'
    WHEN tel ~ '^33[1-9][0-9]{8}$'   THEN 'Francia'
    WHEN tel ~ '^351[0-9]{9}$'       THEN 'Portugal'
    WHEN tel ~ '^44[0-9]{10}$'       THEN 'Reino Unido'
    WHEN tel ~ '^49[0-9]{10,11}$'    THEN 'Alemania'
    WHEN tel ~ '^212[0-9]{9}$'       THEN 'Marruecos'
    -- Guardados sin prefijo internacional. Aquí manda la longitud: un número
    -- nacional mexicano tiene 10 dígitos, uno peruano o chileno tiene 9.
    WHEN tel ~ '^[67][0-9]{8}$'      THEN 'España'    -- móvil español
    WHEN tel ~ '^9[0-9]{8}$'         THEN '— 9 dígitos sin prefijo (Perú o Chile) —'
    WHEN tel ~ '^9[89][0-9]{8}$'     THEN 'México'    -- LADA 98x/99x: Cancún, Playa, Mérida
    WHEN tel ~ '^33[0-9]{8}$'        THEN 'México'    -- LADA 33 Guadalajara
    WHEN tel ~ '^55[0-9]{8}$'        THEN 'México'    -- LADA 55 CDMX
    WHEN tel ~ '^81[0-9]{8}$'        THEN 'México'    -- LADA 81 Monterrey
    WHEN tel ~ '^11[0-9]{8}$'        THEN 'Argentina' -- Buenos Aires
    WHEN tel ~ '^3[0-2][0-9]{8}$'    THEN 'Colombia'  -- móvil 30x/31x/32x
    WHEN tel ~ '^41[24][0-9]{7}$'    THEN 'Venezuela' -- 0412 / 0414 sin el cero
    -- Lo que no se puede decidir se deja a la vista, no se reparte.
    ELSE '— sin prefijo — revisar'
  END`;

export async function paisesMasVendidos({ projectId, projectIds, from, to, asesoraId, paisEntrada, compartidas = null }) {
  // Dos fechas distintas otra vez: las ventas por fecha de venta y los leads por
  // fecha de entrada. Se juntan por pais con FULL OUTER JOIN porque hay paises
  // que mandan leads y no compran, y al reves (clientes cargados sin lead).
  const fv = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'c.fecha_conversion', 'c.project_id');
  const fl = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, ENTRY, 'l.project_id');
  const off = fv.params.length;
  const wl = fl.where.replace(/\$(\d+)/g, (_, n) => '$' + (Number(n) + off));
  // Con una gestora, su PARTE de cada venta (`conversion_reparto`), como el
  // resto de Ventas y `overview`: la compartida le cuenta la mitad. Antes salía
  // entera a las dos (QA de CRM#1182 y CRM-ISEIE#820). Su parámetro va el
  // último, detrás de los de los dos filtros.
  const params = [...fv.params, ...fl.params];
  let peso = '1';
  if (asesoraId) {
    params.push(idsDe(asesoraId));
    peso = pesoDeLaGestora('c', `$${params.length}`);
  }

  const { rows } = await query(
    `WITH v AS (
       SELECT c.id, c.importe_total, c.lead_id, ${peso} AS peso,
              (CASE WHEN LENGTH(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '')) > 15 THEN LEFT(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', ''), 11) ELSE regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '') END) AS tel
         FROM conversions c
         LEFT JOIN leads l ON l.id = c.lead_id
         ${fv.where}
          AND NOT c.es_mensualidad
          -- Solo compartidas o solo enteras (#186): las ventas; los leads, todos.
          ${yCompartidas(compartidas, 'c')}
     ),

     ventas AS (
       SELECT ${PAIS_TEL} AS pais,
              COUNT(*)::int AS ventas,
              COUNT(DISTINCT v.lead_id)::int AS clientes,
              ROUND(COALESCE(SUM(v.importe_total * v.peso), 0), 2) AS vendido,
              ROUND(COALESCE(SUM(
                (SELECT COALESCE(SUM(cp.importe), 0)
                   FROM conversion_payments cp WHERE cp.conversion_id = v.id) * v.peso), 0), 2) AS cobrado
         FROM v GROUP BY 1
     ),
     le AS (
       SELECT (CASE WHEN LENGTH(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '')) > 15 THEN LEFT(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', ''), 11) ELSE regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '') END) AS tel,
              EXISTS (SELECT 1 FROM conversions cvx
                       WHERE cvx.lead_id = l.id
                         AND cvx.fecha_conversion >= ${ENTRY}::date) AS convirtio
         FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l ${wl}
     ),
     lds AS (
       SELECT ${PAIS_TEL} AS pais,
              COUNT(*)::int AS leads,
              COUNT(*) FILTER (WHERE convirtio)::int AS leads_convertidos
         FROM le GROUP BY 1
     )
     SELECT COALESCE(ventas.pais, lds.pais) AS pais,
            COALESCE(lds.leads, 0) AS leads,
            COALESCE(lds.leads_convertidos, 0) AS leads_convertidos,
            CASE WHEN COALESCE(lds.leads, 0) > 0
                 THEN ROUND(COALESCE(lds.leads_convertidos, 0)::numeric * 100 / lds.leads, 1)
                 ELSE 0 END AS tasa_conversion,
            COALESCE(ventas.ventas, 0) AS ventas,
            COALESCE(ventas.clientes, 0) AS clientes,
            COALESCE(ventas.vendido, 0) AS vendido,
            COALESCE(ventas.cobrado, 0) AS cobrado
       FROM ventas
       FULL OUTER JOIN lds ON lds.pais = ventas.pais
      ORDER BY vendido DESC, leads DESC`,
    params
  );
  return rows;
}

// De dónde vienen los prospectos y las ventas (#48), en las categorías fijas
// (`CATEGORIA_DE_ORIGEN`, abajo).
//
// El canal sale de `lead_utms.canal_detectado`, que lo rellena el alta con la
// regla de leads/canal.js (o el script que la aplica hacia atrás). Un prospecto
// del que no se sabe nada NO se reparte entre los demás ni se llama «directo»:
// sale aparte como `sin_origen`, porque su porcentaje es lo que dice si la
// tubería (la web, Make) está trayendo el origen o no. Es la misma idea que los
// «sin teléfono» de países.
//
// «Sin origen»: no hay fila de origen, o la fila no trae ninguna pista (ni UTM,
// ni referrer, ni dirección, ni gclid/ttclid) y su canal es «directo» o nulo. Un «directo» con
// la dirección guardada y sin referrer SÍ es un directo de verdad.
//
// Dos fechas distintas, como en países: los prospectos por su fecha de entrada
// y las ventas por su fecha de venta. Una venta cuenta en el canal del
// prospecto del que salió; sin prospecto (cliente cargado a mano), en `sin_origen`.
export const CANAL_DE_ORIGEN = `CASE
    WHEN lu.lead_id IS NULL THEN 'sin_origen'
    WHEN (lu.canal_detectado IS NULL OR lu.canal_detectado = 'directo')
         AND COALESCE(lu.utm_source, '') = '' AND COALESCE(lu.utm_medium, '') = ''
         AND COALESCE(lu.utm_campaign, '') = '' AND COALESCE(lu.landing_url, '') = ''
         AND COALESCE(lu.referrer, '') = '' AND COALESCE(lu.gclid, '') = ''
         AND COALESCE(lu.ttclid, '') = '' THEN 'sin_origen'
    ELSE COALESCE(lu.canal_detectado::text, 'directo')
  END`;

// Las categorías fijas del informe (Diego, 25/11/2026, #48): Pago Google, Pago
// Meta, Orgánico, IA, Directo, Referido y Otros, y «sin origen» aparte. Salen
// de `CATEGORIAS` (leads/canal.js), la misma tabla que usa el código.
export const CATEGORIA_DE_ORIGEN = categoriaEnSql(CANAL_DE_ORIGEN);
const TEXTO_DE_CATEGORIA = Object.fromEntries([...CATEGORIAS.map((c) => [c.clave, c.texto]), [SIN_ORIGEN, 'Sin origen']]);

export async function origenDeLosProspectos({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const fv = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'c.fecha_conversion', 'c.project_id');
  const fl = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, ENTRY, 'l.project_id');
  const off = fv.params.length;
  const wl = fl.where.replace(/\$(\d+)/g, (_, n) => '$' + (Number(n) + off));
  // Con gestora, su PARTE de cada venta (#1257), como `paisesMasVendidos`.
  const params = [...fv.params, ...fl.params];
  let peso = '1';
  if (asesoraId) {
    params.push(idsDe(asesoraId));
    peso = pesoDeLaGestora('c', `$${params.length}`);
  }

  const { rows } = await query(
    `WITH ventas AS (
       SELECT ${CATEGORIA_DE_ORIGEN} AS canal,
              COUNT(*)::int AS ventas,
              COUNT(DISTINCT c.lead_id)::int AS clientes,
              ROUND(COALESCE(SUM(c.importe_total * ${peso}), 0), 2) AS vendido,
              ROUND(COALESCE(SUM(
                (SELECT COALESCE(SUM(cp.importe), 0)
                   FROM conversion_payments cp WHERE cp.conversion_id = c.id) * ${peso}), 0), 2) AS cobrado
         FROM conversions c
         LEFT JOIN leads l ON l.id = c.lead_id
         LEFT JOIN lead_utms lu ON lu.lead_id = c.lead_id
         ${fv.where}
          AND NOT c.es_mensualidad
        GROUP BY 1
     ),
     lds AS (
       SELECT ${CATEGORIA_DE_ORIGEN} AS canal,
              COUNT(*)::int AS leads,
              COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM conversions cvx
                                              WHERE cvx.lead_id = l.id
                                                AND cvx.fecha_conversion >= ${ENTRY}::date))::int AS leads_convertidos
         FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
         LEFT JOIN lead_utms lu ON lu.lead_id = l.id
         ${wl}
        GROUP BY 1
     )
     SELECT COALESCE(ventas.canal, lds.canal) AS canal,
            COALESCE(lds.leads, 0) AS leads,
            COALESCE(lds.leads_convertidos, 0) AS leads_convertidos,
            CASE WHEN COALESCE(lds.leads, 0) > 0
                 THEN ROUND(COALESCE(lds.leads_convertidos, 0)::numeric * 100 / lds.leads, 1)
                 ELSE 0 END AS tasa_conversion,
            COALESCE(ventas.ventas, 0) AS ventas,
            COALESCE(ventas.clientes, 0) AS clientes,
            COALESCE(ventas.vendido, 0) AS vendido,
            COALESCE(ventas.cobrado, 0) AS cobrado
       FROM ventas
       FULL OUTER JOIN lds ON lds.canal = ventas.canal
      ORDER BY vendido DESC, leads DESC`,
    params
  );
  const totalLeads = rows.reduce((s, r) => s + Number(r.leads || 0), 0);
  return rows.map((r) => ({
    ...r,
    // `canal` es la clave de la categoría fija; `nombre`, cómo se llama en pantalla.
    nombre: TEXTO_DE_CATEGORIA[r.canal] || r.canal,
    tasa_conversion: Number(r.tasa_conversion),
    vendido: Number(r.vendido),
    cobrado: Number(r.cobrado),
    // Qué parte de los prospectos del rango es de esta categoría. En `sin_origen`
    // es EL porcentaje que dice si la tubería funciona.
    pct_prospectos: totalLeads > 0 ? Number(((Number(r.leads || 0) * 100) / totalLeads).toFixed(1)) : 0,
  }));
}

// Prospectos y ventas por CAMPUS y PAÍS DE ENTRADA (#221): «Psiko Aprende ·
// México», «Fono Aprende · Chile». El país es el del subdominio por el que
// entró el prospecto (`leads.pais_origen`), no el del teléfono —ese es el de
// `paisesMasVendidos`, que sigue igual—. Lo que no tiene país sale aparte
// (`pais` = null): su tamaño dice cuánto falta por medir (Make sin la página,
// dominio raíz).
//
// Mismas dos fechas que países y canales: los prospectos por su entrada y las
// ventas por su fecha de venta. Una venta cuenta en el campus de la VENTA y en
// el país de su prospecto; sin prospecto, sin país.
//
// Con `por: 'entrada'` (15/12/2026, Diego: «de qué subdominio llegó… la
// estadística»), lo mismo pero por la WEB por la que entró: «ISEIE ·
// mxn.iseie.com». Cada fila trae `entrada` en vez de `pais`.
export async function paisesDeEntrada({ projectId, projectIds, from, to, asesoraId, paisEntrada, por = 'pais' }) {
  const porEntrada = por === 'entrada';
  const claveVenta = porEntrada ? sqlEntradaDelLead('lv') : 'lv.pais_origen';
  const claveLead = porEntrada ? sqlEntradaDelLead('l') : 'l.pais_origen';
  const fv = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'c.fecha_conversion', 'c.project_id');
  const fl = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, ENTRY, 'l.project_id');
  const off = fv.params.length;
  const wl = fl.where.replace(/\$(\d+)/g, (_, n) => '$' + (Number(n) + off));
  // Con una gestora, su PARTE de cada venta (`conversion_reparto`), igual que
  // `paisesMasVendidos`: la compartida le cuenta la mitad, no entera (QA de
  // CRM#1182 y CRM-ISEIE#820). Su parámetro va el último.
  const params = [...fv.params, ...fl.params];
  let peso = '1';
  if (asesoraId) {
    params.push(idsDe(asesoraId));
    peso = pesoDeLaGestora('c', `$${params.length}`);
  }

  const { rows } = await query(
    `WITH ventas AS (
       SELECT c.project_id, ${claveVenta} AS pais,
              COUNT(*)::int AS ventas,
              COUNT(DISTINCT c.lead_id)::int AS clientes,
              ROUND(COALESCE(SUM(c.importe_total * ${peso}), 0), 2) AS vendido,
              ROUND(COALESCE(SUM(
                (SELECT COALESCE(SUM(cp.importe), 0)
                   FROM conversion_payments cp WHERE cp.conversion_id = c.id) * ${peso}), 0), 2) AS cobrado
         FROM conversions c
         LEFT JOIN leads lv ON lv.id = c.lead_id
         ${fv.where}
          AND NOT c.es_mensualidad
        GROUP BY 1, 2
     ),
     lds AS (
       SELECT l.project_id, ${claveLead} AS pais,
              COUNT(*)::int AS leads,
              COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM conversions cvx
                                              WHERE cvx.lead_id = l.id
                                                AND cvx.fecha_conversion >= ${ENTRY}::date))::int AS leads_convertidos
         FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
         ${wl}
        GROUP BY 1, 2
     )
     SELECT COALESCE(ventas.project_id, lds.project_id) AS project_id,
            p.nombre AS campus,
            COALESCE(ventas.pais, lds.pais) AS pais,
            COALESCE(lds.leads, 0) AS leads,
            COALESCE(lds.leads_convertidos, 0) AS leads_convertidos,
            CASE WHEN COALESCE(lds.leads, 0) > 0
                 THEN ROUND(COALESCE(lds.leads_convertidos, 0)::numeric * 100 / lds.leads, 1)
                 ELSE 0 END AS tasa_conversion,
            COALESCE(ventas.ventas, 0) AS ventas,
            COALESCE(ventas.clientes, 0) AS clientes,
            COALESCE(ventas.vendido, 0) AS vendido,
            COALESCE(ventas.cobrado, 0) AS cobrado
       FROM ventas
       FULL OUTER JOIN lds ON lds.project_id = ventas.project_id
                          AND lds.pais IS NOT DISTINCT FROM ventas.pais
       LEFT JOIN projects p ON p.id = COALESCE(ventas.project_id, lds.project_id)
      ORDER BY p.nombre, (COALESCE(ventas.pais, lds.pais) IS NULL), vendido DESC, leads DESC`,
    params
  );
  return rows.map(({ pais, ...r }) => ({
    ...r,
    ...(porEntrada ? { entrada: pais } : { pais }),
    project_id: Number(r.project_id),
    tasa_conversion: Number(r.tasa_conversion),
    vendido: Number(r.vendido),
    cobrado: Number(r.cobrado),
  }));
}

// La web por la que entró un prospecto: solo el HOST, sin «www.» («mxn.iseie.com»,
// «fonoaprende.com»). La dirección de la ficha o, si no, la de su origen
// (`lead_utms`). Los enlaces de seguimiento de los correos de Brevo no son una
// web: salen juntos como «enlace de un correo». Sin dirección, NULL.
export const sqlEntradaDelLead = (a) => `(SELECT CASE WHEN x.h ~ '(brevo\\.net|sendib)' THEN 'enlace de un correo' ELSE x.h END
     FROM (SELECT NULLIF(regexp_replace(lower(substring(
             COALESCE(NULLIF(${a}.landing_url, ''),
                      (SELECT NULLIF(u.landing_url, '') FROM lead_utms u WHERE u.lead_id = ${a}.id ORDER BY u.id LIMIT 1))
             from '^[a-zA-Z][a-zA-Z0-9+.-]*://([^/:?#]+)')), '^www\\.', ''), '') AS h) x)`;

// Formacion de una venta, en tres niveles. El texto libre viene sucio: se le
// quitan los prefijos de 'servicio academico' y de 'pago de mensualidad'.
const FORMACION = `COALESCE(
    pcat.nombre,
    pnom.nombre,
    NULLIF(TRIM(regexp_replace(regexp_replace(regexp_replace(c.producto_contratado,
      '^[[:space:]]*Producto/servicio:[[:space:]]*servicio[[:space:]]+acad[eé]mico[,;]?[[:space:]]*', '', 'i'),
      '^[[:space:]]*pago[[:space:]]+(de[[:space:]]+)?(la[[:space:]]+)?(mensualidad|cuota|matr[ií]cula)[^,]*[,]?[[:space:]]*', '', 'i'),
      '^[[:space:]]*servicio[[:space:]]+acad[eé]mico[[:space:]]*$', '', 'i')), ''),
    '— sin formación —')`;

export async function formacionesMasVendidas({ projectId, projectIds, from, to, asesoraId, paisEntrada }) {
  const { where, params } = buildFilter({ projectId, projectIds, from, to, asesoraId, paisEntrada }, 'c.fecha_conversion', 'c.project_id');
  // Con gestora, su PARTE de cada venta (#1257). Su parametro va el ultimo.
  let peso = '1';
  if (asesoraId) {
    params.push(idsDe(asesoraId));
    peso = pesoDeLaGestora('c', `$${params.length}`);
  }
  const { rows } = await query(
    `SELECT ${FORMACION} AS formacion,
            CASE WHEN pcat.id IS NOT NULL THEN 'catálogo'
                 WHEN pnom.id IS NOT NULL THEN 'catálogo (por nombre)'
                 ELSE 'texto libre' END AS origen,
            COUNT(*)::int AS ventas,
            COUNT(DISTINCT c.lead_id)::int AS clientes,
            ROUND(COALESCE(SUM(c.importe_total * ${peso}), 0), 2) AS vendido,
            ROUND(COALESCE(AVG(c.importe_total * ${peso}), 0), 2) AS ticket_medio
       FROM conversions c
       LEFT JOIN products pcat ON pcat.id = c.producto_contratado_id
       LEFT JOIN products pnom ON pnom.project_id = c.project_id
            AND c.producto_contratado_id IS NULL
            AND LOWER(TRIM(pnom.nombre)) = LOWER(TRIM(c.producto_contratado))
       ${where}
          AND NOT c.es_mensualidad

      GROUP BY 1, 2
      ORDER BY vendido DESC`,
    params
  );
  return rows;
}

// Detras de cada numero del panel, las filas que lo componen. Es lo que abre el
// popup al pulsar un importe o un contador.
export async function detalleMetrica({ projectId, projectIds, from, to, tipo, asesoraId, mes, pais, formacion, limite, base }) {
  // El popup se conforma con 500; una descarga quiere todas las filas.
  const TOPE = Math.min(Math.max(Number(limite) || 500, 1), 20000);
  // El mismo criterio que la tabla de la que se ha pulsado el numero. Si no, el
  // de fuera y el de dentro cuentan cosas distintas.
  const porFactura = base === 'factura';
  const cond = [];
  const params = [];
  let idx = 1;
  const add = (sql, val) => { cond.push(sql.replace('?', `$${idx++}`)); params.push(val); };

  // El mes acota por encima del rango: es el que se pulsa en la tabla.
  const desde = mes ? `${mes}-01` : (from || '2026-01-01');
  const hasta = mes ? `${mes}-01` : (to || new Date().toISOString().slice(0, 10));
  const finMes = mes ? `(DATE '${mes}-01' + INTERVAL '1 month' - INTERVAL '1 day')::date` : null;

  if (tipo === 'leads') {
    { const lista = comoLista(projectId, projectIds);
      if (lista) add('l.project_id = ANY(?::int[])', lista); }
    // 'convertidos' son los leads DE ESE PERIODO que acabaron comprando; no la
    // gente que ese mes pago una mensualidad de algo que compro antes.
    if (tipo === 'leads-convertidos') {
      cond.push(`EXISTS (SELECT 1 FROM conversions cvx WHERE cvx.lead_id = l.id
                          AND cvx.fecha_conversion >= ${ENTRY}::date)`);
    }
    add(`${ENTRY}::date >= ?`, desde);
    cond.push(finMes ? `${ENTRY}::date <= ${finMes}` : `${ENTRY}::date <= $${idx++}`);
    if (!finMes) params.push(hasta);
    if (asesoraId === 'sin') cond.push('l.responsable_id IS NULL');
    else if (asesoraId) {
      // A mano y no con add(): el parametro se repite y add() solo sustituye el
      // primer '?'. Es lo de antes MAS quien comparte la venta del prospecto.
      const ph = `$${idx++}`;
      cond.push(`(COALESCE(l.responsable_id, (SELECT cv.vendedora_id FROM conversions cv
                                               WHERE cv.lead_id = l.id AND cv.vendedora_id IS NOT NULL
                                               ORDER BY cv.fecha_conversion LIMIT 1)) = ANY(${ph}::int[])
                  OR EXISTS (SELECT 1 FROM conversion_reparto r
                              WHERE r.lead_id = l.id AND r.vendedora_id = ANY(${ph}::int[]) AND r.compartida))`);
      params.push(idsDe(asesoraId));
    }
    const { rows } = await query(
      `SELECT l.id, l.nombre AS cliente, l.email, l.telefono, l.status AS estado,
              ${ENTRY}::date AS fecha,
              COALESCE(u.nombre, '— sin asesora —') AS asesora,
              (SELECT ${PAIS_TEL} FROM (SELECT (CASE WHEN LENGTH(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '')) > 15 THEN LEFT(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', ''), 11) ELSE regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '') END) AS tel) _t) AS pais,
              EXISTS (SELECT 1 FROM conversions cvx WHERE cvx.lead_id = l.id
                       AND cvx.fecha_conversion >= ${ENTRY}::date) AS convirtio,
              (SELECT COUNT(*) FROM conversions cv WHERE cv.lead_id = l.id)::int AS ventas
         FROM (SELECT * FROM leads WHERE deleted_at IS NULL) l
         LEFT JOIN users u ON u.id = l.responsable_id
        WHERE ${cond.join(' AND ')}
        ORDER BY fecha DESC, l.id DESC
        LIMIT ${TOPE}`, params);
    return rows;
  }

  // 'leads-convertidos' es la columna Convertidos: las mismas ventas del mes que
  // cuenta la tabla. Antes listaba los leads entrados en el mes que acabaron
  // comprando, que es otra pregunta y daba otro numero.
  if (tipo === 'ventas' || tipo === 'leads-convertidos') {
    { const lista = comoLista(projectId, projectIds);
      if (lista) add('c.project_id = ANY(?::int[])', lista); }
    const DV = porFactura ? FEC_VENTA : 'c.fecha_conversion';
    add(`${DV} >= ?`, desde);
    cond.push(finMes ? `${DV} <= ${finMes}` : `${DV} <= $${idx++}`);
    if (!finMes) params.push(hasta);
    if (asesoraId === 'sin') cond.push(sinGestora('c'));
    else if (asesoraId) add(esDeLaGestora('c', '?'), idsDe(asesoraId));
    // LA PARTE QUE LE TOCA A ELLA.
    //
    // Mirando lo de UNA asesora, una venta repartida no es suya entera: es
    // mitad y mitad. El panel de arriba ya lo cuenta asi —Catherine, septiembre:
    // 5.067,50 EUR— pero las filas de este popup enseñaban el importe completo y
    // sumaban 5.190,00: los 122,50 de diferencia son la mitad de la compartida.
    // Con esto, las filas vuelven a sumar lo que dice el numero que las abre.
    // Sin asesora (la vista de todo) el peso es 1: la venta es una para la casa.
    let PESO = '1';
    if (asesoraId && asesoraId !== 'sin') {
      params.push(idsDe(asesoraId));
      PESO = pesoDeLaGestora('c', `$${idx++}`);
    }
    // Placeholder explicito: FORMACION lleva '?' dentro de sus regex y add()
    // sustituiria el primero, que no es el nuestro.
    if (formacion) { cond.push(`${FORMACION} = $${idx++}`); params.push(formacion); }
    // Las marcadas como mensualidad no salen aqui: el popup tiene que cuadrar
    // con el numero de ventas del panel, que tampoco las cuenta.
    cond.push('NOT c.es_mensualidad');
    // Y por lo mismo, una venta sin ningun cobro tampoco: es una proforma que el
    // cliente no pago. El panel ya la excluye; sin esto el popup enseñaba una fila
    // de mas y el numero de fuera no cuadraba con las filas de dentro.
    cond.push('EXISTS (SELECT 1 FROM conversion_payments cpx WHERE cpx.conversion_id = c.id)');
    // El pais sale del prefijo del telefono, igual que en el ranking. PAIS_TEL
    // espera una columna 'tel', asi que se la damos con una subconsulta en vez
    // de reescribir el SQL a mano.
    if (pais) {
      cond.push(`(SELECT ${PAIS_TEL} FROM (SELECT (CASE WHEN LENGTH(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '')) > 15 THEN LEFT(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', ''), 11) ELSE regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '') END) AS tel) _t) = $${idx++}`);
      params.push(pais);
    }
    const { rows } = await query(
      `SELECT c.id, l.nombre AS cliente, l.email, l.telefono,
              c.fecha_conversion AS fecha,
              ${FORMACION_CON_FACTURA} AS formacion,
              ${ES_MENSUALIDAD} AS es_mensualidad,
              c.importe_total * ${PESO} AS importe,
              -- De los cobros reales, NO de c.importe_pagado: ese campo declara
              -- 240.502,95 EUR de mas en 2026 y enseñaba cobros donde no los hay.
              COALESCE((SELECT SUM(cp2.importe) FROM conversion_payments cp2
                               WHERE cp2.conversion_id = c.id), 0) * ${PESO} AS cobrado,
              -- Lo que cuenta COMO VENTA: el cobro que abre la ficha. Los
              -- siguientes son mensualidades y se cuentan en su metrica. Sin
              -- esta columna la fila solo enseñaba el precio del curso entero.
              COALESCE((SELECT cp3.importe FROM conversion_payments cp3
                               WHERE cp3.conversion_id = c.id
                               ORDER BY cp3.fecha, cp3.id LIMIT 1), 0) * ${PESO} AS como_venta,
              -- La asesora, y las DOS cuando la venta esta repartida. El filtro
              -- de arriba ya encuentra estas ventas para las dos, pero la fila
              -- enseñaba solo a la dueña del lead y no habia forma de saber
              -- cual de las cinco era la compartida. Diego, 21/09.
              COALESCE(
                (SELECT string_agg(u2.nombre, ' + ' ORDER BY u2.nombre)
                   FROM conversion_vendedoras cv2 JOIN users u2 ON u2.id = cv2.user_id
                  WHERE cv2.conversion_id = c.id),
                u.nombre, '— sin asesora —') AS asesora,
              EXISTS (SELECT 1 FROM conversion_vendedoras cv3
                       WHERE cv3.conversion_id = c.id) AS compartida,
              (SELECT ${PAIS_TEL} FROM (SELECT (CASE WHEN LENGTH(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '')) > 15 THEN LEFT(regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', ''), 11) ELSE regexp_replace(regexp_replace(COALESCE(l.telefono, ''), '[^0-9]', '', 'g'), '^00', '') END) AS tel) _t) AS pais,
              (SELECT COUNT(*) FROM conversion_payments cp WHERE cp.conversion_id = c.id)::int AS cobros,
              (SELECT COUNT(*) FROM conversions c0 WHERE c0.lead_id = c.lead_id
                 AND c0.fecha_conversion < c.fecha_conversion)::int AS ventas_previas,
              (SELECT string_agg(i.codigo, ', ' ORDER BY i.numero) FROM invoices i
                WHERE i.conversion_id = c.id AND i.estado <> 'cancelada') AS facturas
         FROM conversions c
         LEFT JOIN leads l ON l.id = c.lead_id
         LEFT JOIN users u ON u.id = COALESCE(c.vendedora_id, l.responsable_id)
         LEFT JOIN products pcat ON pcat.id = c.producto_contratado_id
         LEFT JOIN products pnom ON pnom.project_id = c.project_id
              AND c.producto_contratado_id IS NULL
              AND LOWER(TRIM(pnom.nombre)) = LOWER(TRIM(c.producto_contratado))
        WHERE ${cond.join(' AND ')}
        ORDER BY c.fecha_conversion DESC, c.id DESC
        LIMIT ${TOPE}`, params);
    return rows;
  }

  // LAS TRES CAJAS DE LO COBRADO (Diego, 19/10/2026: «cifras separadas»): las
  // filas que hay detras de «de ventas del periodo», «de ventas anteriores» y
  // «cuotas». Con la MISMA regla que la tabla (`claseDelCobro`) y las fechas de
  // SU base, «cerrado» incluida. El periodo es el de la fila pulsada: el mes
  // recortado al rango, o el rango entero. Cada fila lleva la parte de la
  // gestora (su peso), asi que las filas suman el numero que las abre.
  const CAJAS = { 'cobros-periodo': 'periodo', 'cobros-anteriores': 'anteriores', 'cobros-cuotas': 'cuotas' };
  if (CAJAS[tipo]) {
    const { porFactura: pf, DV, DC: DCb } = fechasDeLaBase(base);
    const finDelMes = mes
      ? new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10)
      : null;
    // Las fechas ISO se ordenan como texto: el mayor de los inicios y el menor
    // de los finales es el periodo de la fila.
    const ini = mes ? [`${mes}-01`, from].filter(Boolean).sort().pop() : (from || null);
    const fin = mes ? [finDelMes, to].filter(Boolean).sort()[0] : (to || null);
    const p = [];
    const w = [];
    const lista = comoLista(projectId, projectIds);
    if (lista) { p.push(lista); w.push(`c.project_id = ANY($${p.length}::int[])`); } else w.push(SIN_PRUEBAS('c.project_id'));
    p.push(ini); const pIni = `$${p.length}`;
    p.push(fin); const pFin = `$${p.length}`;
    w.push(`(${pIni}::date IS NULL OR (${DCb})::date >= ${pIni}::date)`);
    w.push(`(${pFin}::date IS NULL OR (${DCb})::date <= ${pFin}::date)`);
    if (pf) w.push(`${DCb} IS NOT NULL`);
    let reparto = '';
    let PESO = '1';
    if (asesoraId === 'sin') {
      reparto = 'JOIN conversion_reparto r ON r.conversion_id = c.id AND r.vendedora_id IS NULL';
      PESO = 'r.peso';
    } else if (asesoraId) {
      // Con un equipo, la parte de todas las suyas juntas: una fila por cobro.
      p.push(idsDe(asesoraId));
      // (#875: la misma funcion que el resto.)
      w.push(esDeLaGestora('c', `$${p.length}`));
      PESO = pesoDeLaGestora('c', `$${p.length}`);
    }
    // CAJAS[tipo] sale de la lista de arriba, nunca de la URL.
    w.push(`(${claseDelCobro({ DV, DC: DCb, pDesde: pIni, pHasta: pFin, porMes: false })}) = '${CAJAS[tipo]}'`);
    const { rows } = await query(
      `SELECT cp.id, l.nombre AS cliente, l.email, cp.fecha,
              cp.importe * ${PESO} AS importe,
              COALESCE(cp.metodo, '—') AS metodo,
              c.id AS venta, c.fecha_conversion AS fecha_venta,
              LEFT(COALESCE(c.producto_contratado, ''), 46) AS formacion,
              (SELECT ci.numero FROM conversion_installments ci WHERE ci.payment_id = cp.id LIMIT 1) AS cuota,
              (SELECT i.codigo FROM invoices i WHERE i.payment_id = cp.id AND i.estado <> 'cancelada' LIMIT 1) AS factura,
              ${FEC_COBRO}::date AS emitida,
              COALESCE(
                (SELECT string_agg(u2.nombre, ' + ' ORDER BY u2.nombre)
                   FROM conversion_vendedoras cv2 JOIN users u2 ON u2.id = cv2.user_id
                  WHERE cv2.conversion_id = c.id),
                u.nombre, '— sin asesora —') AS asesora
         FROM conversion_payments cp
         JOIN conversions c ON c.id = cp.conversion_id
         ${reparto}
         LEFT JOIN leads l ON l.id = c.lead_id
         LEFT JOIN users u ON u.id = COALESCE(c.vendedora_id, l.responsable_id)
        WHERE ${w.join(' AND ')}
        ORDER BY cp.fecha DESC, cp.id DESC
        LIMIT ${TOPE}`, p);
    return rows;
  }

  // cobros y mensualidades comparten consulta; cambia el filtro.
  { const lista = comoLista(projectId, projectIds);
    if (lista) add('c.project_id = ANY(?::int[])', lista); }
  const DC = porFactura ? FEC_COBRO : 'cp.fecha';
  add(`${DC} >= ?`, desde);
  cond.push(finMes ? `${DC} <= ${finMes}` : `${DC} <= $${idx++}`);
  if (!finMes) params.push(hasta);
  if (asesoraId === 'sin') cond.push(sinGestora('c'));
  else if (asesoraId) add(esDeLaGestora('c', '?'), idsDe(asesoraId));
  // Un cobro es "de la venta" si es el primero Y su ficha es una venta de
  // verdad: en una marcada como mensualidad no hay venta que cobrar, así que
  // todos sus cobros son cuota.
  const ES_PRIMERO = `NOT c.es_mensualidad AND NOT EXISTS (SELECT 1 FROM conversion_payments p0
      WHERE p0.conversion_id = cp.conversion_id
        AND (p0.fecha < cp.fecha OR (p0.fecha = cp.fecha AND p0.id < cp.id)))`;
  if (tipo === 'mensualidades') cond.push(`NOT (${ES_PRIMERO})`);
  if (tipo === 'cobros-venta') cond.push(ES_PRIMERO);

  const { rows } = await query(
    `SELECT cp.id, l.nombre AS cliente, l.email, cp.fecha,
            ROUND(cp.importe, 2) AS importe,
            COALESCE(cp.metodo, '—') AS metodo,
            LEFT(COALESCE(cp.notas, ''), 60) AS notas,
            COALESCE(u.nombre, '— sin asesora —') AS asesora,
            c.id AS venta, c.fecha_conversion AS fecha_venta,
            LEFT(COALESCE(c.producto_contratado, ''), 46) AS formacion,
            (SELECT ci.numero FROM conversion_installments ci WHERE ci.payment_id = cp.id LIMIT 1) AS cuota,
            (SELECT i.codigo FROM invoices i WHERE i.payment_id = cp.id AND i.estado <> 'cancelada' LIMIT 1) AS factura,
            -- Cuando se cuenta por factura, esta es la fecha que manda: sin ella
            -- un cobro de junio aparece en julio sin explicacion visible.
            ${FEC_COBRO}::date AS emitida,
            (${ES_PRIMERO}) AS es_primer_cobro
       FROM conversion_payments cp
       JOIN conversions c ON c.id = cp.conversion_id
       LEFT JOIN leads l ON l.id = c.lead_id
       LEFT JOIN users u ON u.id = COALESCE(c.vendedora_id, l.responsable_id)
      WHERE ${cond.join(' AND ')}
      ORDER BY cp.fecha DESC, cp.id DESC
      LIMIT ${TOPE}`, params);
  return rows;
}

// Lo que dice la factura, limpio. Se le quitan los prefijos de relleno
// ("Producto/servicio:", "servicio academico", "pago mensualidad 6,") hasta
// dejar el nombre del curso, si es que hay uno debajo.
const DESC_FACTURA = `(
    SELECT NULLIF(TRIM(BOTH ' .,;-' FROM regexp_replace(regexp_replace(regexp_replace(
             string_agg(DISTINCT it->>'descripcion', ' '),
             'Producto/servicio:', '', 'gi'),
             'servicio[[:space:]]*acad[eé]mico', '', 'gi'),
             '^[[:space:].,;]*pago[[:space:]]*(de[[:space:]]+)?(la[[:space:]]+)?(mensualidad|cuota|plazo|matr[ií]cula)?[[:space:]]*[0-9]*', '', 'i')), '')
      FROM invoices i_f, jsonb_array_elements(i_f.items) it
     WHERE i_f.conversion_id = c.id AND i_f.estado <> 'cancelada')`;

// Formacion con la factura como ultimo recurso antes de rendirse.
const FORMACION_CON_FACTURA = `COALESCE(
    pcat.nombre,
    pnom.nombre,
    NULLIF(TRIM(regexp_replace(regexp_replace(regexp_replace(c.producto_contratado,
      '^[[:space:]]*Producto/servicio:[[:space:]]*servicio[[:space:]]+acad[eé]mico[,;]?[[:space:]]*', '', 'i'),
      '^[[:space:]]*pago[[:space:]]+(de[[:space:]]+)?(la[[:space:]]+)?(mensualidad|cuota|matr[ií]cula)[^,]*[,]?[[:space:]]*', '', 'i'),
      '^[[:space:]]*servicio[[:space:]]+acad[eé]mico[[:space:]]*$', '', 'i')), ''),
    ${DESC_FACTURA},
    '— sin formación —')`;

// Si el registro es en realidad el cobro de una mensualidad y no una venta nueva.
// No basta con que la factura diga "mensualidad": una venta con plan de pago tiene
// facturas que lo dicen y sigue siendo una venta. Tiene que ademas NO tener plan
// de cuotas y como mucho un cobro.
const ES_MENSUALIDAD = `(
    COALESCE(c.producto_contratado, '') ~* '(mensualidad|cuota)[[:space:]]*[0-9]'
    OR (
      ${DESC_FACTURA} IS NOT NULL
      AND (SELECT string_agg(it2->>'descripcion', ' ') FROM invoices i_m,
            jsonb_array_elements(i_m.items) it2
           WHERE i_m.conversion_id = c.id AND i_m.estado <> 'cancelada')
          ~* '(mensualidad|cuota|plazo)[[:space:]]*[0-9]'
      AND NOT EXISTS (SELECT 1 FROM conversion_installments ci WHERE ci.conversion_id = c.id)
      AND (SELECT COUNT(*) FROM conversion_payments cpm WHERE cpm.conversion_id = c.id) <= 1
    ))`;

// Lo que un informe «por factura» va a dejar fuera.
//
// Ese informe cuenta por la fecha de la FACTURA, asi que una venta cobrada pero
// aun sin facturar no tiene fecha por la que contar y no aparece. Es correcto
// —responde a «que facture»— pero quien descarga no tiene por que saberlo, y se
// lleva un total mas bajo sin enterarse.
//
// Esto lo devuelve para poder avisarle ANTES de descargar.
export async function ventasSinFacturaEnRango({ projectId, projectIds, from, to, asesoraId = null }) {
  const lista = comoLista(projectId, projectIds);
  const { rows } = await query(
    `SELECT cv.id, COALESCE(l.nombre, '—') AS cliente,
            SUM(cp.importe) AS cobrado,
            MAX(cp.fecha)::date AS ultimo_cobro,
            COALESCE(NULLIF(cv.producto_contratado, ''), '—') AS curso
       FROM conversion_payments cp
       JOIN conversions cv ON cv.id = cp.conversion_id
       LEFT JOIN leads l ON l.id = cv.lead_id
      WHERE ($1::int[] IS NULL OR cv.project_id = ANY($1::int[]))
        AND ($2::date IS NULL OR cp.fecha >= $2::date)
        AND ($3::date IS NULL OR cp.fecha <= $3::date)
        -- La factura puede colgar de la venta o del cobro: se miran las dos.
        AND NOT EXISTS (
          SELECT 1 FROM invoices i
           WHERE ${FACTURA_REAL}
             AND (i.conversion_id = cv.id OR i.payment_id = cp.id))
        -- De una gestora o de un equipo comercial: por el reparto, como el resto.
        AND ($4::int[] IS NULL OR ${esDeLaGestora('cv', '$4')})
      GROUP BY cv.id, l.nombre, cv.producto_contratado
      ORDER BY ultimo_cobro DESC, cobrado DESC`,
    [lista, from || null, to || null, asesoraId ? idsDe(asesoraId) : null]
  );
  return {
    ventas: rows.length,
    importe: rows.reduce((s, r) => s + Number(r.cobrado), 0),
    detalle: rows.slice(0, 50),
  };
}

/**
 * COMO VOY YO: el puesto y la tasa de conversion de una gestora.
 *
 * EL PUESTO ES POR LO COBRADO desde el 08/10 (Diego, 08/10: «en los reportes el ranking de gestora es por lo cobrado»): los pagos registrados en el periodo, por su fecha de cobro y
 * repartidos como la venta (`conversion_reparto`). Antes fue por numero de
 * ventas y, del 30/09 al 08/10, por lo facturado. El cobrado sale de
 * `asesorasPorMes`, el mismo que pinta el panel de asesoras en Informes.
 *
 * Diego, 22/09: «debe mostrar en el dashboard y en prospectos: eres la gestora
 * numero X de ventas», y «su tasa de conversion en prospectos y clientes, y
 * segun los parametros de sus % significa algo».
 *
 * NO SE INVENTA NINGUN CALCULO NUEVO. Sale de `asesorasPorMes`, que es el mismo
 * que pinta el panel de asesoras en Informes: mismas ventas --repartidas por
 * peso cuando son compartidas--, misma tasa. Si aqui se contara a mano, la
 * gestora veria un numero en su pantalla y otro distinto en el informe de su
 * jefe, y a partir de ahi ninguno de los dos vale.
 *
 * LO QUE SIGNIFICA EL PORCENTAJE se dice comparando con el equipo, no con unos
 * tramos inventados: «tu 8,2 % frente al 6,1 % del equipo» se entiende sin que
 * nadie tenga que fijar antes que es bueno y que es malo, y se ajusta solo
 * cuando el equipo mejora. Cuando Carlos ponga su baremo, se suma encima.
 *
 * Y NO DEVUELVE LOS NUMEROS DE LAS DEMAS: la gestora ve su puesto, su tasa, la
 * media del equipo y cuanto le falta para subir un puesto. Quien va delante es
 * un dato del jefe, no de la carrera.
 *
 * CIFRAS SEPARADAS (Diego, 19/10/2026). Cada fila lleva, ademas, Vendido (nº y
 * €, por fecha de venta), Facturado (por fecha de factura), Pendiente (de las
 * ventas del periodo) y lo Cobrado partido en tres —de ventas del periodo, de
 * ventas anteriores (las grandes con su nº y su fecha) y cuotas—; ver
 * `claseDelCobro`. Y quien manda recibe dos filas mas, fuera de la clasificacion:
 *
 *   · `sin_gestora`: el dinero que no es de nadie (una venta sin vendedora de un
 *     lead sin responsable). Antes se tiraba («sin asesora no compite») y las
 *     filas no sumaban la tarjeta de Cobrado: el 4.195 € del cobro #1197 de la
 *     venta #666 no salia en ningun sitio del ranking.
 *   · `total`: todas las filas sumadas, «Sin gestora» incluida. Su Cobrado es el
 *     de la tarjeta Cobrado del mismo periodo (los pagos registrados por su
 *     fecha de cobro). Solo puede diferir en un centimo cuando hay ventas
 *     compartidas, por el redondeo de cada parte.
 *
 * El orden NO cambia: por lo cobrado (decidido el 08/10).
 */
export async function miPuesto({ userId, projectId, projectIds, from, to, base = 'cobro', esJefe = false, soloEstas = null }) {
  // `base = 'cobro'` cuenta cada venta POR SU FECHA DE VENTA; 'factura', por la
  // fecha de la factura. Para «cuantas llevo este mes» manda la de venta: una
  // venta cerrada hoy cuenta hoy, y una que todavia no se ha facturado cuenta
  // igual --si no, la gestora cierra tres y su pantalla sigue diciendo cero
  // hasta que administracion emita, que es justo lo que no depende de ella--.
  //
  // Agrupado por RANGO y no por mes (19/10): «de ventas del periodo» se decide
  // contra el periodo pedido entero, no contra cada mes. El resto de cifras
  // sale igual que sumando los meses.
  const filas = await asesorasPorMes({ projectId, projectIds, from, to, asesoraId: null, base, agrupar: 'rango' });

  const vacia = (id, nombre) => ({
    user_id: id, nombre, leads: 0, ventas: 0, vendido: 0, cobrado: 0, cobros: 0, facturado: 0, pendiente: 0,
    cobrado_del_periodo: 0, cobrado_anteriores: 0, cobrado_en_cuotas: 0,
    ventas_anteriores: 0, anteriores_grandes: [],
  });
  const sumar = (a, f) => {
    for (const k of ['leads', 'ventas', 'vendido', 'cobrado', 'cobros', 'facturado', 'pendiente',
      'cobrado_del_periodo', 'cobrado_en_cuotas', 'ventas_anteriores']) {
      a[k] += Number(f[k]) || 0;
    }
    if (Array.isArray(f.anteriores_grandes)) a.anteriores_grandes.push(...f.anteriores_grandes);
  };

  // El rango puede coger mas de un mes: se suma por asesora y se recalcula la
  // tasa, porque la media de dos porcentajes no es el porcentaje del total.
  // Quien ya no trabaja aquí no compite en el ranking aunque tenga ventas
  // del periodo (CRM#1431/CRM-ISEIE#1022): a diferencia de getGestoresStats
  // (que arranca de users), esta tabla arranca de las ventas/leads, así que
  // hay que excluirla a mano.
  const { rows: bajas } = await query('SELECT id FROM users WHERE ya_no_trabaja_aqui = true');
  const idsBaja = new Set(bajas.map((b) => b.id));

  const porAsesora = new Map();
  // «Sin asesora» no compite, pero SI cuenta: va en su fila y en el total.
  const sinGestora = vacia(null, 'Sin gestora');
  const total = vacia(null, 'Total');
  for (const f of filas) {
    sumar(total, f);
    if (f.asesora_id == null) { sumar(sinGestora, f); continue; }
    if (idsBaja.has(f.asesora_id)) { sumar(sinGestora, f); continue; }
    const a = porAsesora.get(f.asesora_id) || vacia(f.asesora_id, f.asesora);
    sumar(a, f);
    porAsesora.set(f.asesora_id, a);
  }

  const tasaDe = (a) => (a.leads > 0 ? Math.round((a.ventas / a.leads) * 1000) / 10 : 0);
  // Por lo COBRADO, y en empate por numero de ventas. Redondeado al
  // centimo: la suma de repartos deja decimales que no deben desempatar.
  const cent = (v) => Math.round(v * 100) / 100;
  const cerrar = (a) => {
    for (const k of ['vendido', 'cobrado', 'facturado', 'pendiente', 'cobrado_del_periodo', 'cobrado_en_cuotas']) {
      a[k] = cent(a[k]);
    }
    // Por diferencia, como en la consulta: las tres partes suman SIEMPRE lo
    // cobrado de la fila.
    a.cobrado_anteriores = cent(a.cobrado - a.cobrado_del_periodo - a.cobrado_en_cuotas);
    // Una venta puede venir en varias filas (varios meses): se junta antes de
    // elegir las grandes.
    const porVenta = new Map();
    for (const g of a.anteriores_grandes) {
      const v = porVenta.get(g.venta_id) || { venta_id: g.venta_id, fecha_venta: g.fecha_venta, importe: 0 };
      v.importe = cent(v.importe + (Number(g.importe) || 0));
      porVenta.set(g.venta_id, v);
    }
    a.anteriores_grandes = [...porVenta.values()]
      .filter((g) => g.importe >= ANTERIOR_GRANDE)
      .sort((x, y) => y.importe - x.importe || x.venta_id - y.venta_id)
      .slice(0, ANTERIORES_A_LA_VISTA);
    // Los cobros de una venta compartida van por partes: el total, entero.
    a.cobros = Math.round(a.cobros * 10) / 10;
    a.tasa = tasaDe(a);
    return a;
  };
  for (const a of porAsesora.values()) cerrar(a);
  cerrar(sinGestora);
  cerrar(total);
  // Quien lleva un equipo (CRM#1105 / ISEIE#761): la clasificación es la de su
  // equipo. Su puesto, «de cuántas», la media y quién va delante salen de esas
  // filas, no del campus entero.
  const tabla = [...porAsesora.values()]
    .filter((a) => !Array.isArray(soloEstas) || soloEstas.includes(Number(a.user_id)))
    .sort((x, y) => y.cobrado - x.cobrado || y.ventas - x.ventas);

  const equipo = tabla.reduce((s, a) => ({
    leads: s.leads + a.leads, ventas: s.ventas + a.ventas, cobrado: s.cobrado + a.cobrado, facturado: s.facturado + a.facturado,
  }), { leads: 0, ventas: 0, cobrado: 0, facturado: 0 });
  const i = tabla.findIndex((a) => a.user_id === userId);
  const yo = i >= 0 ? tabla[i] : cerrar(vacia(userId, null));
  const arriba = i > 0 ? tabla[i - 1] : null;

  // Lo de una fila que se enseña: las cifras separadas incluidas.
  const cifras = (a) => ({
    leads: a.leads,
    ventas: a.ventas,
    vendido: a.vendido,
    cobrado: a.cobrado,
    cobros: a.cobros,
    cobrado_del_periodo: a.cobrado_del_periodo,
    cobrado_anteriores: a.cobrado_anteriores,
    cobrado_en_cuotas: a.cobrado_en_cuotas,
    ventas_anteriores: a.ventas_anteriores,
    anteriores_grandes: a.anteriores_grandes,
    facturado: a.facturado,
    pendiente: a.pendiente,
    tasa: a.tasa,
  });

  return {
    desde: from, hasta: to,
    // LA TABLA ENTERA, SOLO PARA QUIEN MANDA. Diego, 23/09: «para el admin en
    // esas pestañas debe tener como un desplegable del ranking y el % de
    // conversion de la media».
    //
    // A una gestora NO se le manda: ella ve su puesto, su tasa y la media. Que
    // cada una sepa el numero exacto de las demas no la ayuda a vender y
    // convierte el panel en un tablon de comparaciones.
    tabla: esJefe
      ? tabla.map((a, n) => ({ puesto: n + 1, user_id: a.user_id, nombre: a.nombre, ...cifras(a) }))
      : null,
    // Las dos filas de debajo de la tabla (19/10), tambien solo para quien manda.
    sin_gestora: esJefe ? cifras(sinGestora) : null,
    total: esJefe ? cifras(total) : null,
    // `null` cuando esta persona no entra en la clasificacion --no tiene leads
    // ni ventas en el periodo--, para que la pantalla no diga «eres la 0 de 7».
    puesto: i >= 0 ? i + 1 : null,
    de: tabla.length,
    nombre: yo.nombre,
    ...cifras(yo),
    // LA MEDIA DE LAS GESTORAS, sin «Sin gestora»: es contra la que se mide
    // cada una. La fila Total (`total.tasa`) la incluye y por eso da otra
    // cifra (13,4 % frente a 17,6 % en octubre, #534): la pantalla dice cuál es cuál.
    tasa_equipo: equipo.leads > 0 ? Math.round((equipo.ventas / equipo.leads) * 1000) / 10 : 0,
    ventas_equipo: equipo.ventas,
    cobrado_equipo: cent(equipo.cobrado),
    facturado_equipo: cent(equipo.facturado),
    // Cuanto falta para adelantar a quien va justo delante, EN EUROS
    // COBRADOS. Sin nombre: es lo que hace falta para espabilar, no una
    // lista de rivales.
    faltan_para_subir: arriba ? cent(arriba.cobrado - yo.cobrado) : null,
    // El primero de la tabla, para saber donde esta el liston.
    mejor_cobrado: tabla.length ? tabla[0].cobrado : 0,
    mejor_facturado: tabla.length ? tabla[0].facturado : 0,
    mejor_ventas: tabla.length ? tabla[0].ventas : 0,
  };
}

// ─── Contactos por campus y por gestora (#270) ──────────────────────────────
//
// Los correos de dirección piden «prospectos, CONTACTOS y ventas» por campus y
// por gestora. Prospectos y ventas ya salían de `overview` y `ventasVendedora`;
// los contactos no tenían dónde.
//
// LA MISMA REGLA QUE «TRABAJO HECHO» DE REPORTES (la consulta `act` de
// `seguimiento`): cada fila de `lead_interactions`, por su fecha en la zona
// horaria de la aplicación, sobre prospectos no borrados. «Las cifras, las
// mismas que en Reportes con esa empresa elegida» es literal del ticket: si aquí
// se contara de otra forma, el correo diría 40 y la pantalla 43.
//
// Un contacto se atribuye al campus del PROSPECTO y a quien lo lleva ahora
// (`responsable_id`), como el filtro por asesora de Reportes.

/** Contactos de cada campus en un rango (fechas incluidas). */
export async function contactosPorCampus({ projectIds, from, to }) {
  const ids = (projectIds || []).map(Number).filter(Number.isInteger);
  if (!ids.length) return [];
  const { rows } = await query(
    `SELECT l.project_id,
            count(*)::int AS contactos,
            count(DISTINCT li.lead_id)::int AS personas
       FROM lead_interactions li
       JOIN leads l ON l.id = li.lead_id
      WHERE l.deleted_at IS NULL
        AND l.project_id = ANY($1::int[])
        AND (li.fecha AT TIME ZONE '${TZ}')::date >= $2::date
        AND (li.fecha AT TIME ZONE '${TZ}')::date <= $3::date
      GROUP BY l.project_id`,
    [ids, from, to]
  );
  return rows.map((r) => ({ project_id: r.project_id, contactos: Number(r.contactos), personas: Number(r.personas) }));
}

/**
 * Contactos de cada persona que lleva los prospectos, en esos campus y en un
 * rango. Sin mirar el rol: el que lleva prospectos y los contacta cuenta, sea
 * gestora, admin o superadmin (#270: «aunque su rol principal sea admin»).
 */
export async function contactosPorGestora({ projectIds, from, to }) {
  const ids = (projectIds || []).map(Number).filter(Number.isInteger);
  if (!ids.length) return [];
  const { rows } = await query(
    `SELECT u.id AS user_id, u.nombre, count(*)::int AS contactos
       FROM lead_interactions li
       JOIN leads l ON l.id = li.lead_id
       JOIN users u ON u.id = l.responsable_id
      WHERE l.deleted_at IS NULL
        AND l.project_id = ANY($1::int[])
        AND (li.fecha AT TIME ZONE '${TZ}')::date >= $2::date
        AND (li.fecha AT TIME ZONE '${TZ}')::date <= $3::date
      GROUP BY u.id, u.nombre`,
    [ids, from, to]
  );
  return rows.map((r) => ({ user_id: r.user_id, nombre: r.nombre, contactos: Number(r.contactos) }));
}
