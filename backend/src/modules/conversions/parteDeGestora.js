/*
  LA PARTE DE CADA GESTORA EN UNA VENTA (CRM-ISEIE#875, gemela de CRM#1257, sigue de #1182 y #1225).

  Una venta atendida entre dos gestoras vale media para cada una. La regla
  vive en la vista `conversion_reparto` (una fila por venta y gestora, con su
  `peso`; la suma de los pesos de una venta es siempre 1). Lo que faltaba era
  UNA sola forma de pedírsela: el peso estaba escrito a mano en una veintena de
  consultas, y cada informe que se olvidaba sumaba la compartida entera a las
  dos. Lo encontró el QA de #1182 y, con otro informe, el de #1225.

  Aquí están las tres formas de preguntarlo, y las usan todos los informes y
  pantallas:

    · `esDeLaGestora(alias, ph)`   ¿es de ella la venta? (el filtro)
    · `pesoDeLaGestora(alias, ph)` ¿qué parte de la venta es suya? (el peso)
    · `sinGestora(alias)`          ¿la venta no es de nadie?

  `ph` es el parámetro con la lista de gestoras (una, o las de un equipo):
  `$3`, o `?` en las consultas del MCP. Lleva su propio `::int[]`.
  `alias` es el de la tabla de ventas en la consulta ('c', 'cv', 'conversions');
  vacío, la columna `id` sin calificar. Cuando lo que hay en la consulta no es la
  venta sino algo que la apunta (`sp.conversion_id`), `{ columna }` dice cuál.

  Con un equipo, SUM: una venta repartida entre dos del mismo equipo vale
  entera para el equipo.

  Si hace falta la parte de TODAS las gestoras, una fila cada una (rankings,
  «por asesora»), se une la vista (`JOIN conversion_reparto r ...`): ahí el peso
  ya viene en la fila y no hay nada que calcular. La prueba
  `tests/parteDeCadaGestora875.test.js` recorre todos los informes y comprueba
  que dan la misma cifra; un informe nuevo que lo haga a su manera falla ahí.
*/

const columnaId = (alias) => (alias ? `${alias}.id` : 'id');

/** El filtro: la venta es de alguna de las gestoras de `ph`. Sin `AND` delante. */
export function esDeLaGestora(alias, ph, { columna = null } = {}) {
  return `EXISTS (SELECT 1 FROM conversion_reparto r
                   WHERE r.conversion_id = ${columna || columnaId(alias)} AND r.vendedora_id = ANY(${ph}::int[]))`;
}

/**
 * Su parte de la venta, de 0 a 1 (una escalar que se multiplica por el importe).
 * Cuando la venta no es de la gestora vale 1, no 0: el que lo usa acompaña el
 * peso del filtro `esDeLaGestora`, que ya la deja fuera, y así una consulta que
 * olvidara el filtro no esconde dinero (se ve de más, no de menos).
 */
export function pesoDeLaGestora(alias, ph) {
  return `COALESCE((SELECT SUM(r.peso) FROM conversion_reparto r
                     WHERE r.conversion_id = ${columnaId(alias)} AND r.vendedora_id = ANY(${ph}::int[])), 1)`;
}

/** La venta no es de ninguna gestora (el «sin asignar» de los informes). */
export function sinGestora(alias) {
  return `NOT EXISTS (SELECT 1 FROM conversion_reparto r
                       WHERE r.conversion_id = ${columnaId(alias)} AND r.vendedora_id IS NOT NULL)`;
}

/**
 * Todo junto para quien construye una consulta con una lista de parámetros:
 * añade la lista de gestoras a una COPIA de `params` y devuelve el filtro, el
 * peso y la lista nueva. Sin gestoras, no filtra y el peso es 1.
 *
 * Una copia y no `params.push`: un `push` sobre la lista que comparten dos
 * consultas mandó un parámetro de más a una que no lo usaba (500 en ISEIE,
 * 22/10/2026, ver `pesoDe` en sales.service.js).
 */
export function parteDeLaGestora(gestoras, alias, params) {
  if (!gestoras || (Array.isArray(gestoras) && !gestoras.length)) {
    return { existe: '', peso: '1', params: [...params], ph: null };
  }
  const lista = [...params, gestoras];
  const ph = `$${lista.length}`;
  return { existe: esDeLaGestora(alias, ph), peso: pesoDeLaGestora(alias, ph), params: lista, ph };
}
