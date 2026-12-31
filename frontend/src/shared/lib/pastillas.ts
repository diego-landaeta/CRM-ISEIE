/**
 * Pastillas de filtro como las de la propuesta (pasada 2): la elegida en gris
 * marcado, no en azul lleno. El azul queda para la acción principal de la pantalla.
 *
 * `RANGO_EN_GRIS` se pasa como `className` a `RangoRapido` mientras la pieza
 * siga pintando el atajo puesto en azul: afina solo el botón con `aria-pressed`.
 */
export const RANGO_EN_GRIS = '[&_[aria-pressed=true]]:border-border [&_[aria-pressed=true]]:bg-muted [&_[aria-pressed=true]]:text-foreground';

/** Un desplegable de filtro con forma de pastilla (32 de alto, como el resto de la fila). Su nombre va en la primera opción y en el `aria-label`. */
export const SELECT_PASTILLA = 'h-8 rounded-[7px] border border-border bg-card px-2.5 text-[13px] text-secundario';
