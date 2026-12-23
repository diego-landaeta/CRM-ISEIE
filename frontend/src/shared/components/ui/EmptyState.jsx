import { cn } from '@/shared/lib/utils';

/**
 * EmptyState - Estado vacio reutilizable con direccion.
 *
 * props:
 *  - icon: componente Phosphor
 *  - title: titulo del estado vacio
 *  - description: texto secundario (opcional)
 *  - action: nodo opcional (boton o link)
 */
export default function EmptyState({ icon: Icon, title, description = null, action = null, className = '' }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-4 py-12 text-center', className)}>
      {Icon && (
        <div className="w-10 h-10 rounded-lg border border-border bg-card flex items-center justify-center mb-3">
          <Icon size={20} weight="regular" className="text-muted-foreground" />
        </div>
      )}
      {title && <h3 className="text-sm font-medium text-foreground mb-1">{title}</h3>}
      {description && (
        <p className="text-[13px] text-muted-foreground mb-4 max-w-sm">{description}</p>
      )}
      {action}
    </div>
  );
}
