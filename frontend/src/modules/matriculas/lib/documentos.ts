/**
 * Los documentos de una solicitud de admisión, en el orden de Diego: «DNI por las dos caras,
 * foto, título, firma» (#199). Los cinco siempre, hayan llegado o no. `tipo` es el de
 * la ruta del servidor (el DNI de detrás y la foto, desde la migración 212) y `campo`, el de
 * la ficha con el enlace firmado.
 */
export interface Documento { clave: string; nombre: string; tipo: string; campo: string }

export const DOCUMENTOS: Documento[] = [
  { clave: 'dni_frente', nombre: 'DNI (delante)', tipo: 'dni', campo: 'dni_doc_url' },
  { clave: 'dni_dorso', nombre: 'DNI (detrás)', tipo: 'dni_dorso', campo: 'dni_dorso_url' },
  { clave: 'foto', nombre: 'Foto', tipo: 'foto', campo: 'foto_url' },
  { clave: 'titulo', nombre: 'Título', tipo: 'titulo', campo: 'titulo_doc_url' },
  { clave: 'firma', nombre: 'Firma', tipo: 'firma', campo: 'firma_url' },
];

/** El contrato va aparte: solo lo mandan los másteres y diplomados (28/12/2026). */
export const CONTRATO: Documento = { clave: 'contrato', nombre: 'Contrato', tipo: 'contrato', campo: 'contrato_url' };

export const NOMBRE_DOC: Record<string, string> = Object.fromEntries([...DOCUMENTOS, CONTRATO].map((d) => [d.tipo, d.nombre]));

/** La firma llega con el fondo transparente (#198) y el trazo oscuro: siempre sobre papel. */
export const FONDO_FIRMA = 'bg-white';

/**
 * ¿Lleva contrato esa formación? Se sabe por el nombre, que es lo que manda la web:
 * `true` en másteres y diplomados, `false` en lo que se llama «Curso…» y `null` si el
 * nombre no lo dice (o no hay): entonces no se afirma ni una cosa ni la otra.
 */
export function llevaContrato(curso?: string | null): boolean | null {
  const n = String(curso || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\b(master|maestria|diplomado)\b/.test(n)) return true;
  if (/^\W*cursos?\b/.test(n)) return false;
  return null;
}

/**
 * Lo que falta, dicho con palabras: en el móvil no hay ratón que enseñe el nombre de cada
 * icono (CRM#1685). El contrato no cuenta: en un curso no hay nada que reclamar.
 */
export function loQueFalta(documentos?: Record<string, boolean>): string {
  const faltan = DOCUMENTOS.filter((d) => !documentos?.[d.clave]);
  if (faltan.length === 0) return 'Completos';
  if (faltan.length === DOCUMENTOS.length) return 'No ha llegado ninguno';
  if (faltan.length > 2) return `Faltan ${faltan.length} de ${DOCUMENTOS.length}`;
  if (faltan.length === 2 && faltan.every((d) => d.clave.startsWith('dni_'))) return 'Falta el DNI';
  return `Falta ${faltan.map(({ nombre }) => (nombre.startsWith('DNI') ? nombre : nombre.toLowerCase())).join(' y ')}`;
}
