import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { CaretLeft } from '@phosphor-icons/react';
import { useCabecera } from '@/shared/components/layout/CabeceraContext';
import Iniciales from '@/shared/components/ui/Iniciales';
import { cn } from '@/shared/lib/utils';

/**
 * PageHeader — la cabecera de una pantalla.
 *
 * Ya no se pinta donde se la pone: se pinta arriba, en la barra del marco. Por
 * eso las 58 pantallas que ya la usaban no hay que tocarlas — siguen
 * escribiendo lo mismo y ahora sale en el sitio bueno, y con la misma forma en
 * todas.
 *
 * El motivo: el titulo vivia dentro del contenido, uno por pantalla y cada uno
 * a su manera. Con una cabecera arriba salia dos veces, y adaptar ochenta
 * ficheros a mano es exactamente lo que hace que la pantalla 40 no se parezca
 * a la 3.
 *
 * Fuera del marco —acceso, poner contrasena, formulario embebido— no hay barra
 * donde meterse, asi que se pinta como siempre.
 *
 * props:
 *  - title, subtitle, actions, breadcrumbs, className
 *  - backTo / backLabel: el enlace de vuelta de las pantallas que cuelgan de
 *    otra (las ocho de Configuracion). Dentro del marco es la flecha
 *    a la izquierda del titulo, la misma de las fichas.
 *  - detalle: un dato corto que SÍ se ve al lado del título, en gris (el día en
 *    «Hoy»). El subtítulo no se ve en la barra; este sí, y solo lo pone quien lo pide.
 *  - recorridoVolver: el ancla del recorrido guiado en ese enlace de vuelta.
 *  - alVolver, persona, estado: la cabecera de una FICHA (una venta, un cliente),
 *    con la misma forma que la del prospecto: la flecha, sus iniciales, el nombre
 *    y su estado en una píldora.
 */
export default function PageHeader({
  title,
  subtitle = null,
  detalle = null,
  actions = null,
  breadcrumbs = null,
  backTo = null,
  backLabel = 'Volver',
  recorridoVolver = undefined,
  alVolver = null,
  persona = null,
  estado = null,
  className = '',
}) {
  const ctx = useCabecera();
  const marcarOcupado = ctx?.marcarOcupado;

  // Le avisa a la barra de que esta pantalla trae titulo propio, para que no
  // saque ademas el del mapa de rutas. Se quita al salir de la pantalla.
  useEffect(() => {
    if (!marcarOcupado) return undefined;
    marcarOcupado(true);
    return () => marcarOcupado(false);
  }, [marcarOcupado]);

  const volver = backTo && (
    <Link
      to={backTo}
      data-recorrido={recorridoVolver}
      className="inline-flex min-h-8 items-center gap-1 -ml-1 px-1 rounded text-secundario font-medium text-muted-foreground hover:text-foreground transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40"
    >
      <CaretLeft size={16} aria-hidden="true" />
      {backLabel}
    </Link>
  );

  // La flecha de vuelta, una sola forma en todo el CRM: un botón a la altura del título.
  // Antes `backTo` iba en una línea aparte, encima, y no cuadraba con el nombre de debajo.
  const FLECHA = '-ml-2 grid h-8 w-8 flex-none place-items-center rounded-[7px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  const rotuloVolver = /^volver/i.test(backLabel) ? backLabel : `Volver a ${backLabel}`;
  const flecha = alVolver ? (
    <button
      type="button"
      onClick={alVolver}
      aria-label="Volver a la página anterior"
      title="Volver a la página anterior"
      className={FLECHA}
    >
      <CaretLeft size={18} aria-hidden="true" />
    </button>
  ) : backTo ? (
    <Link to={backTo} title={rotuloVolver} data-recorrido={recorridoVolver} className={FLECHA}>
      <CaretLeft size={18} aria-hidden="true" />
      <span className="sr-only">{backLabel}</span>
    </Link>
  ) : null;

  if (ctx) {
    // El hueco llega en el render siguiente al de la barra. Un fotograma sin
    // titulo se nota menos que el titulo saltando de sitio.
    if (!ctx.hueco) return null;

    return createPortal(
      <>
        {/* En el móvil el título no baja de 112px («Ingresos», «Facturas» caben enteros):
            si con los botones al lado quedaría más estrecho, bajan los botones. Con 160
            bajaban casi siempre y la cabecera ocupaba dos filas (23/12). */}
        <div className="min-w-0 flex-1 max-sm:min-w-28 sm:min-w-32">
          {breadcrumbs && (
            <div className="flex items-center gap-2 leading-none">
              {breadcrumbs}
            </div>
          )}
          {/* Rediseño #1441: en la barra, solo el título; el subtítulo, al pasar
              el ratón y para lectores de pantalla (la barra no se parte en dos). */}
          {/* Con detalle, título y dato en una línea, a 10 px (letra de 13, gris tenue). */}
          <div className={cn('flex min-w-0', flecha ? 'gap-1' : 'gap-2.5', flecha || persona || estado ? 'items-center' : 'items-baseline')}>
            {flecha}
            {persona && <Iniciales nombre={persona} neutro className="max-sm:hidden" />}
            <h1 className={cn('shrink-0 truncate text-base font-semibold leading-tight', flecha ? 'max-w-[calc(100%-2.25rem)]' : 'max-w-full')} title={typeof subtitle === 'string' ? subtitle : undefined}>{title}</h1>
            {estado && <span className="flex-none max-sm:hidden">{estado}</span>}
            {detalle && <span className={cn('min-w-0 truncate text-sm text-tenue max-[420px]:text-xs', persona && 'max-md:hidden')}>{detalle}</span>}
          </div>
          {subtitle && <p className="sr-only">{subtitle}</p>}
        </div>
        {actions && (
          // En el móvil, si no caben junto al título bajan debajo y se reparten en
          // líneas (Feedback: los atajos de fecha ensanchaban la página a 703px).
          // En el PC tampoco pueden pasar del ancho: si no caben junto al título,
          // se reparten en dos líneas a la derecha (Reportes, 18/11: a 1440 px los
          // atajos, las fechas y CSV/PDF sacaban la cabecera 470 px de la pantalla).
          // El título se queda con 8rem como poco y los botones con el resto.
          <div className="flex flex-shrink-0 flex-wrap items-center justify-end gap-1 sm:gap-2.5 max-sm:max-w-full max-sm:justify-start sm:min-w-0 sm:flex-shrink">
            {actions}
          </div>
        )}
      </>,
      ctx.hueco,
    );
  }

  // Sin marco: la cabecera de siempre.
  return (
    <div className={cn('flex flex-col sm:flex-row sm:items-center justify-between gap-4', className)}>
      <div className="min-w-0">
        {volver && <div className="mb-1">{volver}</div>}
        {breadcrumbs && <div className="mb-1">{breadcrumbs}</div>}
        {alVolver || estado ? (
          <div className="flex min-w-0 items-center gap-2.5">
            {alVolver && flecha}
            <h1 className="text-titulo truncate">{title}</h1>
            {estado}
          </div>
        ) : <h1 className="text-titulo truncate">{title}</h1>}
        {detalle && <p className="text-sm text-tenue">{detalle}</p>}
        {subtitle && (
          <p className="text-muted-foreground text-secundario mt-0.5 truncate">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
