/*
  Las prioridades según la IA, en la Cola del día (Diego, 29/12/2026).

  El Claude de cada empresa lee la cola por la mañana y pone en orden a los
  prospectos de cada gestora. Es una de las dos pestañas de la pantalla: aquí,
  el orden; en «Toda la cola», la de siempre con sus filtros. Una lista a la vez:
  juntas repetían a las mismas personas.

  La primera manda en la pantalla, con lo que hay que hacer y el único botón azul.
  Las demás, con la misma fila que «Toda la cola»: su motivo entero sale al
  abrirlas (PanelDeCola). Las de prioridad baja empiezan plegadas.

  Al atender a alguien sale de aquí igual que sale de la cola: apuntando el
  contacto. No hay botón de «hecho».
*/
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CaretDown } from '@phosphor-icons/react';
import { Button } from '@/shared/components/ui/button';
import type { PasoEnCola } from '../api/agenda.api';
import FilaDeCola from './FilaDeCola';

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
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-card px-4 py-2 text-xs text-muted-foreground lg:px-6">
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
    <section aria-label="Prioridades según la IA">
      <div data-recorrido="cola-ia-primera" className="flex flex-col gap-4 border-b border-border bg-card px-4 py-6 sm:flex-row sm:items-end sm:justify-between lg:px-6">
        <div className="min-w-0 max-w-2xl">
          <p className="text-xs text-muted-foreground">Empieza por aquí</p>
          <h2 className="mt-1 text-xl font-semibold leading-tight [overflow-wrap:anywhere]">{primera.lead_nombre || 'Sin nombre'}</h2>
          {quien && <p className="mt-0.5 text-xs text-muted-foreground">{quien}</p>}
          {primera.ia_que_hacer && <p className="mt-3 text-sm font-medium">{primera.ia_que_hacer}</p>}
          <p className={`text-sm ${primera.ia_que_hacer ? 'mt-1 text-muted-foreground' : 'mt-3'}`}>{primera.ia_motivo}</p>
        </div>
        <Button size="lg" onClick={() => onAbrir(0)} className="shrink-0">
          Atender <ArrowRight size={16} aria-hidden="true" />
        </Button>
      </div>

      {NIVELES.map(({ clave, titulo, punto }) => {
        const suyas = resto.filter(({ f }) => (f.ia_nivel || 'media') === clave);
        if (!suyas.length) return null;
        const plegable = clave === 'baja';
        const abierto = !plegable || verBajas;
        const cabecera = (
          <>
            <span className={`h-2 w-2 rounded-full ${punto}`} aria-hidden="true" />
            <span className="text-sm font-semibold">{titulo}</span>
            <span className="text-xs tabular-nums text-muted-foreground">{suyas.length}</span>
          </>
        );
        return (
          <div key={clave} data-recorrido="cola-ia-niveles" className="border-b border-border bg-card">
            {plegable ? (
              <button type="button" onClick={() => setVerBajas(!verBajas)} aria-expanded={abierto}
                className="flex min-h-11 w-full items-center gap-2 px-4 text-left hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6">
                {cabecera}
                <CaretDown size={16} className={`text-muted-foreground transition-transform ${abierto ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
            ) : <h3 className="flex items-center gap-2 px-4 pb-1.5 pt-4 lg:px-6">{cabecera}</h3>}
            {abierto && (
              <ul className="divide-y divide-border">
                {suyas.map(({ f, i }) => (
                  <li key={f.lead_id}>
                    <FilaDeCola nombre={f.lead_nombre} detalle={f.ia_motivo} gestora={conGestora ? f.gestora : null} campus={conCampus ? f.proyecto : null} onAbrir={() => onAbrir(i)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      <p className="px-4 py-3 text-xs text-muted-foreground lg:px-6">Orden {deCuando(ultima)}, propuesto por la IA. Tú decides a quién llamas primero.</p>
    </section>
  );
}
