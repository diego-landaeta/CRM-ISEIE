import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Warning, Sun, CalendarBlank, CalendarCheck } from '@phosphor-icons/react';
import { traerResumen, traerCola, type ResumenCola, type PasoEnCola } from '@/modules/proceso/api/agenda.api';
import { cn } from '@/shared/lib/utils';
import Iniciales from '@/shared/components/ui/Iniciales';

/**
 * «Para hoy / para mañana» (#130, parte 2).
 *
 * Diego: «añadir el para hoy, el para mañana y así, según sus notificaciones y
 * todo lo que guarden». El ticket avisa de que no es una lista mas: es QUE HAY
 * QUE HACER, y es lo que convierte el dashboard en la primera pantalla que se
 * abre por la mañana.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * NO CUENTA NADA: se lo pregunta a la cola
 *
 * Los cuatro numeros salen de `GET /api/proceso/cola/resumen`, que dejo hecho
 * Diego el 08/09 y que YA recorta por rol —una gestora recibe lo suyo, quien
 * manda recibe todo o el de una con `?gestoraId=`—. Contar aqui por mi cuenta
 * seria una segunda contabilidad de la misma cola: el dia que discrepen, el
 * dashboard y la cola dirian numeros distintos de lo mismo.
 *
 * CADA NUMERO ES UN ENLACE, Y ESO ES LA MITAD DEL TRABAJO
 *
 * El #132 lo dejo escrito: «un aviso que dice "mañana tienes 12" y te deja
 * buscandolos no sirve de nada». Por eso el tramo de la cola vive ahora en la
 * direccion, y estos enlaces dejan la lista ya puesta en el tramo que se pulsa.
 */

type Tramo = {
  /** Lo que viaja en la direccion: `?tramo=hoy`. */
  clave: 'atrasados' | 'hoy' | 'manana' | 'semana';
  rotulo: string;
  icono: typeof Warning;
  /** De que campo del resumen sale el numero, cuando no se llama igual. */
  campo: keyof ResumenCola;
  /** Los atrasados van en rojo cuando los hay: es lo único que ya va tarde. */
  urge?: boolean;
};

const MAX_LISTA = 6;

const TRAMOS: Tramo[] = [
  { clave: 'atrasados', rotulo: 'Atrasados', icono: Warning, campo: 'atrasados', urge: true },
  { clave: 'hoy', rotulo: 'Para hoy', icono: Sun, campo: 'hoy' },
  { clave: 'manana', rotulo: 'Para mañana', icono: CalendarBlank, campo: 'manana' },
  { clave: 'semana', rotulo: 'Esta semana', icono: CalendarCheck, campo: 'esta_semana' },
];

