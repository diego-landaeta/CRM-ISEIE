import { lazy, Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import { List } from '@phosphor-icons/react';
import { tituloDeRuta } from '@/shared/lib/rutasTitulos';
import { cn } from '@/shared/lib/utils';
import { useCabecera } from './CabeceraContext';
import BotonRecorrido from './BotonRecorrido';

const NotificationsBell = lazy(() => import('./NotificationsBell'));
const BotonTelefono = lazy(() => import('@/modules/zadarma/components/BotonTelefono'));

/**
 * La cabecera: donde estoy, en que marca, y que puedo hacer aqui.
 *
 * No existia. Cada pantalla dibujaba su propio titulo dentro del contenido,
 * cada una a su manera, y no habia ninguna barra arriba — por eso al bajar por
 * una tabla larga se perdia la referencia de donde estabas.
 *
 * El titulo sale de dos sitios, en este orden:
 *
 *  1. Lo que pinta la pantalla con `PageHeader` en el hueco de aqui, que es lo
 *     mas concreto — puede llevar el nombre del cliente que se esta viendo.
 *  2. Si la pantalla no trae cabecera, el mapa de rutas: el mismo que nombra la
 *     pestana del navegador, asi que una pantalla no se llama de dos formas.
 *
 * Las acciones de la pantalla suben aqui. Antes competian con el titulo en una
 * fila dentro del contenido; arriba estan siempre en el mismo sitio, se vea la
 * pantalla que se vea.
 */
export default function Topbar({ onAbrirMenu, className }) {
  const { pathname } = useLocation();
  const ctx = useCabecera();
  const ocupado = !!ctx?.ocupado;
  const titulo = tituloDeRuta(pathname);

  return (
    <header
      className={cn(
        'sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur',
        'supports-[backdrop-filter]:bg-background/80',
        className,
      )}
    >
      {/* En el móvil, dos filas: arriba menú, selector y campana; debajo, a
          todo el ancho, el título y los botones de la pantalla. En una sola
          fila no cabían a 390 px: el selector se montaba encima de «Nuevo» y
          el título se quedaba en una letra (visto en la prueba de la #106). */}
      <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 sm:flex-nowrap lg:px-6 xl:px-8">
        {/* En movil el menu se abre desde aqui: es donde se busca. */}
        <button
          type="button"
          onClick={onAbrirMenu}
          aria-label="Abrir menú"
          className="lg:hidden -ml-1 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md border border-border hover:bg-muted"
        >
          <List size={18} weight="regular" />
        </button>

        {/* El hueco que usa `PageHeader`. Va siempre montado —aunque no se vea—
            para que la pantalla lo encuentre en cuanto se pinta. */}
        <div
          ref={ctx?.registrarHueco}
          /* `flex-wrap` en el móvil: si los botones no caben junto al título, bajan a
             otra línea. Sin él se comían todo el ancho y el título se quedaba en 0 px
             (Ventas, Feedback, Tareas: tres botones). */
          className={cn('min-w-0 flex-wrap items-center gap-3 sm:flex-nowrap', ocupado ? 'order-last flex basis-full sm:order-none sm:flex-1 sm:basis-auto' : 'hidden')}
        />

        {/* Pantalla sin cabecera propia: el nombre de la ruta.
            Si la ruta no esta en el mapa —un enlace roto, un 404— no se pinta
            un <h1> vacio: la pantalla ya trae el suyo y saldrian dos. */}
        {!ocupado && (
          <div className="order-last min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-auto">
            {titulo && (
              <h1 className="truncate text-base font-semibold leading-tight">{titulo}</h1>
            )}
          </div>
        )}

        {/* ISEIE es una sola empresa: no hay selector de campus como en el 360.
            En el móvil, en su sitio, el logo (el que había en la barra de antes). */}
        <div className="ml-auto flex items-center lg:hidden sm:ml-0">
          <img src="/iseie-logo-color.png" alt="ISEIE" className="h-6 w-auto object-contain dark:hidden" />
          <img src="/iseie-logo.png" alt="ISEIE" className="hidden h-6 w-auto object-contain dark:block" />
        </div>

        {/* La campana estaba al fondo del menu lateral, junto al usuario. Aqui
            arriba es donde se busca, y se ve sin desplegar nada. */}
        <div className="flex flex-shrink-0 items-center gap-1.5">
          {/* «Recorrido» (CRM#1012): el de esta pantalla y el general según el
              rol. Siempre aquí, en todas las pantallas; ninguno se abre solo. */}
          <BotonRecorrido />
          <Suspense fallback={null}>
            <BotonTelefono />
          </Suspense>
          <Suspense fallback={null}>
            <NotificationsBell />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
