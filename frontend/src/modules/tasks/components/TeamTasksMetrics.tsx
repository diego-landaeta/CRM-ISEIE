import { avatarColorFor, getInitials } from '@/shared/lib/ui';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import type { AreaMetric, TeamMemberMetric } from '../types';
import { boardColor } from '../lib/taskUi';

interface TeamTasksMetricsProps {
  metrics: TeamMemberMetric[];
  loading: boolean;
  onSelectUser: (userId: number) => void;
}

// Rediseño #1441: de borde a borde, sin recuadro; el aviso de carga o de vacío,
// una línea con el mismo margen que la tabla.
const AVISO = 'px-4 py-6 text-[13px] text-muted-foreground lg:px-6';

/**
 * «Todo el equipo» (#210, fase 4): por persona, cuantas tiene abiertas, cuantas
 * vencidas y cuantas cerro esta semana y este mes. Pulsar una fila abre su
 * tablero. Soporta navegación accesible por teclado con Enter y Espacio.
 */
export function TeamTasksMetrics({ metrics, loading, onSelectUser }: TeamTasksMetricsProps) {
  if (loading) {
    return <p className={AVISO}>Cargando el equipo…</p>;
  }
  if (metrics.length === 0) {
    return <p className={AVISO}>Nadie del equipo tiene tablero todavía.</p>;
  }

  return (
    <Tabla className="tabla-cifras">
      <thead>
        <tr>
          <Th>Persona</Th>
          <Th numero>Abiertas</Th>
          <Th numero>Vencidas</Th>
          <Th numero>Cerradas esta semana</Th>
          <Th numero>Este mes</Th>
        </tr>
      </thead>
      <tbody>
        {metrics.map((m) => (
          <Fila
            key={m.user_id}
            onClick={() => onSelectUser(m.user_id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectUser(m.user_id);
              }
            }}
            tabIndex={0}
            role="button"
            aria-label={`Ver tablero de ${m.user_name}`}
            className="cursor-pointer focus-visible:bg-muted/60 focus-visible:outline-none"
          >
            <Td>
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${avatarColorFor(m.user_id)}`}>
                  {getInitials(m.user_name)}
                </span>
                <span className="truncate font-medium">{m.user_name}</span>
              </div>
            </Td>
            <Td numero className="font-medium">{m.open_tasks}</Td>
            <Td numero className={m.overdue_tasks > 0 ? 'font-semibold text-destructive' : 'text-muted-foreground'}>
              {m.overdue_tasks}
            </Td>
            <Td numero>{m.completed_this_week}</Td>
            <Td numero>{m.completed_this_month}</Td>
          </Fila>
        ))}
      </tbody>
    </Tabla>
  );
}

interface TeamAreaMetricsProps {
  metrics: AreaMetric[];
  loading: boolean;
  onSelectArea: (areaId: number | null) => void;
}

/** «Todo el equipo» por área: abiertas, vencidas y cerradas de cada área. */
export function TeamAreaMetrics({ metrics, loading, onSelectArea }: TeamAreaMetricsProps) {
  if (loading) {
    return <p className={AVISO}>Cargando las áreas…</p>;
  }
  if (metrics.length === 0) {
    return <p className={AVISO}>Todavía no hay tareas en ninguna área.</p>;
  }
  return (
    <Tabla className="tabla-cifras">
      <thead>
        <tr>
          <Th>Área</Th>
          <Th numero>Personas</Th>
          <Th numero>Abiertas</Th>
          <Th numero>Vencidas</Th>
          <Th numero>Cerradas esta semana</Th>
          <Th numero>Este mes</Th>
        </tr>
      </thead>
      <tbody>
        {metrics.map((m) => (
          <Fila key={m.area_id ?? 'sin-area'}>
            <Td>
              <button
                type="button"
                onClick={() => onSelectArea(m.area_id)}
                className="inline-flex items-center gap-2 rounded font-medium hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <span className={`h-2.5 w-2.5 rounded-full ${boardColor(m.area_color).dot}`} aria-hidden />
                {m.area_name}
              </button>
            </Td>
            <Td numero className="text-muted-foreground">{m.area_id ? m.people : '—'}</Td>
            <Td numero className="font-medium">{m.open_tasks}</Td>
            <Td numero className={m.overdue_tasks > 0 ? 'font-semibold text-destructive' : 'text-muted-foreground'}>
              {m.overdue_tasks}
            </Td>
            <Td numero>{m.completed_this_week}</Td>
            <Td numero>{m.completed_this_month}</Td>
          </Fila>
        ))}
      </tbody>
    </Tabla>
  );
}
