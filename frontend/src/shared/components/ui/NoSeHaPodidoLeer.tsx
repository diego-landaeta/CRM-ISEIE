import { Button } from './button';

/**
 * El aviso de una lista que no se ha podido leer, con su «Reintentar». Va en lugar de la lista
 * vacía: con la red cortada, «No hay nada» no es verdad.
 */
export default function NoSeHaPodidoLeer({ que, onReintentar }: { que: string; onReintentar: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-4 text-sm lg:px-6">
      <p className="min-w-0 flex-1">No se han podido leer {que}. Comprueba la conexión y vuelve a intentarlo.</p>
      <Button type="button" variant="outline" size="sm" onClick={() => onReintentar()}>Reintentar</Button>
    </div>
  );
}
