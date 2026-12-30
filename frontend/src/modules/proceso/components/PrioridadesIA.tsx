/*
  Las prioridades según la IA, en la Cola del día (Diego, 29/12/2026).

  El Claude de cada empresa lee la cola por la mañana y pone en orden a los
  prospectos de cada gestora. Es una de las dos pestañas de la pantalla: aquí,
  el orden; en «Toda la cola», la de siempre con sus filtros. Una lista a la vez
  (Diego, 29/12: «agrupa mucho en pantalla»): juntas repetían a las mismas
  personas.

  La primera va destacada, con lo que hay que hacer y su botón. Las demás, en una
  línea: su motivo entero sale al abrirlas (PanelDeCola). Las de prioridad baja
  empiezan plegadas.

  Al atender a alguien sale de aquí igual que sale de la cola: apuntando el
  contacto. No hay botón de «hecho».
*/
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CaretDown, CaretRight, Sparkle } from '@phosphor-icons/react';
import type { PasoEnCola } from '../api/agenda.api';
import { cn } from '@/shared/lib/utils';

type Nivel = 'alta' | 'media' | 'baja';
const NIVELES: { clave: Nivel; titulo: string; punto: string }[] = [
  { clave: 'alta', titulo: 'Prioridad alta', punto: 'bg-destructive' },
  { clave: 'media', titulo: 'Prioridad media', punto: 'bg-warning' },
  { clave: 'baja', titulo: 'Puede esperar', punto: 'bg-muted-foreground/50' },
];

/** «hoy», «ayer» o la fecha: de cuándo es el orden que se está mirando. */
export function deCuando(fecha: string | null | undefined, hoy = new Date()): string {
  if (!fecha) return '';
  const dia = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  if (fecha === dia(hoy)) return 'de hoy';
  if (fecha === dia(new Date(hoy.getTime() - 86_400_000))) return 'de ayer';
  return `del ${new Date(`${fecha}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}`;
}

/** Quién la lleva y de qué campus: solo cuando la lista mezcla. */
const deQuien = (f: PasoEnCola, conCampus: boolean, conGestora: boolean) =>
  [conGestora && f.gestora, conCampus && f.proyecto].filter(Boolean).join(' · ');

/** Sin orden de la IA. Una línea, y solo para quien supervisa. */
export function SinPrioridades({ puedeConectar }: { puedeConectar: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-secundario text-muted-foreground">
      <Sparkle size={16} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
      Claude todavía no ha ordenado esta cola.
      {puedeConectar && <Link to="/conexion/lectura-mensajes" className="font-medium text-primary hover:underline">Conectar Claude</Link>}
    </p>
  );
}

export default function PrioridadesIA({ filas, conCampus, conGestora, onAbrir }: {
  filas: PasoEnCola[];
  /** La lista mezcla campus: cada fila dice el suyo. */
  conCampus: boolean;
  /** Se mira a varias gestoras a la vez. */
  conGestora: boolean;
  onAbrir: (indice: number) => void;
}) {
  const [verBajas, setVerBajas] = useState(false);
  if (!filas.length) return null;
  const [primera] = filas;
  const quien = deQuien(primera, conCampus, conGestora);
  const ultima = filas.map((f) => f.ia_fecha || '').sort().pop();
  // Con su sitio en la lista entera: es el que abre la ventana.
  const resto = filas.map((f, i) => ({ f, i })).slice(1);

  return (
    <section aria-label="Prioridades según la IA" className="space-y-6">
      <div data-recorrido="cola-ia-primera" className="rounded-xl border border-primary/25 bg-primary/5 p-4 sm:p-6">
        <p className="text-secundario font-medium text-primary">Empieza por aquí</p>
        <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold leading-tight">{primera.lead_nombre || 'Sin nombre'}</h2>
            {quien && <p className="mt-0.5 text-secundario text-muted-foreground">{quien}</p>}
            <p className="mt-3 text-normal">{primera.ia_motivo}</p>
            {primera.ia_que_hacer && <p className="mt-1 text-normal font-medium">{primera.ia_que_hacer}</p>}
          </div>
          <button
            type="button"
            onClick={() => onAbrir(0)}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-primary px-5 text-normal font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2"
          >
            Atender <ArrowRight size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>
      </div>

      {NIVELES.map(({ clave, titulo, punto }) => {
        const suyas = resto.filter(({ f }) => (f.ia_nivel || 'media') === clave);
        if (!suyas.length) return null;
        const plegable = clave === 'baja';
        const abierto = !plegable || verBajas;
        const cabecera = (
          <>
            <span className={cn('h-2 w-2 rounded-full', punto)} aria-hidden="true" />
            <span className="text-normal font-semibold">{titulo}</span>
            <span className="text-secundario tabular-nums text-muted-foreground">{suyas.length}</span>
          </>
        );
        return (
          <div key={clave} data-recorrido="cola-ia-niveles">
            {plegable ? (
              <button type="button" onClick={() => setVerBajas(!verBajas)} aria-expanded={abierto} className="flex min-h-11 items-center gap-2 rounded-md focus:outline-none focus:ring-2 focus:ring-primary/40">
                {cabecera}
                <CaretDown size={14} className={cn('text-muted-foreground transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
              </button>
            ) : <h3 className="flex items-center gap-2 pb-2">{cabecera}</h3>}
            {abierto && (
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {suyas.map(({ f, i }) => (
                  <li key={f.lead_id}>
                    <button
                      type="button"
                      onClick={() => onAbrir(i)}
                      className="flex w-full items-center gap-4 px-4 py-3.5 text-left transition-colors hover:bg-muted/50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary/40"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{f.lead_nombre || 'Sin nombre'}</span>
                        <span className="block truncate text-secundario text-muted-foreground">{f.ia_motivo}</span>
                        {deQuien(f, conCampus, conGestora) && <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">{deQuien(f, conCampus, conGestora)}</span>}
                      </span>
                      <span className="hidden shrink-0 text-secundario text-muted-foreground sm:block">{deQuien(f, conCampus, conGestora)}</span>
                      <CaretRight size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      <p className="text-xs text-muted-foreground">Orden {deCuando(ultima)}, propuesto por la IA. Tú decides a quién llamas primero.</p>
    </section>
  );
}
