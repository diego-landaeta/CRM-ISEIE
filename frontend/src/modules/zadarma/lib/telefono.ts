/* Pedir el teléfono del CRM desde cualquier pantalla. Lo pinta `TelefonoZadarma`, montado una vez en AppLayout. */

export const EVENTO_TELEFONO = 'crm:telefono';

export interface PeticionDeLlamada {
  projectId: number;
  /** De una ficha: se llama a su teléfono. */
  leadId?: number;
  /** Escrito a mano, con el prefijo del país. */
  numero?: string;
  nombre?: string | null;
}

/** Abre el teléfono; con una petición, además llama. */
export function abrirTelefono(peticion: PeticionDeLlamada | null = null): void {
  window.dispatchEvent(new CustomEvent(EVENTO_TELEFONO, { detail: peticion }));
}
