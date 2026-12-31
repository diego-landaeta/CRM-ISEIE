import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { CircleNotch, PaperPlaneRight, CheckCircle, WarningCircle, Info, CaretDown } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda M).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { Button } from '@/shared/components/ui/button';
import Chip from '@/shared/components/ui/Chip';
import { useProjectContext } from '@/contexts/ProjectContext';
import { preguntar, FalloIA, type RespuestaIA, type Desglose } from '../api/preguntar.api';
import { Fila, Tabla, Td, Th } from '@/shared/components/ui/Tabla';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';

const MAX = 500;
const MIN = 3;
const EJEMPLOS = [
  '¿Cuánto se cobró el mes pasado?',
  '¿Cómo van las ventas por asesora este trimestre?',
  'Compara los prospectos de este mes con el anterior',
];
/** Filas que se enseñan por consulta en el desglose; el servidor manda más. */
const FILAS_VISIBLES = 20;

type Estado =
  | { tipo: 'reposo' }
  | { tipo: 'cargando' }
  | { tipo: 'error'; mensaje: string; codigo: string }
  | { tipo: 'listo'; r: RespuestaIA; pregunta: string };

const NOMBRE_DE_LA_CONSULTA: Record<string, string> = {
  resumen_general: 'Resumen del periodo',
  resumen_mensual: 'Mes a mes',
  ventas_por_asesora: 'Ventas por asesora',
  campana_que_rinde: 'Rendimiento de las campañas',
};

function Valor({ v }: { v: unknown }) {
  if (v === null || v === undefined) return <span className="text-muted-foreground">—</span>;
  if (typeof v === 'object') return <span className="text-muted-foreground">{JSON.stringify(v)}</span>;
  return <>{String(v)}</>;
}

/** Una consulta con lo que devolvió la base, para poder comprobar la respuesta a mano. */
function BloqueDelDesglose({ d }: { d: Desglose }) {
  const filas = Array.isArray(d.datos) ? (d.datos as Record<string, unknown>[]) : null;
  const columnas = filas && filas.length && typeof filas[0] === 'object' ? Object.keys(filas[0]) : [];
  const usados = Object.entries(d.parametros).filter(([, v]) => v !== undefined);

  return (
    <details className="group border-t border-border/60 bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-sm font-medium hover:bg-muted/40 lg:px-6">
        <span>{NOMBRE_DE_LA_CONSULTA[d.consulta] || d.consulta}</span>
        <CaretDown size={14} className="text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-2 border-t border-border/60 px-4 py-2.5 lg:px-6">
        <p className="text-xs text-muted-foreground">
          Con estos parámetros:{' '}
          {usados.length
            ? usados.map(([k, v]) => `${k} = ${Array.isArray(v) ? v.join(', ') : String(v)}`).join(' · ')
            : 'ninguno'}
        </p>
        {filas && columnas.length ? (
          <div className="overflow-x-auto">
            <Tabla envolver={false}>
              <thead>
                <tr>
                  {columnas.map((c) => <Th key={c}>{c}</Th>)}
                </tr>
              </thead>
              <tbody>
                {filas.slice(0, FILAS_VISIBLES).map((f, i) => (
                  <Fila key={i}>
                    {columnas.map((c) => <Td key={c} className="max-w-[20rem] truncate" title={f[c] == null ? undefined : typeof f[c] === 'object' ? JSON.stringify(f[c]) : String(f[c])}><Valor v={f[c]} /></Td>)}
                  </Fila>
                ))}
              </tbody>
            </Tabla>
            {filas.length > FILAS_VISIBLES && (
              <p className="mt-1 text-xs text-muted-foreground">
                Se enseñan {FILAS_VISIBLES} de {filas.length} filas.
              </p>
            )}
          </div>
        ) : (
          <pre className="max-h-64 overflow-auto rounded-[7px] bg-muted p-2 text-xs">{JSON.stringify(d.datos, null, 2)}</pre>
        )}
      </div>
    </details>
  );
}

