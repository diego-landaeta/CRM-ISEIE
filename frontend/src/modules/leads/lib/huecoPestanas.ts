import { createContext } from 'react';

/**
 * El sitio, dentro de la fila de pestañas de Prospectos, donde la lista pone
 * las suyas (Lista / Equipo). Así hay una sola fila de pestañas y no dos.
 * Sin él (en una prueba, o fuera del layout), la lista las pinta debajo.
 */
export const HuecoPestanas = createContext<HTMLElement | null>(null);
