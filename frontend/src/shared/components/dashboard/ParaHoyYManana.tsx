import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Warning, Sun, CalendarBlank, CalendarCheck } from '@phosphor-icons/react';
import { traerResumen, type ResumenCola } from '@/modules/proceso/api/agenda.api';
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

const TRAMOS: Tramo[] = [
  { clave: 'atrasados', rotulo: 'Atrasados', icono: Warning, campo: 'atrasados', urge: true },
  { clave: 'hoy', rotulo: 'Para hoy', icono: Sun, campo: 'hoy' },
  { clave: 'manana', rotulo: 'Para mañana', icono: CalendarBlank, campo: 'manana' },
  { clave: 'semana', rotulo: 'Esta semana', icono: CalendarCheck, campo: 'esta_semana' },
];

// `projectIds` es la lista de campus cuando hay una EMPRESA puesta: la cola
// del proceso ya sabia recibir varios, lo que faltaba era pasarselos.
export default function ParaHoyYManana(
  { projectId, projectIds = null, enPanel = false }: {
    projectId?: number | null; projectIds?: string | null;
    /** En la columna de la derecha (la de una gestora): los tramos de dos en dos. */
    enPanel?: boolean;
  },
) {
  const navigate = useNavigate();
  const [resumen, setResumen] = useState<ResumenCola | null>(null);

  useEffect(() => {
    let vivo = true;
    traerResumen({ projectId, projectIds })
      .then((r) => { if (vivo) setResumen(r); })
      .catch(() => { if (vivo) setResumen(null); });
    return () => { vivo = false; };
  }, [projectId, projectIds]);

  if (!resumen) return null;

  // Si no hay nada pendiente en ningun tramo, el bloque sobra: un dashboard
  // lleno de ceros entrena a no mirarlo.
  const algo = TRAMOS.some((t) => Number(resumen[t.campo] ?? 0) > 0);
  if (!algo) return null;

  return (
    // `data-recorrido`: lo señala el recorrido de «Hoy» (#611).
    // Rediseño (gemela de CRM#1441): un bloque sin tarjeta, como los de la columna (16 arriba, 24 a
    // los lados; 22 dentro de la columna de la derecha), con raya fina debajo.
    <div data-recorrido="hoy-lo-que-toca" className={cn('border-b border-border/60 bg-card px-4 py-4', enPanel ? 'lg:px-[22px]' : 'lg:px-6')}>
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
  );
}
