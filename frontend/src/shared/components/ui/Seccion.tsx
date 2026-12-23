import { useId, type ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

/**
 * PANTALLA y SECCIÓN (rediseño, gemela de CRM#1441): la forma de todas las pantallas, la misma
 * de «Hoy» y de «Cobros».
 *
 *   <Pantalla>
 *     <PageHeader title="Contabilidad" actions={…} />
 *     <FranjaCifras etiqueta="…">…</FranjaCifras>
 *     <Seccion titulo="Ventas por vendedora" sinRelleno><Tabla>…</Tabla></Seccion>
 *   </Pantalla>
 *
 * `Pantalla` deshace el relleno del contenido: todo va de borde a borde, sin
 * tarjetas, separado por líneas finas. `Seccion` es un bloque de la pantalla:
 * título de 14 en seminegrita (16 px arriba, 6 abajo, 24 a los lados, como «Necesita tu atención» de Hoy) con su acción a la
 * derecha, y el contenido debajo. `sinRelleno` cuando lo de dentro ya llega al
 * borde (una tabla, una lista de filas). `Pantalla` ya lleva el margen de scroll de
 * lo que señala el recorrido guiado: la barra fija de arriba no lo tapa.
 */
export function Pantalla({ className, children, recorrido }: {
  className?: string;
  children: ReactNode;
  recorrido?: string;
}) {
  return (
    <div
      data-recorrido={recorrido}
      className={cn(
        '-mx-4 -mt-4 pb-8 lg:-mx-6 lg:-mt-5 [&_[data-recorrido]]:scroll-mt-40',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Seccion({ titulo, detalle, accion, sinRelleno = false, 'data-recorrido': recorrido, 'aria-label': etiqueta, className, children }: {
  titulo: ReactNode;
  /** Una línea gris debajo del título: qué cuenta o de dónde sale. */
  detalle?: ReactNode;
  accion?: ReactNode;
  sinRelleno?: boolean;
  /** El ancla del recorrido guiado: se escribe tal cual en la pantalla, que la prueba de los recorridos la busca en el código. */
  'data-recorrido'?: string;
  /** Si se da, nombra la sección en vez del título (lo que ya buscan algunas pruebas). */
  'aria-label'?: string;
  className?: string;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={etiqueta ? undefined : id} aria-label={etiqueta} data-recorrido={recorrido} className={cn('border-b border-border bg-card', className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 pb-1.5 pt-4 lg:px-6">
        <div className="min-w-0 flex-[1_1_12rem]">
          <h2 id={id} className="text-sm font-semibold">{titulo}</h2>
          {detalle && <p className="mt-0.5 text-[12.5px] text-muted-foreground">{detalle}</p>}
        </div>
        {accion && <div className="flex flex-wrap items-center gap-2 text-[13px]">{accion}</div>}
      </div>
      <div className={sinRelleno ? undefined : 'px-4 pb-4 lg:px-6'}>{children}</div>
    </section>
  );
}

/**
 * Dos secciones lado a lado en el PC (las gráficas), una debajo de otra en el móvil.
 * `proporcion` reparte el ancho (1-1, 1-2 o 2-1) y `desde` dice a partir de qué ancho van juntas.
 */
const COLUMNAS = {
  lg: { '1-1': 'lg:grid-cols-2', '1-2': 'lg:grid-cols-[1fr_2fr]', '2-1': 'lg:grid-cols-[2fr_1fr]' },
  xl: { '1-1': 'xl:grid-cols-2', '1-2': 'xl:grid-cols-[1fr_2fr]', '2-1': 'xl:grid-cols-[2fr_1fr]' },
} as const;
const LINEAS = {
  lg: 'max-lg:[&>section+section]:border-t lg:[&>section+section]:border-l',
  xl: 'max-xl:[&>section+section]:border-t xl:[&>section+section]:border-l',
} as const;
export function SeccionesLadoALado({ children, proporcion = '1-1', desde = 'lg' }: {
  children: ReactNode;
  proporcion?: '1-1' | '1-2' | '2-1';
  desde?: 'lg' | 'xl';
}) {
  return (
    <div className={cn('grid border-b border-border [&>section]:border-b-0 [&>section]:border-border', COLUMNAS[desde][proporcion], LINEAS[desde])}>
      {children}
    </div>
  );
}

/**
 * BLOQUES_PLANOS (pasada 3, gemela de CRM#1441): para pantallas que montan paneles
 * ya hechos. Cada hijo directo pasa a ser un bloque de borde a borde, separado por
 * una línea fina, sin caja, sin sombra y con el mismo relleno que `Seccion`. Así
 * no hay que tocar cada panel para que la pantalla tenga una sola forma.
 */
export const BLOQUES_PLANOS =
  '[&>*]:m-0 [&>*]:rounded-none [&>*]:border-0 [&>*]:border-b [&>*]:border-border [&>*]:bg-transparent [&>*]:shadow-none '
  + '[&>*]:px-4 [&>*]:py-5 lg:[&>*]:px-6 '
  // Dentro de cada bloque tampoco hay cajas: las cifras sueltas quedan como en
  // la franja (texto sobre el fondo) y las etiquetas, sin mayúsculas forzadas.
  + '[&>*_.rounded-lg.border]:rounded-none [&>*_.rounded-lg.border]:border-0 [&>*_.rounded-lg.border]:bg-transparent [&>*_.rounded-lg.border]:shadow-none [&>*_.rounded-lg.border]:px-0 '
  + '[&>*_.rounded-xl.border]:rounded-none [&>*_.rounded-xl.border]:border-0 [&>*_.rounded-xl.border]:bg-transparent [&>*_.rounded-xl.border]:shadow-none [&>*_.rounded-xl.border]:px-0 '
  + '[&>*_.uppercase]:normal-case [&>*_.uppercase]:tracking-normal';
