import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Warning, Sun, CalendarBlank, CalendarCheck } from '@phosphor-icons/react';
import { traerResumen, traerCola, type ResumenCola, type PasoEnCola } from '@/modules/proceso/api/agenda.api';
import { cn } from '@/shared/lib/utils';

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
  /** Los atrasados se pintan en ambar: es el unico tramo que ya va tarde. */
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
  { projectId, projectIds = null, enPanel = false, conLista = false, onAbrir }: {
    projectId?: number | null; projectIds?: string | null;
    /** En la columna de la derecha (la de una gestora): los tramos de dos en dos. */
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
    // Rediseño (gemela de CRM#1441): un bloque sin tarjeta, como los de la columna (16 arriba, 24 a
    // los lados; 22 dentro de la columna de la derecha), con raya fina debajo.
    <section data-recorrido="hoy-lo-que-toca" aria-label="Lo que toca" className="border-b border-border/60 bg-card">
    <div className={cn('px-4 py-4', enPanel ? 'lg:px-[22px]' : 'lg:px-6')}>
      <h2 className="text-sm font-semibold">Lo que toca</h2>
      <p className="mb-2.5 text-xs text-tenue">
        Del proceso comercial. Pulsa un tramo y la cola se abre con él puesto.
      </p>

      <div className={cn('grid grid-cols-2 gap-1.5', !enPanel && 'md:grid-cols-4')}>
        {TRAMOS.map(({ clave, rotulo, icono: Icono, urge, campo }) => {
          const n = Number(resumen[campo] ?? 0);
          // Solo lo atrasado lleva color, y en pastilla suave: es lo único que ya va tarde.
          const tarde = urge && n > 0;
          return (
            <button
              key={clave}
              type="button"
              // /leads/... en ISEIE: con /prospectos/... --copiado de MultiCRM-- los
              // cuatro contadores no llevaban a ninguna parte.
              onClick={() => navigate(`/leads/cola?tramo=${clave}`)}
              aria-label={`${rotulo}: ${n}. Abrir la cola en este tramo`}
              className={cn(
                'rounded-[7px] border px-3 py-2 text-left transition-colors',
                tarde
                  ? 'border-warning/30 bg-warning-soft text-warning-soft-foreground hover:bg-warning-soft/70'
                  : 'border-border hover:bg-muted/50',
              )}
            >
              <div className={cn('flex items-center gap-1.5 text-xs', tarde ? '' : 'text-muted-foreground')}>
                <Icono size={13} />
                <span className="truncate">{rotulo}</span>
              </div>
              <div className="text-xl font-semibold tabular-nums leading-tight">
                {n}
              </div>
            </button>
          );
        })}
      </div>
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
                className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_7rem_auto] lg:px-6"
              >
                <span className="truncate text-sm font-medium">{p.lead_nombre || 'Sin nombre'}</span>
                <span title={que || undefined} className="truncate text-[13px] text-muted-foreground max-sm:hidden">{que || '—'}</span>
                <span className="truncate text-[13px] text-muted-foreground max-sm:hidden">{p.gestora || 'Sin gestora'}</span>
                <span className={cn('whitespace-nowrap text-[13px] tabular-nums', tarde ? 'text-destructive' : 'text-muted-foreground')}>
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
