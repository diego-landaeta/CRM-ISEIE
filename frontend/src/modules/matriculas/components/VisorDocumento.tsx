import { useEffect, useRef } from 'react';
import { ArrowSquareOut, FilePdf, X } from '@phosphor-icons/react';
import { FONDO_FIRMA } from '../lib/documentos';

export interface DocumentoAbierto { nombre: string; url: string; formato: 'pdf' | 'imagen'; tipo: string }

/** Hay móviles (Chrome en Android) que no enseñan un PDF dentro de una página: sale un hueco gris. */
const sinVisorDePdf = () => (navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled === false;

/**
 * El visor de un documento de la admisión: la imagen, o el PDF en su visor. En el móvil ocupa la
 * pantalla entera (CRM#1685). «Abrir aparte» va siempre arriba, como botón; y donde el navegador
 * no sabe enseñar el PDF aquí dentro, lo dice y lo abre fuera.
 */
export default function VisorDocumento({ documento, onCerrar }: { documento: DocumentoAbierto; onCerrar: () => void }) {
  const cerrar = useRef<HTMLButtonElement>(null);
  useEffect(() => { cerrar.current?.focus(); }, []);
  const { nombre, url, formato, tipo } = documento;
  const aparte = formato === 'pdf' && sinVisorDePdf();
  return (
    <div role="dialog" aria-modal="true" aria-label={`Visor: ${nombre}`} onClick={onCerrar}
      className="absolute inset-0 z-[70] flex items-center justify-center bg-black/70 sm:p-4">
      <div onClick={(e) => e.stopPropagation()}
        className="relative flex h-full w-full flex-col overflow-hidden bg-card sm:h-[90vh] sm:max-w-4xl sm:rounded-xl">
        <div className="flex h-[52px] shrink-0 items-center gap-2 border-b border-border pl-4 pr-2">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{nombre}</p>
          {!aparte && (
            <a href={url} target="_blank" rel="noopener noreferrer"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-border px-3 text-[13px] font-semibold hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
              Abrir aparte <ArrowSquareOut size={14} aria-hidden="true" />
            </a>
          )}
          <button ref={cerrar} type="button" onClick={onCerrar} aria-label="Cerrar visor"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
            <X size={16} weight="bold" />
          </button>
        </div>
        <div className={`flex min-h-0 flex-1 items-center justify-center ${tipo === 'firma' ? FONDO_FIRMA : 'bg-muted/30'}`}>
          {aparte ? (
            <div className="flex flex-col items-center gap-3 px-6 text-center">
              <FilePdf size={40} className="text-muted-foreground" aria-hidden="true" />
              <p className="text-[13px] text-muted-foreground">Este navegador no enseña los PDF aquí dentro.</p>
              <a href={url} target="_blank" rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                Abrir aparte <ArrowSquareOut size={14} aria-hidden="true" />
              </a>
            </div>
          ) : formato === 'pdf' ? (
            // A lo ancho y sin la columna de miniaturas, que se comía un tercio del visor.
            <iframe src={`${url}#view=FitH&navpanes=0`} title={nombre} className="h-full w-full" />
          ) : (
            <img src={url} alt={nombre} className="max-h-full max-w-full object-contain" />
          )}
        </div>
      </div>
    </div>
  );
}
