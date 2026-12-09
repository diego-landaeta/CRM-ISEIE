/*
  LO QUE LE PASA A UNA CUOTA YA COBRADA (CRM#1438).

  El cobro de Stripe que la saldó se devolvió o se disputó. La cuota sigue
  «cobrada» (lo cobrado fue cobrado), pero se ve al lado, con su nota: qué hacer
  con ella —pedir el pago otra vez, dar de baja…— lo decide una persona.
*/

export type Incidencia = 'devuelta' | 'devuelta_parcial' | 'en_disputa' | 'disputa_perdida' | 'disputa_ganada';

export const INCIDENCIA: Record<Incidencia, { texto: string; tono: 'bad' | 'warn' | 'ok' }> = {
  devuelta: { texto: 'Devuelta', tono: 'bad' },
  devuelta_parcial: { texto: 'Devuelta en parte', tono: 'warn' },
  en_disputa: { texto: 'En disputa', tono: 'warn' },
  disputa_perdida: { texto: 'Disputa perdida', tono: 'bad' },
  disputa_ganada: { texto: 'Disputa ganada', tono: 'ok' },
};

/** La etiqueta y el tono de la incidencia, o null si no hay (o no se conoce). */
export function incidenciaDe(valor: string | null | undefined) {
  return valor && valor in INCIDENCIA ? INCIDENCIA[valor as Incidencia] : null;
}
