import { useState, type ReactNode } from 'react';
import { FilePdf, FileText, Upload } from '@phosphor-icons/react';
import { CONTRATO, DOCUMENTOS, FONDO_FIRMA, llevaContrato, type Documento } from '../lib/documentos';

interface Props {
  curso?: string | null;
  /** El enlace del documento, dentro del CRM; vacío si no ha llegado. */
  enlace: (campo: string) => string | undefined;
  formatos?: Record<string, 'pdf' | 'imagen'>;
  /** Los que no se pudieron abrir. */
  fallidos: Record<string, boolean>;
  subiendo: string | null;
  onVer: (nombre: string, tipo: string, campo: string) => void;
  onFallo: (tipo: string) => void;
  onReintentar: (tipo: string) => void;
  onSubir: (tipo: string, archivo?: File) => void;
}

/** «el DNI (delante)», «la foto»… para los avisos. */
const conArticulo = (nombre: string) => `${/^(Foto|Firma)/.test(nombre) ? 'la' : 'el'} ${/^DNI/.test(nombre) ? nombre : nombre.toLowerCase()}`;

const RETRATO = 'flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md';

/**
 * Los documentos de la ficha (CRM#1685): una fila por documento, y toda la fila lo abre, que es lo
 * que se hace casi siempre. Para cambiar alguno, «Reemplazar», una sola vez arriba: repetido en
 * cada fila pesaba más que verlos. El contrato va el primero y destacado cuando lo hay; en un
 * curso, que no lleva, se dice al final sin pedirlo.
 */
export default function DocumentosFicha({ curso, enlace, formatos, fallidos, subiendo, onVer, onFallo, onReintentar, onSubir }: Props) {
  const [cambiando, setCambiando] = useState(false);
  const hayAlguno = [...DOCUMENTOS, CONTRATO].some((d) => enlace(d.campo));

  const subir = ({ nombre, tipo }: Documento, texto: ReactNode, clase: string) => (
    <label className={`relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md text-xs font-semibold focus-within:ring-2 focus-within:ring-primary/40 ${clase}`}>
      <input type="file" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" accept="image/*,application/pdf" aria-label={`Subir ${nombre}`}
        onChange={(e) => {
          onSubir(tipo, e.target.files?.[0]);
          // Vacía la casilla: si no, volver a elegir el mismo archivo (tras un error) no hacía nada.
          e.target.value = '';
        }} />
      {subiendo === tipo ? 'Subiendo…' : texto}
    </label>
  );
  const reemplazar = (d: Documento) => subir(d, <><Upload size={14} aria-hidden="true" /> Subir otro</>, 'h-9 border border-border bg-card px-3 hover:bg-muted');
  const primeraVez = (d: Documento) => subir(d, <><Upload size={14} aria-hidden="true" /> Subir</>, 'h-9 border border-border px-3 hover:bg-muted');

  const fila = (d: Documento) => {
    const { clave, nombre, tipo, campo } = d;
    const url = enlace(campo);
    if (url && fallidos[tipo]) {
      return (
        <li key={clave} className="flex flex-wrap items-center gap-x-1 gap-y-1.5 py-2.5">
          <p className="min-w-0 basis-full text-xs text-destructive">No se pudo abrir {conArticulo(nombre)}. Vuelve a intentarlo; si sigue, súbelo de nuevo.</p>
          <button type="button" onClick={() => onReintentar(tipo)}
            className="h-9 rounded-md border border-border px-3 text-xs font-semibold hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
            Reintentar
          </button>
          {reemplazar(d)}
        </li>
      );
    }
    if (url) {
      return (
        <li key={clave} className="flex items-center gap-1 py-1">
          <button type="button" onClick={() => onVer(nombre, tipo, campo)} aria-label={`Ver ${nombre}`}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 pr-2 text-left hover:bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
            <span data-miniatura={tipo} className={`${RETRATO} ${tipo === 'firma' ? FONDO_FIRMA : 'bg-muted'}`}>
              {formatos?.[tipo] === 'pdf'
                ? <FilePdf size={22} className="text-muted-foreground" aria-hidden="true" />
                : <img src={url} alt={nombre} onError={() => onFallo(tipo)}
                  className={`h-full w-full ${tipo === 'firma' ? 'object-contain p-1' : 'object-cover'}`} />}
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{nombre}</span>
            {!cambiando && <span className="text-xs font-semibold text-primary" aria-hidden="true">Ver</span>}
          </button>
          {cambiando && reemplazar(d)}
        </li>
      );
    }
    return (
      <li key={clave} className="flex items-center gap-3 py-2">
        <span className={`${RETRATO} border border-dashed border-border`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{nombre}</span>
          <span className="block text-xs text-muted-foreground">Falta</span>
        </span>
        {primeraVez(d)}
      </li>
    );
  };

  const contrato = enlace(CONTRATO.campo);
  const lleva = llevaContrato(curso);
  const huecoDelContrato = (texto: string) => (
    <div className="flex items-center gap-3 py-2">
      <p className="min-w-0 flex-1 text-xs text-muted-foreground">{texto}</p>
      {/* Se puede subir igual, por si alguna vez hace falta; pero sin que parezca que se pide. */}
      {(cambiando || !hayAlguno) && primeraVez(CONTRATO)}
    </div>
  );

  return (
    <>
      <div className="mb-1 flex h-8 items-center justify-between">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Documentos</h3>
        {hayAlguno && (
          <button type="button" onClick={() => setCambiando((c) => !c)}
            className="-mr-2 h-8 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
            {cambiando ? 'Listo' : 'Reemplazar'}
          </button>
        )}
      </div>
      {contrato && !fallidos.contrato && (
        <div className="mb-1 flex items-center gap-3 rounded-lg bg-primary/5 p-3 ring-1 ring-inset ring-primary/25">
          <FileText size={24} weight="fill" className="shrink-0 text-primary" aria-hidden="true" />
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">Contrato</p>
          {cambiando && reemplazar(CONTRATO)}
          <button type="button" onClick={() => onVer(CONTRATO.nombre, CONTRATO.tipo, CONTRATO.campo)} aria-label="Ver Contrato"
            className="h-9 shrink-0 rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
            Ver contrato
          </button>
        </div>
      )}
      <ul className="divide-y divide-border">
        {((contrato && fallidos.contrato) || (!contrato && lleva)) && fila(CONTRATO)}
        {DOCUMENTOS.map(fila)}
      </ul>
      {!contrato && lleva === false && huecoDelContrato('Los cursos no llevan contrato.')}
      {!contrato && lleva === null && huecoDelContrato('El contrato solo lo llevan los másteres y diplomados.')}
    </>
  );
}