// `projectIds` es la lista de campus cuando hay una EMPRESA puesta: la cola
// del proceso ya sabia recibir varios, lo que faltaba era pasarselos.
export default function ParaHoyYManana(
  { projectId, projectIds = null, enPanel: _enPanel = false, conLista = false, onAbrir }: {
    projectId?: number | null; projectIds?: string | null;
    /** En la columna de la derecha. La franja es la misma; se acepta por compatibilidad. */
    enPanel?: boolean;
    /**
     * Debajo de los tramos, las primeras personas de lo atrasado y de hoy
     * (pasada 3, gemela de CRM#1441): el número solo obligaba a abrir la cola
     * para saber quiénes son. Solo en el Hoy de quien dirige; la gestora ya
     * tiene su cola al lado.
     */
    conLista?: boolean;
    /** Abre la ficha de la persona, como en la cola. */
    onAbrir?: (leadId: number) => void;
  },
) {
  const navigate = useNavigate();
  const [resumen, setResumen] = useState<ResumenCola | null>(null);
  const [personas, setPersonas] = useState<PasoEnCola[]>([]);

  useEffect(() => {
    let vivo = true;
    traerResumen({ projectId, projectIds })
      .then((r) => { if (vivo) setResumen(r); })
      .catch(() => { if (vivo) setResumen(null); });
    if (conLista) {
      // Lo atrasado primero y después lo de hoy; como mucho MAX_LISTA filas.
      Promise.all([
        traerCola({ projectId, projectIds, tramo: 'atrasados', limite: MAX_LISTA }).catch(() => ({ filas: [] as PasoEnCola[] })),
        traerCola({ projectId, projectIds, tramo: 'hoy', limite: MAX_LISTA }).catch(() => ({ filas: [] as PasoEnCola[] })),
      ]).then(([a, h]) => {
        if (vivo) setPersonas([...a.filas, ...h.filas].slice(0, MAX_LISTA));
      });
    } else {
      setPersonas([]);
    }
    return () => { vivo = false; };
  }, [projectId, projectIds, conLista]);

  if (!resumen) return null;

  // Si no hay nada pendiente en ningun tramo, el bloque sobra: un dashboard
  // lleno de ceros entrena a no mirarlo.
  const algo = TRAMOS.some((t) => Number(resumen[t.campo] ?? 0) > 0);
  if (!algo) return null;

  return (
    // `data-recorrido`: lo señala el recorrido de «Hoy» (#611).
    // Una fila compacta de enlaces con su número (como en el 360): un cero se calla en gris
    // tenue y lo atrasado va en rojo. La ayuda va al pasar el ratón.
    <section data-recorrido="hoy-lo-que-toca" aria-label="Lo que toca" className="border-b border-border/60 bg-card">
    {/* Siempre en una fila: en el móvil, el título encima; los iconos, solo donde sobra sitio. */}
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1 px-4 py-2.5 max-sm:justify-between lg:px-6">
      <h2 className="mr-2 text-sm font-semibold max-sm:basis-full">Lo que toca</h2>
      {TRAMOS.map(({ clave, rotulo, icono: Icono, urge, campo }) => {
        const n = Number(resumen[campo] ?? 0);
        const tarde = urge && n > 0;
        return (
          <button
            key={clave}
            type="button"
            onClick={() => navigate(`/leads/cola?tramo=${clave}`)}
            aria-label={`${rotulo}: ${n}. Abrir la cola en este tramo`}
            title="Del proceso comercial. Pulsa y la cola se abre con este tramo puesto."
            className={cn(
              'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-sm transition-colors max-sm:gap-1 max-sm:px-0 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tarde ? 'text-destructive' : n === 0 ? 'text-tenue' : 'text-secundario',
            )}
          >
            <Icono size={16} aria-hidden="true" className="max-2xl:hidden" />
            {rotulo}
            <b className={cn('font-semibold tabular-nums', tarde ? 'text-destructive' : n === 0 ? 'text-tenue' : 'text-foreground')}>{n}</b>
          </button>
        );
      })}
    </div>
    {personas.length > 0 && (
      <ul className="border-t border-border/60">
        {personas.map((p) => {
          const tarde = Number(p.dias_de_retraso || 0) > 0;
          const que = [p.paso_nombre, p.producto].filter(Boolean).join(' · ');
          return (
            <li key={`${p.lead_id}-${p.paso_id ?? p.clave}`}>
              <button
                type="button"
                // /leads/... en ISEIE, como los tramos.
                onClick={() => (onAbrir ? onAbrir(p.lead_id) : navigate(`/leads/${p.lead_id}`))}
                className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_1.5rem_6rem] 2xl:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_7rem_6rem] lg:px-6"
              >
                <span className="truncate text-sm font-medium">{p.lead_nombre || 'Sin nombre'}</span>
                <span title={que || undefined} className="truncate text-sm text-muted-foreground max-sm:hidden">{que || '—'}</span>
                {/* Quién la lleva: sus iniciales (el nombre, al pasar el ratón) para que el programa
                    se pueda leer a 1280; en una pantalla ancha, el nombre entero. */}
                <span title={p.gestora || 'Sin gestora'} className="text-sm text-muted-foreground max-sm:hidden">
                  <span aria-hidden="true" className="2xl:hidden"><Iniciales nombre={p.gestora || '?'} tamano="xs" neutro /></span>
                  <span className="block truncate max-2xl:sr-only">{p.gestora || 'Sin gestora'}</span>
                </span>
                <span className={cn('whitespace-nowrap text-right text-sm tabular-nums', tarde ? 'text-destructive' : 'text-muted-foreground')}>
                  {tarde ? `${p.dias_de_retraso} ${Number(p.dias_de_retraso) === 1 ? 'día' : 'días'} tarde` : 'Hoy'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    )}
    </section>
  );
}
