/*
  El NIF del cliente de una factura (CRM#1396, encargo de Carlos del 07/12).

  La misma regla que `backend/src/shared/utils/nifCliente.js` y que la función
  SQL `nif_cliente_valido` (migración 372); `nifCliente.test.ts` prueba los
  mismos casos que la prueba del servidor.

    · De relleno, nunca: solo ceros, ceros con un dígito al final («0001»), el
      mismo carácter repetido («1111»), una escalera («1234», «87654321») o un
      texto sin ningún número («PENDIENTE»).
    · En España, DNI, NIE o CIF con su letra o dígito de control (también con
      el prefijo «ES»).
    · Fuera de España, de 5 a 20 letras o números, con algún número.

  Diego (08/12): bloquear el envío y la descarga solo en las facturas NUEVAS.
*/

/** La misma fecha que en el servidor. */
export const NIF_ESTRICTO_DESDE = new Date('2026-12-09T00:00:00+01:00');

const LETRAS_DNI = 'TRWAGMYFPDXBNJZSQVHLCKE';

export const limpiarNif = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const esEspana = (pais: unknown) => /^(espa[ñn]a|spain|es)$/i.test(String(pais ?? '').trim());

function esEscalera(numeros: string) {
  if (numeros.length < 4) return false;
  const paso = Number(numeros[1]) - Number(numeros[0]);
  if (paso !== 1 && paso !== -1) return false;
  for (let i = 1; i < numeros.length; i++) {
    if (Number(numeros[i]) - Number(numeros[i - 1]) !== paso) return false;
  }
  return true;
}

export function esNifDeRelleno(v: unknown) {
  const nif = limpiarNif(v);
  if (!nif) return true;
  const numeros = nif.replace(/[^0-9]/g, '');
  if (!numeros) return true;
  if (/^0+\d?$/.test(numeros)) return true;
  if (/^(.)\1+$/.test(nif) || /^(\d)\1+$/.test(numeros)) return true;
  if (esEscalera(numeros)) return true;
  return false;
}

function esIdEspanolValido(s: string) {
  if (/^[0-9]{8}[A-Z]$/.test(s)) return LETRAS_DNI[Number(s.slice(0, 8)) % 23] === s[8];
  if (/^[XYZ][0-9]{7}[A-Z]$/.test(s)) {
    return LETRAS_DNI[Number('XYZ'.indexOf(s[0]) + s.slice(1, 8)) % 23] === s[8];
  }
  if (/^[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-Z]$/.test(s)) {
    let suma = 0;
    for (let i = 0; i < 7; i++) {
      const n = Number(s[i + 1]);
      if (i % 2 === 0) { const d = n * 2; suma += Math.floor(d / 10) + (d % 10); } else suma += n;
    }
    const control = (10 - (suma % 10)) % 10;
    return /[0-9]/.test(s[8]) ? Number(s[8]) === control : s[8] === 'JABCDEFGHI'[control];
  }
  return false;
}

/** Qué le pasa a este NIF, en una frase corta; `null` si vale. */
export function motivoNifNoValido(v: unknown, pais: unknown): string | null {
  if (!String(v ?? '').trim() || !limpiarNif(v)) return 'falta';
  if (esNifDeRelleno(v)) return 'es de relleno';
  const nif = limpiarNif(v);
  if (esEspana(pais)) {
    const sinEs = /^ES[A-Z0-9]{9}$/.test(nif) ? nif.slice(2) : nif;
    return esIdEspanolValido(sinEs) ? null : 'no es un DNI, NIE o CIF válido';
  }
  return /^[A-Z0-9]{5,20}$/.test(nif) ? null : 'no tiene forma de documento fiscal';
}

/** ¿A esta factura se le aplica la regla estricta? Solo a las creadas desde el corte. */
export function nifEstrictoPara(inv: { created_at?: string | null } | null | undefined) {
  if (!inv?.created_at) return false;
  return new Date(inv.created_at) >= NIF_ESTRICTO_DESDE;
}

/**
 * El error bajo el campo al escribir un NIF (punto 2 de la #1396). Vacío no es
 * error aquí: se puede guardar sin NIF y la factura pide «Completar datos».
 */
export function errorNifEscrito(v: unknown, pais: unknown): string | null {
  if (!String(v ?? '').trim()) return null;
  const motivo = motivoNifNoValido(v, pais);
  if (!motivo) return null;
  const t = String(v).trim();
  if (motivo === 'es de relleno') return `«${t}» es un NIF de relleno: escribe el documento real del cliente.`;
  if (motivo === 'no es un DNI, NIE o CIF válido') return `«${t}» no es un DNI, NIE o CIF válido (revisa la letra o el dígito de control).`;
  return `«${t}» no parece un documento fiscal: de 5 a 20 letras o números.`;
}
