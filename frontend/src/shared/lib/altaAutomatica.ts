/**
 * La venta (o la ficha) que creó el CRM al cobrarse una compra de la tienda, sin
 * que nadie la registrara. No tiene gestor: no la vendió nadie.
 */
export const TEXTO_ALTA_AUTOMATICA = 'Cliente automático por WordPress';

export function esAltaAutomatica(fila?: { alta_automatica?: string | null } | null): boolean {
  return fila?.alta_automatica === 'wordpress';
}

/** Lo que va donde iría el gestor. Con uno asignado después, manda el gestor. */
export function sinGestor(fila?: { alta_automatica?: string | null } | null, siNo = 'Sin asignar'): string {
  return esAltaAutomatica(fila) ? `${TEXTO_ALTA_AUTOMATICA} · Sin gestor` : siNo;
}
