// DNI con su letra bien puesta y que no es de relleno (CRM#1396): desde que
// «Nueva factura» y los datos fiscales rechazan «12345678Z» o «00000000T», las
// pruebas que emiten facturas necesitan uno de verdad. Cada llamada da uno nuevo.
import { esNifDeRelleno } from '../../src/shared/utils/nifCliente.js';

const LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';

export function dniDe(numero) {
  const n = String(Math.abs(Math.trunc(numero)) % 1e8).padStart(8, '0');
  return n + LETRAS[Number(n) % 23];
}

let siguiente = 10_000_000 + Math.floor(Math.random() * 80_000_000);
export function dniValido() {
  let d;
  do { siguiente = 10_000_000 + ((siguiente - 10_000_000 + 7919) % 89_999_999); d = dniDe(siguiente); } while (esNifDeRelleno(d));
  return d;
}
