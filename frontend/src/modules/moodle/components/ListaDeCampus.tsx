import { Link } from 'react-router-dom';
import { CaretRight } from '@phosphor-icons/react';
import StatusDot from '@/shared/components/ui/StatusDot';
import { cn } from '@/shared/lib/utils';
import type { CampusMoodle } from '../api/moodle.api';

/**
 * La lista de campus, una fila por campus: si tiene Moodle conectado y, si lo tiene, sus
 * cifras. Pulsar una fila entra en el campus (sus cursos). Los que no tienen Moodle salen
 * atenuados, y su pantalla explica cómo conectarlo.
 */
function Estado({ c }: { c: CampusMoodle }) {
  if (c.error) return <StatusDot tono="warning" title={c.error}>No responde</StatusDot>;
  if (c.configurado) return <StatusDot tono="success">Conectado</StatusDot>;
  return <StatusDot tono="neutral">Sin conectar</StatusDot>;
}

export default function ListaDeCampus({ campus }: { campus: CampusMoodle[] }) {
  return (
    <>
      {/* En el móvil no cabe una tabla de cuatro columnas: una fila por campus, con las cifras debajo. */}
      <ul className="divide-y divide-border/60 sm:hidden" data-testid="lista-campus-movil">
        {campus.map((c) => (
          <li key={c.id}>
            <Link
              to={`/conexion/moodle/${c.id}`}
              className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40 focus:outline-none focus-visible:bg-muted/40"
            >
              <span className="min-w-0 space-y-1">
                <span className={cn('block truncate text-sm font-medium', c.configurado ? 'text-foreground' : 'text-muted-foreground')}>{c.nombre}</span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
                  <Estado c={c} />
                  {c.cursos && <span className="tabular-nums">{c.cursos.activos} activos · {c.cursos.total} en total</span>}
                </span>
              </span>
              <CaretRight size={14} weight="bold" className="shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>

      <div className="relative hidden overflow-x-auto sm:block">
      {/* Rediseño CRM#1441: la tabla con las medidas de todas (cabecera de 36, filas de 44, 24 px al borde). */}
      <table className="w-full border-collapse text-[13.5px]" data-testid="lista-campus">
        <thead>
          <tr className="text-left">
            <th scope="col" className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6">Campus</th>
            <th scope="col" className="h-9 whitespace-nowrap px-3.5">Moodle</th>
            <th scope="col" className="h-9 whitespace-nowrap px-3.5 text-right">Cursos activos</th>
            <th scope="col" className="h-9 whitespace-nowrap px-3.5 text-right">Cursos en total</th>
            <th scope="col" className="h-9 w-12 px-3.5 lg:pr-6"><span className="sr-only">Abrir</span></th>
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td]:border-b-0">
          {campus.map((c) => (
            <tr key={c.id} className="transition-colors hover:bg-muted/40">
              <td className={cn('h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6', !c.configurado && 'text-muted-foreground')}>
                <Link
                  to={`/conexion/moodle/${c.id}`}
                  className={cn('font-medium hover:text-primary focus:outline-none focus-visible:underline', c.configurado ? 'text-foreground' : 'text-muted-foreground')}
                >
                  {c.nombre}
                </Link>
              </td>
              <td className="h-11 border-b border-border/60 px-3.5"><div className="flex items-center"><Estado c={c} /></div></td>
              <td className="h-11 border-b border-border/60 px-3.5 text-right tabular-nums">{c.cursos ? c.cursos.activos : <span className="text-tenue">—</span>}</td>
              <td className="h-11 border-b border-border/60 px-3.5 text-right tabular-nums">{c.cursos ? c.cursos.total : <span className="text-tenue">—</span>}</td>
              <td className="h-11 border-b border-border/60 px-3.5 text-right text-tenue lg:pr-6">
                <Link to={`/conexion/moodle/${c.id}`} aria-label={`Abrir ${c.nombre}`} tabIndex={-1}><CaretRight size={14} weight="bold" /></Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </>
  );
}
