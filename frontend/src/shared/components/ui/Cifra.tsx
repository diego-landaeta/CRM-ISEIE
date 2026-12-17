import type { ComponentType, ReactNode } from 'react';
import type { IconProps } from '@phosphor-icons/react';
import { CifraFranja, FranjaCifras } from './FranjaCifras';
import type { TonoCifra } from './FranjaCifras';

/**
 * Una cifra de cabecera: etiqueta, número y una línea que lo explica.
 *
 * Desde la pasada 2 del rediseño (G1) pinta por dentro `CifraFranja`, la de Hoy:
 * una sola forma de enseñar un número en todo el CRM, sin caja ni icono. Se
 * conserva la firma para no tocar cada pantalla; `icon` se acepta y ya no se pinta.
 */

export type { TonoCifra };

export function Cifra({
  etiqueta, valor, detalle, tono = 'neutro', onClick, activo,
}: {
  icon?: ComponentType<IconProps>;
  etiqueta: string;
  /** Un número, o ya formateado (importes, porcentajes). */
  valor: number | string;
  detalle: string;
  tono?: TonoCifra;
  onClick?: () => void;
  activo?: boolean;
}) {
  // Las que filtran son botones de verdad; las que no, no lo fingen.
  return (
    <CifraFranja
      titulo={etiqueta}
      cifra={valor}
      detalle={detalle}
      tono={tono}
      onClick={onClick}
      activo={onClick ? !!activo : undefined}
    />
  );
}

/**
 * La fila de cifras: desde la pasada 2, la misma `FranjaCifras` de borde a borde.
 */
export function FilaDeCifras({ children, etiqueta = 'Cifras' }: { children: ReactNode; etiqueta?: string }) {
  // Dentro del contenido lleva raya arriba y abajo: es una banda, no una caja.
  return <FranjaCifras etiqueta={etiqueta} className="border-t">{children}</FranjaCifras>;
}

export default Cifra;
