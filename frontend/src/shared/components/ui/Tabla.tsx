import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '@/shared/lib/utils';

/**
 * TABLA (rediseño #1441). Las piezas de una tabla de datos, para no volver a
 * escribirla a mano con clases sueltas en cada pantalla.
 *
 *   <Tabla>
 *     <thead><tr><Th>Nombre</Th><Th numero>Importe</Th></tr></thead>
 *     <tbody><Fila><Td>Ana</Td><Td numero>120,00 €</Td></Fila></tbody>
 *   </Tabla>
 *
 * La cabecera (tamaño, color, fondo, sin mayúsculas) la pone la regla de
 * `index.css` para TODAS las tablas del contenido, también las antiguas; aquí
 * solo van las medidas: letra de 13,5, cabecera de 36 px, filas de 40 px, 14 px de margen a
 * los lados y 24 px en la primera columna (la del borde de la pantalla). Con `numero`, a la derecha y con
 * cifras de ancho fijo, para comparar entre filas.
 *
 * `envolver={false}` si la tabla ya vive dentro de algo con su propio scroll.
 */

interface TablaProps extends HTMLAttributes<HTMLTableElement> {
  envolver?: boolean;
}

export function Tabla({ className, envolver = true, children, ...resto }: TablaProps) {
  const tabla = (
    <table className={cn('w-full border-collapse text-[13.5px]', className)} {...resto}>
      {children}
    </table>
  );
  // `relative`: lo que va en absoluto dentro (el texto para lectores de pantalla)
  // queda recortado con la tabla y no ensancha la página.
  return envolver ? <div className="relative overflow-x-auto">{tabla}</div> : tabla;
}

interface ThProps extends ThHTMLAttributes<HTMLTableCellElement> {
  numero?: boolean;
}

export function Th({ className, numero = false, scope = 'col', ...resto }: ThProps) {
  return (
    <th
      scope={scope}
      className={cn('h-9 whitespace-nowrap px-3.5 text-left first:pl-6', numero && 'text-right', className)}
      {...resto}
    />
  );
}

interface TdProps extends TdHTMLAttributes<HTMLTableCellElement> {
  numero?: boolean;
}

export function Td({ className, numero = false, ...resto }: TdProps) {
  return (
    <td
      className={cn('h-10 whitespace-nowrap border-b border-border/60 px-3.5 first:pl-6', numero && 'text-right tabular-nums', className)}
      {...resto}
    />
  );
}

export function Fila({ className, ...resto }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn('transition-colors hover:bg-muted/40', className)} {...resto} />;
}
