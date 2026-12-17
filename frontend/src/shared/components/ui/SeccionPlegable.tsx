import { useState, type ReactNode } from 'react';
import { CaretDown, CaretRight } from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';

/**
 * Un bloque de una ficha (prospecto, cliente…): título que se pliega y, debajo, su
 * contenido. Van uno debajo de otro, separados por líneas finas y sin tarjeta
 * alrededor: la columna entera es la tarjeta.
 *
 *   <SeccionPlegable titulo="Contacto"><ListaDatos filas={[['Teléfono', '+34…']]} /></SeccionPlegable>
 *
 * Medidas: título de 13 px en negrita con 12 px arriba y abajo y 22 px a los lados;
 * el contenido, 4 px arriba y 16 abajo. `accion` va a la derecha del título (un
 * «Editar») y no pliega al pulsarla. `data-recorrido` es el ancla del recorrido guiado
 * (escrita tal cual, para que la prueba de los recorridos la encuentre): va en la
 * sección, que se ve aunque esté plegada.
 */
export default function SeccionPlegable({
  titulo, abierta: abiertaAlEmpezar = true, accion, 'data-recorrido': recorrido, className, children,
}: {
  titulo: ReactNode;
  abierta?: boolean;
  accion?: ReactNode;
  'data-recorrido'?: string;
  className?: string;
  children?: ReactNode;
}) {
  const [abierta, setAbierta] = useState(abiertaAlEmpezar);
  const Flecha = abierta ? CaretDown : CaretRight;
  return (
    <section className={className} data-recorrido={recorrido}>
      <h3 className="flex items-center gap-2 border-b border-border/60 pr-[22px] text-[13px] font-semibold">
        <button
          type="button"
          onClick={() => setAbierta((v) => !v)}
          aria-expanded={abierta}
          className="flex min-w-0 flex-1 items-center gap-2 py-3 pl-[22px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <Flecha size={16} className="flex-shrink-0 text-tenue" aria-hidden="true" />
          <span className="truncate">{titulo}</span>
        </button>
        {accion}
      </h3>
      {abierta && <div className="border-b border-border/60 px-[22px] pb-4 pt-1">{children}</div>}
    </section>
  );
}

/** Dato y valor en dos columnas, la etiqueta en gris: «Teléfono   +34 612…». */
export function ListaDatos({ filas, className }: { filas: Array<[ReactNode, ReactNode] | null | false | undefined>; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[104px_1fr] gap-y-2 text-[13px]', className)}>
      {filas.filter(Boolean).map((f, i) => {
        const [etiqueta, valor] = f as [ReactNode, ReactNode];
        return (
          <div key={i} className="contents">
            <dt className="text-tenue">{etiqueta}</dt>
            <dd className="min-w-0 break-words">{valor}</dd>
          </div>
        );
      })}
    </dl>
  );
}
