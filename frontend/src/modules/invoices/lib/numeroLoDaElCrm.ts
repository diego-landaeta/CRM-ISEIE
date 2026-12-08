/*
  CRM-ISEIE#1062 (gemela CRM#1451, Diego 07/12/2026): el número de factura lo da
  el CRM y el Excel lo copia. Antes el aviso decía lo contrario («comprueba el
  Excel primero; si no coinciden, manda la hoja»), y con dos sitios repartiendo
  números el mismo número acababa en dos cobros.

  Una sola frase para todas las pantallas donde se pone el número a mano.
*/
export const NUMERO_LO_DA_EL_CRM =
  'El número lo da el CRM y en el Excel se apunta tal cual. Puedes dejar el siguiente o rellenar un hueco anterior, sin saltarte ninguno. Una factura emitida no se renumera: se anula (abono) y se emite otra.';

/** Lo que devuelve `/invoices/siguiente-numero` y hace falta para mirar los huecos. */
export type SerieConHuecos = { ano: number; huecos?: number[] | null };

const codigo = (ano: number, n: number) => `${ano}/${String(n).padStart(4, '0')}`;

/*
  CRM-ISEIE#1065 (gemela CRM#1454, Diego 07/12/2026): si el número que se va a
  poner deja atrás un número que falta en la serie, se dice ANTES de emitir. Una
  emitida no se renumera. Rellenar el hueco (poner justo ese número) no avisa.
*/
export function avisoHuecoAntes(serie: SerieConHuecos | null | undefined, numero: string | number | null | undefined): string | null {
  const n = Number(numero);
  if (!serie || !Number.isFinite(n) || n <= 0) return null;
  const antes = (serie.huecos || []).filter((h) => h < n);
  if (!antes.length || (serie.huecos || []).includes(n)) return null;
  const primero = antes[0];
  const lista = antes.length === 1 ? `falta la ${codigo(serie.ano, primero)}` : `faltan ${antes.length} números (el primero, ${codigo(serie.ano, primero)})`;
  return `En la serie ${lista}: con la ${codigo(serie.ano, n)}, esta factura queda después del hueco. Si este cobro es el de la ${codigo(serie.ano, primero)}, pon ${primero}.`;
}

/** El número que falta que se propone poner (el primero por detrás), o null. */
export function huecoQueRellenar(serie: SerieConHuecos | null | undefined, numero: string | number | null | undefined): number | null {
  if (!avisoHuecoAntes(serie, numero)) return null;
  return (serie?.huecos || []).filter((h) => h < Number(numero))[0] ?? null;
}
