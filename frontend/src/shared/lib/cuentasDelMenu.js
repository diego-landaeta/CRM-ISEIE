import { useSyncExternalStore } from 'react';

/*
  LAS CUENTAS DEL MENÚ (rediseño #1441): lo que queda en Hoy y los chats de
  WhatsApp sin leer.

  Las calcula quien ya tiene el dato —la cola de Hoy al cargarse, el menú lateral
  al contar los chats— y las publica aquí; el menú y la barra de abajo del móvil
  las leen. Así el mismo número sale igual en los dos sitios y no se le pide dos
  veces al servidor.
*/

const valores = new Map();
const oyentes = new Set();

/** Publica una cuenta («hoy», «whatsapp»). `null` la borra. */
export function publicarCuenta(clave, n) {
  const valor = Number.isFinite(n) ? Math.max(0, n) : null;
  if (valores.get(clave) === valor) return;
  if (valor === null) valores.delete(clave);
  else valores.set(clave, valor);
  for (const o of oyentes) o();
}

/**
 * Borra cuentas (todas, sin claves). Al cerrar sesión, todas: quien entra después en
 * ese navegador no ve las de la persona anterior. Al cambiar de campus o de empresa,
 * la de Hoy, que es de ese ámbito: la vuelve a dar la cola al cargarse.
 */
export function borrarCuentas(claves = null) {
  const lista = claves || [...valores.keys()];
  if (!lista.some((c) => valores.has(c))) return;
  for (const c of lista) valores.delete(c);
  for (const o of oyentes) o();
}

/** La última cuenta publicada, o `undefined` si nadie la ha dado todavía. */
export function cuentaPublicada(clave) {
  return valores.get(clave);
}

function suscribir(oyente) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

/** La cuenta, y que se repinte cuando cambie. */
export function useCuentaDelMenu(clave) {
  return useSyncExternalStore(suscribir, () => valores.get(clave), () => undefined);
}