function Respuesta({ r }: { r: RespuestaIA }) {
  return (
    <div aria-live="polite">
      {r.sinDatos ? (
        <div className="flex gap-2.5 px-4 pb-3 text-sm lg:px-6">
          <Info size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="whitespace-pre-line">{r.respuesta}</p>
        </div>
      ) : (
        <div className="px-4 pb-3 lg:px-6">
          <p className="whitespace-pre-line text-sm leading-relaxed">{r.respuesta}</p>
        </div>
      )}

      {!r.sinDatos && r.verificada && (
        <p className="flex items-center gap-1.5 px-4 pb-3 text-xs text-success lg:px-6">
          <CheckCircle size={14} weight="fill" aria-hidden="true" />
          Cada cifra de la respuesta sale de los datos de abajo.
        </p>
      )}

      {!r.sinDatos && !r.verificada && r.cifrasSinComprobar.length > 0 && (
        <div className="flex gap-2.5 border-t border-border/60 bg-warning-soft px-4 py-2.5 text-sm text-warning-soft-foreground lg:px-6" role="alert">
          <WarningCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            Estas cifras no salen directamente de los datos:{' '}
            <strong>{r.cifrasSinComprobar.join(', ')}</strong>. Pueden ser una suma o un porcentaje calculado;
            compruébalas con el desglose antes de usarlas.
          </p>
        </div>
      )}

      {r.gasto?.cerca && (
        <p className="px-4 py-2 text-xs text-warning lg:px-6">
          Llevas el {r.gasto.porcentaje} % del tope de gasto en IA de este mes
          {r.gasto.queda !== null ? ` (quedan ${r.gasto.queda} USD)` : ''}.
        </p>
      )}

      {r.desglose.length > 0 && (
        <div className="border-t border-border" data-recorrido="preguntar-desglose">
          <h3 className="px-4 pb-1.5 pt-4 text-sm font-semibold lg:px-6">De dónde sale</h3>
          {r.desglose.map((d, i) => <BloqueDelDesglose key={`${d.consulta}-${i}`} d={d} />)}
        </div>
      )}
    </div>
  );
}

export default function PreguntarPage() {
  const { activeProject, activeIssuerId } = useProjectContext() as {
    activeProject: { id: number; nombre?: string } | null;
    activeIssuerId: number | null;
  };
  const [pregunta, setPregunta] = useState('');
  const [estado, setEstado] = useState<Estado>({ tipo: 'reposo' });

  const proyecto = activeProject && activeProject.id > 0 ? activeProject : null;
  const ambito = activeIssuerId ? 'la empresa elegida (todos sus campus)'
    : proyecto ? (proyecto.nombre || 'el proyecto elegido')
      : 'todos tus campus';

  const texto = pregunta.trim();
  const puede = texto.length >= MIN && texto.length <= MAX && estado.tipo !== 'cargando';

  async function enviar(e?: FormEvent) {
    e?.preventDefault();
    if (!puede) return;
    setEstado({ tipo: 'cargando' });
    try {
      const r = await preguntar(texto, { projectId: proyecto?.id ?? null, issuerId: activeIssuerId });
      setEstado({ tipo: 'listo', r, pregunta: texto });
    } catch (err) {
      const f = err as FalloIA;
      setEstado({ tipo: 'error', mensaje: f.message, codigo: String(f.codigo) });
    }
  }

  function alTeclear(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void enviar(); }
  }

  // Rediseño #1441: de borde a borde, sin tarjetas. La pregunta en su franja, los
  // ejemplos con Chip y la respuesta como sección con su desglose en filas.
  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Pregunta a tus datos"
        subtitle={`Se contesta con los datos de ${ambito}. Cada respuesta enseña de dónde sale.`}
        actions={<VerRecorrido id="preguntar" />}
      />

      <form onSubmit={enviar} className="space-y-2 border-b border-border bg-card px-4 py-3 lg:px-6">
        <label htmlFor="pregunta-ia" className="sr-only">Tu pregunta</label>
        <textarea
          id="pregunta-ia"
          data-recorrido="preguntar-caja"
          value={pregunta}
          onChange={(e) => setPregunta(e.target.value)}
          onKeyDown={alTeclear}
          maxLength={MAX}
          rows={3}
          placeholder="Por ejemplo: ¿cuánto se cobró en julio?"
          className={cn(inputClass, 'h-auto py-2 placeholder:text-tenue')}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" data-recorrido="preguntar-ejemplos">
            {EJEMPLOS.map((ej) => (
              <Chip key={ej} onClick={() => setPregunta(ej)}>
                {ej}
              </Chip>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-tenue tabular-nums">{pregunta.length}/{MAX}</span>
            <Button type="submit" disabled={!puede}>
              {estado.tipo === 'cargando'
                ? <><CircleNotch size={14} className="animate-spin" aria-hidden="true" /> Consultando…</>
                : <><PaperPlaneRight size={14} weight="bold" aria-hidden="true" /> Preguntar</>}
            </Button>
          </div>
        </div>
      </form>

      {estado.tipo === 'error' && (
        <div className="flex gap-2.5 border-b border-border bg-destructive-soft px-4 py-2.5 text-sm text-destructive-soft-foreground lg:px-6" role="alert">
          <WarningCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>{estado.mensaje}</p>
        </div>
      )}

      {estado.tipo === 'listo' && (
        <Seccion titulo={<span className="text-muted-foreground">«{estado.pregunta}»</span>} sinRelleno data-recorrido="preguntar-respuesta">
          <Respuesta r={estado.r} />
        </Seccion>
      )}
    </Pantalla>
  );
}
