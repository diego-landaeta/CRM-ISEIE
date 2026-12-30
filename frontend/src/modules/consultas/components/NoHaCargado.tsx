import { ArrowsClockwise, WarningCircle } from '@phosphor-icons/react';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';

/** Lo que se enseña si falla la carga (#1307): no es «no hay nada», es que no se sabe. */
export default function NoHaCargado({ titulo, motivo, onReintentar }: { titulo: string; motivo: string; onReintentar: () => void }) {
  return (
    <div role="alert">
      <EmptyState icon={WarningCircle} title={titulo} description={motivo}
        action={(
          <Button variant="outline" size="sm" onClick={onReintentar}>
            <ArrowsClockwise size={14} weight="bold" className="mr-1.5" aria-hidden /> Reintentar
          </Button>
        )} />
    </div>
  );
}
