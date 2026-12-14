/*
  El NIF del cliente de una factura (CRM#1396, encargo de Carlos del 07/12).

  Revisando las facturas de CEDIA salieron muchas con «0000», «00000000» o «—»
  como NIF: unas pedían «Completar datos» y otras no, y ofrecían «Enviar
  factura». Una sola regla, la misma en el servidor y en el frontal
  (`frontend/src/shared/lib/nifCliente.ts`), y en SQL para el filtro de
  Facturas (`nif_cliente_valido`, migración 372):

    · De relleno, nunca: solo ceros, ceros con un dígito al final («0001»), el
      mismo carácter repetido («1111»), una escalera («1234», «87654321»),
      guiones o un texto sin ningún número («PENDIENTE»).
    · En España, DNI, NIE o CIF con su letra o dígito de control (también con
      el prefijo «ES» del NIF intracomunitario).
    · Fuera de España, el documento de su país: de 5 a 20 letras o números,
      con algún número.

  Diego (08/12): bloquear el envío y la descarga solo en las facturas NUEVAS,
  no en las ya emitidas. Por eso `NIF_ESTRICTO_DESDE`: una factura creada antes
  se mira como hasta ahora (solo que no esté vacío).
*/
import { isValidSpanishTaxId } from './spanishTaxId.js';
import { AppError } from './AppError.js';

/**
 * Desde cuándo una factura nueva exige un NIF de verdad para enviarse o
 * descargarse. `NIF_ESTRICTO_DESDE` en el entorno solo para las pruebas (y
 * para adelantarlo si hiciera falta): el frontal lleva la misma fecha.
 */
export const NIF_ESTRICTO_DESDE = new Date(process.env.NIF_ESTRICTO_DESDE || '2026-12-09T00:00:00+01:00');

/** «12.345.678-z » → «12345678Z». */
export const limpiarNif = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const esEspana = (pais) => /^(espa[ñn]a|spain|es)$/i.test(String(pais ?? '').trim());

/** ¿Es una escalera de 4 o más cifras seguidas, subiendo o bajando («1234», «9876»)? */
function esEscalera(numeros) {
  if (numeros.length < 4) return false;
  const paso = Number(numeros[1]) - Number(numeros[0]);
  if (paso !== 1 && paso !== -1) return false;
  for (let i = 1; i < numeros.length; i++) {
    if (Number(numeros[i]) - Number(numeros[i - 1]) !== paso) return false;
  }
  return true;
}

/**
 * ¿Es un valor de relleno? Se mira la parte numérica (la letra de un DNI no
 * cuenta: «00000000T» es de relleno aunque su letra cuadre).
 */
export function esNifDeRelleno(v) {
  const nif = limpiarNif(v);
  if (!nif) return true;
  const numeros = nif.replace(/[^0-9]/g, '');
  if (!numeros) return true;                       // «PENDIENTE», «NOTIENE», «—»
  if (/^0+\d?$/.test(numeros)) return true;        // 0, 0000, 0001, 00000002
  if (/^(.)\1+$/.test(nif) || /^(\d)\1+$/.test(numeros)) return true; // 1111, AAAA, 11111111H
  if (esEscalera(numeros)) return true;            // 1234, 12345678Z, 87654321
  return false;
}

/**
 * Qué le pasa a este NIF, en una frase corta; `null` si vale.
 * `pais`: el del cliente de la factura (decide si se comprueba como español).
 */
export function motivoNifNoValido(v, pais) {
  if (!String(v ?? '').trim() || !limpiarNif(v)) return 'falta';
  if (esNifDeRelleno(v)) return 'es de relleno';
  const nif = limpiarNif(v);
  if (esEspana(pais)) {
    const sinEs = /^ES[A-Z0-9]{9}$/.test(nif) ? nif.slice(2) : nif;
    return isValidSpanishTaxId(sinEs) ? null : 'no es un DNI, NIE o CIF válido';
  }
  return /^[A-Z0-9]{5,20}$/.test(nif) ? null : 'no tiene forma de documento fiscal';
}

/**
 * ¿A esta factura se le aplica la regla estricta? Solo a las creadas desde el
 * corte. Sin fecha, no: mejor no bloquear una vieja que llegue de una consulta
 * sin esa columna (al emitir, quien llama pide la estricta a propósito).
 */
export function nifEstrictoPara(inv) {
  if (!inv?.created_at) return false;
  return new Date(inv.created_at) >= NIF_ESTRICTO_DESDE;
}

/**
 * El error que da un NIF ESCRITO en un formulario (punto 2 de la #1396: «el
 * campo da error y no deja guardar»). Vacío no es error aquí: se puede guardar
 * sin NIF, y entonces la factura pide «Completar datos» y no se envía.
 */
export function errorNifEscrito(v, pais) {
  if (!String(v ?? '').trim()) return null;
  const motivo = motivoNifNoValido(v, pais);
  if (!motivo) return null;
  if (motivo === 'es de relleno') return `«${String(v).trim()}» es un NIF de relleno: escribe el documento real del cliente.`;
  if (motivo === 'no es un DNI, NIE o CIF válido') return `«${String(v).trim()}» no es un DNI, NIE o CIF válido (revisa la letra o el dígito de control).`;
  return `«${String(v).trim()}» no parece un documento fiscal: de 5 a 20 letras o números.`;
}

/*
  Un NIF de relleno o mal escrito no se guarda (punto 2). Solo si CAMBIA:
  corregir el concepto de una factura vieja con «0000» no obliga a arreglar su
  NIF en ese momento (Diego, 08/12: lo estricto, para las nuevas).
*/
export function exigirNifEscrito(nuevo, anterior, pais) {
  if (nuevo === undefined || nuevo === null) return;
  if (anterior !== undefined && limpiarNif(nuevo) === limpiarNif(anterior)) return;
  const error = errorNifEscrito(nuevo, pais);
  if (error) throw new AppError(error, 400, 'NIF_NO_VALIDO');
}
