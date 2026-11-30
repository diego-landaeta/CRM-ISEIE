/**
 * Productos que vienen de otra web del catálogo con su país (migración 355):
 * ie.iseie.com → IE, fr.iseie.com → FR. Llevan `pais_catalogo`, y en los
 * listados en español se enseñan con su etiqueta para no mezclarse sin avisar.
 */

/** «IE» de un producto importado de ie.iseie.com; cadena vacía si es del catálogo general. */
export function etiquetaCatalogo(pais?: string | null): string {
  const c = String(pais || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : '';
}

/** «Diploma in Dermocosmetics · IE»; sin país, el nombre tal cual. */
export function nombreConCatalogo(nombre: string, pais?: string | null): string {
  const e = etiquetaCatalogo(pais);
  return e ? `${nombre} · ${e}` : nombre;
}

/** Valor del filtro para «solo los del catálogo general». */
export const CATALOGO_GENERAL = 'general';

/** ¿Pasa el producto el filtro de web? '' = todos; 'general' = sin país; 'IE' = ese país. */
export function pasaFiltroCatalogo(pais: string | null | undefined, filtro: string): boolean {
  if (!filtro) return true;
  const e = etiquetaCatalogo(pais);
  return filtro === CATALOGO_GENERAL ? !e : e === filtro;
}
