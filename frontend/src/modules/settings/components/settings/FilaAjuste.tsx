import type { ReactNode } from 'react';
import type { Icon } from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';

/**
 * Las dos piezas de cada bloque de Configuración: el título con su frase y la
 * fila de cada cosa que se configura (icono, nombre, detalle, estado y botón).
 * Van aquí para que Proyectos, APIs globales y Seguridad se vean iguales sin
 * repetir las medidas en cada pestaña.
 */

export function CabeceraAjuste({ titulo, descripcion, acciones }: {
  titulo: string;
  descripcion?: ReactNode;
  acciones?: ReactNode;
}) {
  return (
    <div className="mb-3.5 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold leading-tight">{titulo}</h2>
        {descripcion && <p className="mt-0.5 text-[13px] text-muted-foreground">{descripcion}</p>}
      </div>
      {acciones && <div className="flex flex-shrink-0 items-center gap-2">{acciones}</div>}
    </div>
  );
}

export function FilaAjuste({ icono: Icono, avatar, titulo, detalle, children, className }: {
  /** Icono en el cuadro gris; o `avatar`, si la cosa ya trae su marca. */
  icono?: Icon;
  avatar?: ReactNode;
  titulo: ReactNode;
  detalle?: ReactNode;
  /** El estado y los botones, a la derecha. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-[40px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2.5 rounded-xl border border-border bg-card px-4 py-3.5',
        'sm:grid-cols-[40px_minmax(0,1fr)_auto]',
        className,
      )}
    >
      {avatar ?? (
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-muted text-muted-foreground">
          {Icono && <Icono size={16} />}
        </span>
      )}
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{titulo}</div>
        {detalle && <div className="text-[13px] text-muted-foreground">{detalle}</div>}
      </div>
      {children && (
        // En el móvil bajan a su propia línea, a la derecha: al lado no caben.
        <div className="col-span-2 flex flex-wrap items-center justify-end gap-2.5 sm:col-span-1">
          {children}
        </div>
      )}
    </div>
  );
}
