import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import Dialogo from '@/shared/components/ui/Dialogo';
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
  const [tipo, setTipo] = useState<Tipo>('suspendido');
  const [datos, setDatos] = useState<CorreoAlumno | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    <Dialogo open onClose={onCerrar} ancho="2xl" titulo="El correo que recibe el alumno" ayuda={`${campus} · así le llega, con un nombre de ejemplo`} cancelar={false}>
      <div className="space-y-3" data-testid="correo-alumno">
        <div className="-mx-4 flex gap-1 border-b border-border px-4 sm:-mx-6 sm:px-6" role="tablist" aria-label="Qué correo">
          {PESTANAS.map((p) => (
            <button key={p.tipo} type="button" role="tab" aria-selected={tipo === p.tipo} onClick={() => setTipo(p.tipo)}
              className={`-mb-px h-9 border-b-2 px-2 text-sm ${tipo === p.tipo ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
              {p.texto}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          <dl className="text-xs grid grid-cols-[auto_1fr] gap-x-3 gap-y-1" data-testid="correo-cabecera">
            <dt className="text-muted-foreground">Cuándo</dt><dd>{cuando}</dd>
            <dt className="text-muted-foreground">De</dt><dd>{datos?.de || campus}</dd>
            <dt className="text-muted-foreground">Responder a</dt>
            <dd>{datos?.responderA || <span className="text-warning-soft-foreground font-medium">Sin correo de facturación</span>}</dd>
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
    </Dialogo>
  );
}
