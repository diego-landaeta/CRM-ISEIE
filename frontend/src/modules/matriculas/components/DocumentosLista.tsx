import { CheckCircle } from '@phosphor-icons/react';
import { CONTRATO, DOCUMENTOS, loQueFalta } from '../lib/documentos';

/**
 * Los documentos en el listado, dichos con palabras: si están completos o qué falta y, debajo, si
 * trae el contrato. Antes era un icono por documento: los dos del DNI eran iguales y su nombre solo
 * salía al pasar el ratón, que en el móvil no existe (CRM#1685). El detalle de cada uno, en la ficha.
 */
export default function DocumentosLista({ documentos }: { documentos?: Record<string, boolean> }) {
  const texto = loQueFalta(documentos);
  const detalle = DOCUMENTOS.map(({ clave, nombre }) => `${nombre}: ${documentos?.[clave] ? 'recibido' : 'falta'}`).join('\n');
  return (
    <div data-documentos title={detalle} className="text-xs">
      <p className="flex items-center gap-1 whitespace-nowrap">
        {texto === 'Completos' && <CheckCircle size={14} weight="fill" className="shrink-0 text-success" aria-hidden="true" />}
        {texto}
      </p>
      {/* El contrato solo lo mandan los másteres y diplomados: si no ha llegado no se dice nada. Un
          «falta» en todos los cursos diría que hay algo que reclamar (28/12/2026). */}
      {documentos?.[CONTRATO.clave] && <p className="text-muted-foreground">Con contrato</p>}
    </div>
  );
}
