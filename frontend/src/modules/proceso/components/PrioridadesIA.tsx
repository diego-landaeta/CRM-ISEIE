/*
  Las prioridades según la IA, arriba de la Cola del día (Diego, 29/12/2026).

  El Claude de cada empresa lee la cola por la mañana y pone en orden a los
  prospectos de cada gestora. Aquí sale ese orden con su porqué; la cola de
  siempre sigue debajo, sin cambios.

  Al atender a alguien sale de aquí igual que sale de la cola: apuntando el
  contacto. No hay botón de «hecho».

  Sin vuelta de Claude no se pinta nada a la gestora. A quien supervisa se le
  dice que falta y dónde se conecta, para que el hueco tenga explicación.
*/
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkle, User, Buildings } from '@phosphor-icons/react';
import type { PasoEnCola } from '../api/agenda.api';
import { cn } from '@/shared/lib/utils';

const NIVEL = {
  alta: { texto: 'Alta', clase: 'border-destructive/30 bg-destructive/10 text-destructive' },
  media: { texto: 'Media', clase: 'border-warning/40 bg-warning-soft text-warning-soft-foreground' },
  baja: { texto: 'Baja', clase: 'border-border bg-muted text-muted-foreground' },
} as const;

/** Cuántos se ven de entrada: los de la primera hora de la mañana. */
export const A_LA_VISTA = 8;

/** «hoy», «ayer» o la fecha: de cuándo es el orden que se está mirando. */
export function deCuando(fecha: string | null | undefined, hoy = new Date()): string {
  if (!fecha) return '';
  const dia = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  if (fecha === dia(hoy)) return 'de hoy';
  if (fecha === dia(new Date(hoy.getTime() - 86_400_000))) return 'de ayer';
  return `del ${new Date(`${fecha}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}`;
}

export function EtiquetaNivel({ nivel, className }: { nivel: keyof typeof NIVEL; className?: string }) {
  const n = NIVEL[nivel];
  return <span className={cn('inline-flex shrink-0 items-center justify-center rounded-full border px-2 py-0.5 text-xs font-medium', n.clase, className)}>{n.texto}</span>;
}

export default function PrioridadesIA({ filas, conCampus, conGestora, supervisa, puedeConectar, onAbrir }: {
  filas: PasoEnCola[];
  /** La lista mezcla campus: cada fila dice el suyo. */
  conCampus: boolean;
  /** Se mira a varias gestoras a la vez. */
  conGestora: boolean;
  supervisa: boolean;
  puedeConectar: boolean;
  onAbrir: (indice: number) => void;
}) {
  const [todas, setTodas] = useState(false);
  if (!filas.length && !supervisa) return null;
  const vista = todas ? filas : filas.slice(0, A_LA_VISTA);
  const ultima = filas.map((f) => f.ia_fecha || '').sort().pop();

  return (
    <section aria-label="Prioridades según la IA" className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3">
        <h2 className="flex items-center gap-2 text-normal font-semibold">
          <Sparkle size={20} weight="duotone" className="text-primary" aria-hidden="true" />
          Prioridades según la IA
        </h2>
        {filas.length > 0 && (
          <span className="text-secundario tabular-nums text-muted-foreground">
            {filas.length} por atender · orden {deCuando(ultima)}
          </span>
        )}
      </div>

      {filas.length === 0 ? (
        <p className="border-t border-border px-3 py-2 text-secundario text-muted-foreground">
          Todavía no hay orden de la IA para esta cola. Sale cuando el Claude de la empresa hace su vuelta de la mañana.{' '}
          {puedeConectar && <Link to="/conexion/lectura-mensajes" className="font-medium text-primary hover:underline">Conectar Claude</Link>}
        </p>
      ) : (
        <>
          <ol className="divide-y divide-border border-t border-border">
            {vista.map((f, i) => (
              <li key={f.lead_id}>
                <button
                  type="button"
                  onClick={() => onAbrir(i)}
                  className="flex w-full items-start gap-3 px-3 py-2 text-left transition-colors hover:bg-muted/50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary/40"
                >
                  <span className="mt-0.5 w-5 shrink-0 text-right text-sm font-bold tabular-nums text-muted-foreground">{i + 1}</span>
                  <EtiquetaNivel nivel={f.ia_nivel || 'media'} className="mt-0.5 w-16" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-semibold">{f.lead_nombre || 'Sin nombre'}</span>
                      {conCampus && f.proyecto && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Buildings size={11} aria-hidden="true" />{f.proyecto}</span>}
                      {conGestora && f.gestora && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><User size={11} aria-hidden="true" />{f.gestora}</span>}
                    </span>
                    <span className="block text-secundario text-muted-foreground">{f.ia_motivo}</span>
                    {f.ia_que_hacer && <span className="block text-secundario"><strong className="font-medium">Qué hacer:</strong> {f.ia_que_hacer}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
            <p className="text-xs text-muted-foreground">Lo propone la IA con los datos del CRM. Tú decides a quién llamas primero.</p>
            {filas.length > A_LA_VISTA && (
              <button type="button" onClick={() => setTodas(!todas)} className="text-xs font-medium text-primary hover:underline">
                {todas ? 'Ver menos' : `Ver las ${filas.length}`}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
