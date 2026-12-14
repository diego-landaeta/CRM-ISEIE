import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { X, EnvelopeSimple, WarningCircle } from '@phosphor-icons/react';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import { impagosApi, errorDe, type CorreoAlumno } from '../api/impagos.api';

/*
  EL CORREO QUE RECIBE EL ALUMNO (Diego, 09/12: «un aviso de mail al estudiante
  como llegaría»). Lo pinta el servidor con el mismo `correoAlAlumno` que se manda
  de verdad, con la marca del campus y un nombre de ejemplo. Dos: el de la
  suspensión (a los días de margen sin pago ni acuerdo) y el de la reactivación.
  `correo`: el de facturación que se está escribiendo y aún no se ha guardado.
*/

type Tipo = 'suspendido' | 'reactivado';

// Los correos miden 600 px: en una pantalla más estrecha se ven enteros, a escala, en vez de cortados.
const ANCHO_CORREO = 640;
const ALTO_VISTA = 416;

interface Props {
  projectId: number;
  campus: string;
  correo?: string;
  onCerrar: () => void;
}

const PESTANAS: { tipo: Tipo; texto: string }[] = [
  { tipo: 'suspendido', texto: 'Al suspender' },
  { tipo: 'reactivado', texto: 'Al reactivar' },
];

export default function CorreoAlumnoDialog({ projectId, campus, correo, onCerrar }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const [tipo, setTipo] = useState<Tipo>('suspendido');
  const [datos, setDatos] = useState<CorreoAlumno | null>(null);
  const [error, setError] = useState<string | null>(null);
  useModalAccesible(ref, { onClose: onCerrar });
  const caja = useRef<HTMLDivElement>(null);
  const [escala, setEscala] = useState(1);
  useLayoutEffect(() => {
    const medir = () => { const w = caja.current?.clientWidth || ANCHO_CORREO; setEscala(Math.min(1, w / ANCHO_CORREO)); };
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [datos]);

  const cargar = useCallback(async () => {
    setDatos(null); setError(null);
    try {
      const r = await impagosApi.correo(projectId, tipo, correo);
      if (r?.success) setDatos(r.data as CorreoAlumno);
      else setError((r as { error?: string } | undefined)?.error || 'No se pudo cargar el correo');
    } catch (e) { setError(errorDe(e, 'No se pudo cargar el correo')); }
  }, [projectId, tipo, correo]);
  useEffect(() => { cargar(); }, [cargar]);

  const dias = datos?.diasGracia ?? 2;
  const cuando = tipo === 'suspendido'
    ? `El día que se suspende: ${dias === 1 ? 'al día siguiente' : `a los ${dias} días`} de vencer una cuota sin pago ni acuerdo. Solo con el campus en «Suspender en Moodle»; en «Solo avisos» no se manda.`
    : 'En cuanto ya no le quedan cuotas vencidas (paga o se acuerda otra fecha) y vuelve a entrar al campus.';

  return (
    <div className="fixed inset-0 !m-0 z-[80] flex items-end sm:items-center justify-center sm:p-4">
      <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={onCerrar} />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} data-testid="correo-alumno"
        className="relative bg-card sm:rounded-lg border border-border w-full max-w-2xl max-h-[92vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-border">
          <div className="min-w-0">
            <h2 id={`${id}-t`} className="text-base font-semibold flex items-center gap-2">
              <EnvelopeSimple size={18} className="text-primary" /> El correo que recibe el alumno
            </h2>
            <p className="text-xs text-muted-foreground">{campus} · así le llega, con un nombre de ejemplo</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar"
            className="p-1 rounded-md text-muted-foreground hover:bg-muted"><X size={16} /></button>
        </div>

        <div className="px-4 pt-3 flex gap-1.5" role="tablist" aria-label="Qué correo">
          {PESTANAS.map((p) => (
            <button key={p.tipo} type="button" role="tab" aria-selected={tipo === p.tipo} onClick={() => setTipo(p.tipo)}
              className={`h-8 px-3 rounded-md text-xs font-semibold border ${tipo === p.tipo ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-muted'}`}>
              {p.texto}
            </button>
          ))}
        </div>

        <div className="px-4 py-3 space-y-2 overflow-y-auto">
          <dl className="text-xs grid grid-cols-[auto_1fr] gap-x-3 gap-y-1" data-testid="correo-cabecera">
            <dt className="text-muted-foreground">Cuándo</dt><dd>{cuando}</dd>
            <dt className="text-muted-foreground">De</dt><dd>{datos?.de || campus}</dd>
            <dt className="text-muted-foreground">Responder a</dt>
            <dd>{datos?.responderA || <span className="text-warning-soft-foreground font-medium">sin correo de facturación</span>}</dd>
            <dt className="text-muted-foreground">Asunto</dt><dd className="font-semibold">{datos?.asunto || '…'}</dd>
          </dl>
          {datos?.sinCorreoFacturacion && (
            <p role="alert" className="text-xs text-warning-soft-foreground flex items-start gap-1.5">
              <WarningCircle size={14} className="shrink-0 mt-0.5" />
              Este campus no tiene correo de facturación: con él vacío, al alumno NO le llega este correo. Ponlo en el ajuste del campus.
            </p>
          )}
          {error && (
            <div role="alert" className="border border-destructive/40 bg-destructive-soft text-destructive-soft-foreground rounded-md p-2 text-sm flex flex-wrap items-center gap-2">
              <span>{error}</span>
              <button type="button" onClick={cargar} className="underline font-semibold">Reintentar</button>
            </div>
          )}
          {!datos && !error && <div className="h-80 rounded-md bg-muted/40 animate-pulse" aria-busy="true" aria-label="Cargando el correo" />}
          {datos && (
            // Sin scripts ni enlaces activos: es una vista previa.
            <div ref={caja} className="rounded-md border border-border bg-white overflow-hidden" style={{ height: ALTO_VISTA }}>
              <iframe title={`Vista previa: ${datos.asunto}`} srcDoc={datos.html} sandbox=""
                className="border-0 origin-top-left"
                style={escala < 1
                  ? { width: ANCHO_CORREO, height: ALTO_VISTA / escala, transform: `scale(${escala})` }
                  : { width: '100%', height: ALTO_VISTA }} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
