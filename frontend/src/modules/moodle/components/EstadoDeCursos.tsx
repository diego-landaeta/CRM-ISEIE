import { cn } from '@/shared/lib/utils';
import type { CampusMoodle, FiltroEstado } from '../api/moodle.api';

/**
 * Los cursos de un campus por su estado, como pestañas con su cifra:
 * «Activos 134 · Próximos 1 · Terminados 2 · Ocultos 3 · Todos 140». Se ve de un vistazo
 * cuántos hay de cada y, al pulsar una, la tabla de debajo se filtra.
 */
type Cursos = NonNullable<CampusMoodle['cursos']>;

const OPCIONES: { clave: FiltroEstado; etiqueta: string; cuenta: (c: Cursos) => number }[] = [
  { clave: 'activos', etiqueta: 'Activos', cuenta: (c) => c.activos },
  { clave: 'proximos', etiqueta: 'Próximos', cuenta: (c) => c.proximos },
  { clave: 'terminados', etiqueta: 'Terminados', cuenta: (c) => c.terminados },
  { clave: 'ocultos', etiqueta: 'Ocultos', cuenta: (c) => c.ocultos },
  { clave: 'todos', etiqueta: 'Todos', cuenta: (c) => c.total },
];

export default function EstadoDeCursos({ valor, cursos, onChange }: {
  valor: FiltroEstado;
  cursos: CampusMoodle['cursos'];
  onChange: (estado: FiltroEstado) => void;
}) {
  return (
    <div role="tablist" aria-label="Estado de los cursos" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border bg-card px-4 [scrollbar-width:none] lg:px-6 [&::-webkit-scrollbar]:hidden" data-testid="estado-cursos">
      {OPCIONES.map((o) => {
        const activa = o.clave === valor;
        return (
          <button
            key={o.clave}
            type="button"
            role="tab"
            aria-selected={activa}
            onClick={() => onChange(o.clave)}
            className={cn(
              '-mb-px inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40',
              activa ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {o.etiqueta}
            <span className="tabular-nums text-muted-foreground">
              {cursos ? o.cuenta(cursos) : '—'}
            </span>
          </button>
        );
      })}
    </div>
  );
}
