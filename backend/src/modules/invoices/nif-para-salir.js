import { AppError } from '../../shared/utils/AppError.js';
import { motivoNifNoValido, nifEstrictoPara } from '../../shared/utils/nifCliente.js';

/*
  SIN DNI SE TRABAJA; SIN DNI NO SALE (Diego, 09/12/2026).

  Las gestoras estaban paradas: «No nos permite hacer facturas sin el DNI; tengo
  un pago que no he logrado cargar porque no ha hecho la solicitud de admisión.
  Si queremos cambiar una factura también pide el DNI».

  Desde hoy el DNI/NIF del cliente no bloquea el trabajo: se registra el cobro,
  se convierte la venta, se emite la factura (con su número y su fecha), se
  edita y se le cambian las fechas. Lo único que bloquea es que la factura
  SALGA hacia el cliente: descargar el PDF definitivo o enviarla (correo,
  WhatsApp o el envío automático). Ahí, 409 FALTAN_DATOS_FISCALES y «Completar
  datos».

  Qué cuenta como «sin DNI»: vacío o «—» en cualquier factura y, en las nuevas
  (desde el corte de la CRM#1396), además uno de relleno o que no vale.
*/

export const FALTAN_DATOS_FISCALES = 'FALTAN_DATOS_FISCALES';
export const AVISO_FALTAN_DATOS_FISCALES = 'Faltan los datos fiscales del cliente (DNI/NIF): complétalos para descargarla o enviarla.';

const vacio = (v) => !v || String(v).trim() === '' || String(v).trim() === '—';

/** ¿Le falta a esta factura el DNI/NIF del cliente para poder salir? */
export function faltaNifCliente(inv, { estricto = nifEstrictoPara(inv) } = {}) {
  if (!inv) return false;
  if (vacio(inv.cliente_nif)) return true;
  return !!estricto && motivoNifNoValido(inv.cliente_nif, inv.cliente_pais) !== null;
}

/** Una factura que no es borrador ni proforma, ¿puede salir hacia el cliente? */
export function exigirNifParaSalir(inv) {
  if (!inv || inv.tipo === 'proforma' || inv.estado === 'borrador') return;
  if (!faltaNifCliente(inv)) return;
  throw new AppError(`${inv.codigo ? `Factura ${inv.codigo}: ` : ''}${AVISO_FALTAN_DATOS_FISCALES}`,
    409, FALTAN_DATOS_FISCALES, { id: inv.id, codigo: inv.codigo || null });
}
