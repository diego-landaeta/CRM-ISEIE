import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { X } from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';

/**
 * CHIP (rediseño #1441): un filtro de una barra. 28 px de alto, esquinas de
 * 7 px, letra de 13 en gris; puesto, en azul suave con el borde azul.
 *
 *   <Chip activo={qf === 'hoy'} cuenta={9} onClick={…}>Hoy</Chip>
 *   <Chip activo onQuitar={…} quitarEtiqueta="Quitar filtro Estado">Estado: Contactado</Chip>
 *
 * `cuenta` va en seminegrita detrás del texto. Con `onQuitar` sale la «×», que
 * es un botón aparte: un botón no puede ir dentro de otro.
 */
interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  activo?: boolean;
  icono?: ReactNode;
  cuenta?: number | null;
  /** La cuenta en gris (la de «Más filtros»); por defecto, del color del chip. */
  cuentaTenue?: boolean;
  onQuitar?: () => void;
  quitarEtiqueta?: string;
  children: ReactNode;
}

const CAJA = 'inline-flex h-8 flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] border text-sm transition-colors';
const TONO = (activo: boolean) => (activo
  ? 'border-foreground/30 bg-muted text-foreground font-medium'
  : 'border-border bg-card text-muted-foreground hover:text-foreground');
const FOCO = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

export default function Chip({
  activo = false, icono, cuenta, cuentaTenue = false, onQuitar, quitarEtiqueta, children, className, type = 'button', ...resto
}: ChipProps) {
  const dentro = (
    <>
      {icono}
      {children}
      {typeof cuenta === 'number' && (
        <b className={cn('font-semibold tabular-nums', cuentaTenue && 'text-tenue')}>{cuenta}</b>
      )}
    </>
  );
  if (!onQuitar) {
    return (
      <button type={type} className={cn(CAJA, TONO(activo), 'px-2.5', FOCO, className)} {...resto}>
        {dentro}
      </button>
    );
  }
  return (
    <span className={cn(CAJA, TONO(activo), 'pl-2.5 pr-1', className)}>
      <button type={type} className={cn('inline-flex h-full items-center gap-1.5 rounded-[6px]', FOCO)} {...resto}>
        {dentro}
      </button>
      <button
        type="button"
        onClick={onQuitar}
        aria-label={quitarEtiqueta || 'Quitar filtro'}
        title="Quitar"
        className={cn('grid h-5 w-5 place-items-center rounded hover:bg-primary/10', FOCO)}
      >
        <X size={13} aria-hidden="true" />
      </button>
    </span>
  );
}
