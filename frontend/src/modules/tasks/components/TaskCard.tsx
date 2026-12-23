import type { DragEvent } from 'react';
import { Buildings, CalendarBlank, ChatCircle, CheckCircle, CheckSquare, ClockCounterClockwise, DotsSixVertical, LinkSimple, Rocket, WarningCircle } from '@phosphor-icons/react';
import { avatarColorFor, getInitials } from '@/shared/lib/ui';
import { PRIORITY, dueInfo, tagChip, boardColor, nombreCorto } from '../lib/taskUi';
import { fechaCorta, fechaYHora } from '../lib/periodo';
import type { Task } from '../types';

interface TaskCardProps {
  task: Task;
  draggable: boolean;
  showAssignee: boolean;
  conEquipos?: boolean;
  /** Sin cerrar y creada antes del periodo: el mes de donde viene. */
  vieneDe?: string | null;
  onOpen: (task: Task) => void;
  onDragStart: (e: DragEvent<HTMLDivElement>, task: Task) => void;
  onDragEnd: () => void;
  onDragOverCard: (e: DragEvent<HTMLDivElement>, task: Task) => void;
}

export function TaskCard({
  task, draggable, showAssignee, conEquipos = false, vieneDe = null, onOpen, onDragStart, onDragEnd, onDragOverCard,
}: TaskCardProps) {
  const prioridad = PRIORITY[task.priority] || PRIORITY.media;
  const vence = dueInfo(task);
  const total = task.checklist_total || 0;
  const hechos = task.checklist_completed || 0;

  return (
    <div
      data-recorrido="tarjeta"
      draggable={draggable}
      onDragStart={(e) => onDragStart(e, task)}
      onDragEnd={onDragEnd}
      onDragOver={(e) => onDragOverCard(e, task)}
      onClick={() => onOpen(task)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(task);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`Abrir tarea ${task.title}`}
      // Pasada 3 (21/12): todas las tarjetas miden lo mismo y llevan el mismo
      // orden. Cuatro líneas fijas: de qué es, el título (dos líneas como mucho), las
      // fechas y etiquetas, y abajo el plazo y quién la lleva. Lo que no cabe se corta
      // con «…» y se lee entero al pasar el ratón o al abrirla.
      title={task.title}
      className={`flex flex-col gap-2 bg-card border border-border rounded-lg p-3 ${
        draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      } hover:border-foreground/25 transition-colors duration-150 group focus:outline-none focus:ring-2 focus:ring-primary/50 focus:ring-offset-1`}
    >
      {/* 1. De qué es: prioridad, área, campus, proyecto propio y equipo. */}
      <div className="flex h-5 min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-[11.5px] text-muted-foreground">
        {/* Solo la alta lleva color (pasada 3): media y baja, en gris, como un dato más. */}
        {task.priority === 'alta' ? (
          <span className={`inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold px-1.5 py-px rounded ${prioridad.chip}`}>
            <WarningCircle size={11} weight="fill" />
            Alta
          </span>
        ) : (
          <span className="shrink-0">{prioridad.label}</span>
        )}
        {task.area_name && (
          <span className="inline-flex min-w-0 items-center gap-1">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${boardColor(task.area_color).dot}`} aria-hidden />
            <span className="truncate">{task.area_name}</span>
          </span>
        )}
        {/* Campus y proyecto propio se distinguen: un campus del CRM no es lo
            mismo que Opynio o un cliente externo. */}
        {task.project_name && (
          <span className="inline-flex min-w-0 items-center gap-1" title={`Campus: ${task.project_name}`}>
            <Buildings size={12} className="shrink-0" aria-hidden /> <span className="truncate">{task.project_name}</span>
          </span>
        )}
        {task.external_project_name && (
          <span className="inline-flex min-w-0 items-center gap-1" title={`Proyecto propio: ${task.external_project_name}`}>
            <Rocket size={12} className="shrink-0" aria-hidden /> <span className="truncate">{task.external_project_name}</span>
          </span>
        )}
        {/* El equipo y el cargo de quien la lleva (26/10/2026): «Desarrollo y SEO · Miembro». */}
        {conEquipos && (task.team_name ? (
          <span className="inline-flex min-w-0 items-center gap-1">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${boardColor(task.team_color || 'gray').dot}`} aria-hidden />
            <span className="truncate">{task.team_name}{task.assigned_cargo ? ` · ${task.assigned_cargo}` : ''}</span>
          </span>
        ) : (
          <span className="shrink-0">Sin equipo</span>
        ))}
      </div>

      {/* 2. El título: siempre el alto de dos líneas, para que todas midan igual. */}
      <div className="flex items-start justify-between gap-2">
        <p className="line-clamp-2 min-h-[2.25rem] min-w-0 flex-1 break-words text-[13px] font-semibold leading-[1.125rem]">{task.title}</p>
        {draggable && (
          <DotsSixVertical size={14} className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 mt-0.5" />
        )}
      </div>

      {/* 3. Cuándo se creó y cuándo se terminó (Diego, 27/10/2026), y sus etiquetas. */}
      <div className="flex h-5 min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-[11.5px] text-muted-foreground">
        <span className="shrink-0" title={`Creada el ${fechaYHora(task.created_at)}${task.created_by_name ? ` por ${task.created_by_name}` : ''}`}>
          Creada {fechaCorta(task.created_at)}
        </span>
        {/* Sin cerrar de un mes anterior: pasa a este (Diego, 27/10/2026). */}
        {vieneDe && (
          <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-warning" title="Sigue abierta: viene de un periodo anterior">
            <ClockCounterClockwise size={10} weight="bold" aria-hidden /> Viene de {vieneDe}
          </span>
        )}
        {task.status === 'hecha' && task.completed_at && (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-success font-medium" title={`Terminada el ${fechaYHora(task.completed_at)}`}>
            <CheckCircle size={10} weight="fill" aria-hidden /> Terminada {fechaCorta(task.completed_at)}
          </span>
        )}
        {(task.tags || []).map((t) => (
          <span key={t.id} className={`shrink-0 text-[10.5px] font-semibold px-1.5 py-px rounded ${tagChip(t.color)}`}>
            {t.name}
          </span>
        ))}
      </div>

      {/* 4. El plazo, lo que lleva dentro y quién la lleva. */}
      <div className="mt-auto flex h-6 min-w-0 items-center gap-2.5 whitespace-nowrap text-[11.5px] text-muted-foreground">
        {vence && (
          <span className={`inline-flex shrink-0 items-center gap-1 font-semibold px-1.5 py-0.5 rounded ${vence.classes}`} title="Fecha límite">
            <CalendarBlank size={10} weight="bold" />
            {vence.label}
          </span>
        )}
        {total > 0 && (
          <span className={`inline-flex shrink-0 items-center gap-1 tabular-nums ${hechos === total ? 'text-success font-semibold' : ''}`}>
            <CheckSquare size={12} />
            {hechos}/{total}
          </span>
        )}
        {(task.comments_count || 0) > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
            <ChatCircle size={12} />
            {task.comments_count}
          </span>
        )}
        {(task.links_count || 0) > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
            <LinkSimple size={12} />
            {task.links_count}
          </span>
        )}
        {/* A quién le toca: el círculo y su nombre, no solo la inicial (Diego, 21/12/2026). */}
        {showAssignee && task.assigned_to && (
          <span className="ml-auto inline-flex min-w-0 items-center gap-1.5" title={task.assigned_to_name || ''}>
            <span data-testid="tarjeta-persona" className="min-w-0 truncate text-[11px] font-medium text-foreground/80">
              {nombreCorto(task.assigned_to_name)}
            </span>
            <span
              aria-hidden
              className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-[10px] font-semibold ${avatarColorFor(task.assigned_to)}`}
            >
              {getInitials(task.assigned_to_name)}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
