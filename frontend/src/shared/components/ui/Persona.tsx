import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import Iniciales from './Iniciales';

/**
 * PERSONA: el cliente, el alumno o el proveedor de una fila. Sus iniciales en un círculo
 * gris, el nombre y, debajo, un dato suyo (el programa, el correo). La misma forma en
 * todas las listas, para reconocer a cada uno sin leer la fila entera.
 *
 *   <Persona nombre={v.cliente} debajo={v.programa} />
 *   <Persona nombre={c.nombre} debajo={c.email}><Link to={…}>{c.nombre}</Link></Persona>
 *
 * Con `children`, el nombre es lo que se le pase (un enlace); `nombre` sigue dando las iniciales.
 */
export default function Persona({ nombre, debajo, sinNombre = 'Sin nombre', className, anchoClassName, children }: {
  nombre: string | null | undefined;
  debajo?: ReactNode;
  sinNombre?: string;
  className?: string;
  /** Hasta dónde llega el texto antes de cortarse, en una tabla. */
  anchoClassName?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn('flex min-w-0 items-center gap-2.5 text-left', className)}>
      <Iniciales nombre={nombre} neutro />
      <div className={cn('min-w-0', anchoClassName)}>
        <div className="truncate font-medium">{children ?? (nombre || sinNombre)}</div>
        {debajo && <div className="truncate text-xs text-tenue" title={typeof debajo === 'string' ? debajo : undefined}>{debajo}</div>}
      </div>
    </div>
  );
}
