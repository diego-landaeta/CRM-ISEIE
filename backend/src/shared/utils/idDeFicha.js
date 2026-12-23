/**
 * El número de ficha escrito en un buscador (Diego, 22/12): «1234» o «#1234».
 * Es el `leads.id`, el que sale en la dirección de la ficha (/clientes/1234).
 * Devuelve el entero, o null si lo escrito no es solo un número. Como es un
 * entero ya validado, se puede poner tal cual dentro del SQL.
 */
export function idDeFicha(texto) {
  const m = /^#?\s*(\d{1,10})$/.exec(String(texto ?? '').trim());
  if (!m) return null;
  const id = Number(m[1]);
  // Más allá del INTEGER de Postgres es un teléfono, no una ficha.
  return id >= 1 && id <= 2147483647 ? id : null;
}
