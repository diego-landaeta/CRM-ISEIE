import { useState } from 'react';
import Iniciales from '@/shared/components/ui/Iniciales';
import type { MiCampus, MiCampusAlumnoNuevo } from '../api/tutores.api';

/*
  «Mi campus» · matrículas nuevas (#1020, gemela de CRM#1429).

  Quién ha metido la matrícula automática en sus cursos estos 7 días: quién, en qué
  curso y campus, desde cuándo y cuándo empieza. Es lo mismo que le cuenta la campana
  (un aviso al día con todos), pero a mano mientras trabaja. Solo informa: no pide nada,
  así que va en la columna de al lado, con el tono neutro, y no sale si no hay nadie.
*/

export type AlumnoNuevoConCampus = MiCampusAlumnoNuevo & { projectId: number; campus: string };

/** Los alumnos nuevos de todos los campus que se ven, el más reciente primero. */
export function alumnosNuevosDe(datos: MiCampus | null): AlumnoNuevoConCampus[] {
  return (datos?.campus || [])
    .flatMap((c) => (c.alumnosNuevos || []).map((a) => ({ ...a, projectId: c.projectId, campus: c.campus })))
    .sort((a, b) => new Date(b.desde).getTime() - new Date(a.desde).getTime());
}

/** Cuántos nuevos tiene un curso esta semana. */
export const nuevosDelCurso = (datos: MiCampus | null, projectId: number, cursoId: number) => (
  datos?.campus.find((c) => c.projectId === projectId)?.alumnosNuevos?.filter((a) => a.cursoId === cursoId).length ?? 0
);

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

/** «Desde hoy», «Desde ayer», «Desde el 3 dic». */
export function desdeCuando(iso: string, ahora = new Date()) {
  const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dias = Math.round((dia(ahora) - dia(new Date(iso))) / 86400000);
  if (dias <= 0) return 'Desde hoy';
  if (dias === 1) return 'Desde ayer';
  return `Desde el ${fecha(iso)}`;
}

/** «Empieza el 8 dic» (la fecha de inicio de su venta, sin horas: es un día). */
export function empieza(inicio: string | null) {
  if (!inicio || !/^\d{4}-\d{2}-\d{2}/.test(inicio)) return null;
  const [a, m, d] = inicio.slice(0, 10).split('-').map(Number);
  return `empieza el ${new Date(a, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`;
}

const VISIBLES = 6;

export default function AlumnosNuevos({ lista }: { lista: AlumnoNuevoConCampus[] }) {
  const [todos, setTodos] = useState(false);
  if (!lista.length) return null;
  const vistos = todos ? lista : lista.slice(0, VISIBLES);
  return (
    <section aria-labelledby="mi-campus-nuevos" data-testid="alumnos-nuevos" className="rounded-lg border border-border bg-card">
      <div className="flex h-14 items-center justify-between gap-2 border-b border-border px-4">
        <h2 id="mi-campus-nuevos" className="text-normal font-semibold text-foreground">Matrículas nuevas</h2>
        <span className="rounded-full bg-success-soft dark:bg-success/15 px-2 py-0.5 text-secundario font-medium tabular-nums text-success-soft-foreground">
          {lista.length}
        </span>
      </div>
      <p className="px-4 pt-2.5 text-secundario text-muted-foreground">Las que el CRM ha hecho solo en tus cursos estos 7 días.</p>
      <ul className="divide-y divide-border">
        {vistos.map((a) => {
          const inicio = empieza(a.inicio);
          return (
            <li key={`${a.projectId}-${a.matriculaId}-${a.cursoId}`} className="flex items-start gap-3 px-4 py-3">
              <Iniciales nombre={a.alumno} tamano="xs" className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-normal font-medium text-foreground">{a.alumno || 'Sin nombre'}</p>
                <p className="truncate text-secundario text-muted-foreground" title={`${a.curso || `Curso ${a.cursoId}`} · ${a.campus}`}>
                  {a.curso || `Curso ${a.cursoId}`} · {a.campus}
                </p>
                <p className="text-secundario text-muted-foreground">
                  <span className="font-medium text-success-soft-foreground">{desdeCuando(a.desde)}</span>
                  {inicio && <> · {inicio}</>}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {lista.length > VISIBLES && (
        <button type="button" onClick={() => setTodos((t) => !t)}
          className="w-full border-t border-border px-4 py-2.5 text-left text-secundario font-medium text-primary hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          {todos ? 'Ver menos' : `Ver las ${lista.length}`}
        </button>
      )}
    </section>
  );
}
