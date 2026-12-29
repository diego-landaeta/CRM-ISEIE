/*
  Las prioridades según la IA, en el Dashboard (Diego, 29/12/2026).

  Las tres primeras y un enlace a la Cola del día, que es donde se atienden. Sale
  de la misma consulta que la cola. Sin orden de la IA no pinta nada.
*/
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkle } from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';
import { traerPrioridadesIA, type PasoEnCola } from '../api/agenda.api';

const CUANTAS = 3;
const PUNTO: Record<string, string> = { alta: 'bg-destructive', media: 'bg-warning', baja: 'bg-muted-foreground/50' };
const NIVEL: Record<string, string> = { alta: 'Prioridad alta', media: 'Prioridad media', baja: 'Puede esperar' };

export default function PrioridadesEnHoy({ projectId, projectIds = null, onAbrir }: {
  projectId?: number | null; projectIds?: string | null;
  /** Abre la ficha de esa persona. */
  onAbrir: (leadId: number) => void;
}) {
  const { can } = usePermission();
  const puede = can('proceso.view');
  const [filas, setFilas] = useState<PasoEnCola[]>([]);

  useEffect(() => {
    if (!puede) return undefined;
    let vivo = true;
    traerPrioridadesIA({ projectId, projectIds })
      .then((f) => { if (vivo) setFilas(f); })
      .catch(() => { if (vivo) setFilas([]); });
    return () => { vivo = false; };
  }, [puede, projectId, projectIds]);

  if (!filas.length) return null;
  const variasGestoras = new Set(filas.map((f) => f.gestora)).size > 1;

  return (
    <section aria-label="Prioridades según la IA" className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-4">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Sparkle size={18} weight="duotone" className="text-primary" aria-hidden="true" /> Prioridades según la IA
        </h2>
        <Link to="/leads/cola" className="inline-flex min-h-11 shrink-0 items-center gap-1 text-secundario font-medium text-primary hover:underline sm:min-h-0">
          {filas.length > CUANTAS ? `Ver las ${filas.length}` : 'Abrir la cola'} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <ul className="divide-y divide-border">
        {filas.slice(0, CUANTAS).map((f) => (
          <li key={f.lead_id}>
            <button
              type="button"
              onClick={() => onAbrir(f.lead_id)}
              className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
            >
              <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${PUNTO[f.ia_nivel || 'media']}`} title={NIVEL[f.ia_nivel || 'media']} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{f.lead_nombre || 'Sin nombre'}<span className="sr-only">, {NIVEL[f.ia_nivel || 'media']}</span></span>
                <span className="block truncate text-secundario text-muted-foreground">{f.ia_que_hacer || f.ia_motivo}</span>
              </span>
              {variasGestoras && <span className="shrink-0 text-secundario text-muted-foreground">{f.gestora}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
