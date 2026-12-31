import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CaretDown, PushPin } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/shared/hooks/useToast';
import { cn } from '@/shared/lib/utils';

/*
  LO FIJADO ARRIBA Y LAS PANTALLAS DE CADA ENTRADA (Diego, 30/12/2026: «que esté a
  la vista, no es ocultar todo lo del menú, pero sí poder que esté al tope»).

  El menú corto (#1441) dejó muchas pantallas como pestañas dentro de su página, y
  desde el menú no se veía que existían. Dos cosas:
    · una entrada con varias pantallas lleva una flecha que las enseña debajo;
    · cualquier pantalla se puede FIJAR: sale la primera del menú, para esa
      persona, en todos sus ordenadores (`user_views.notes.menu_fijado`).

  Fijar no da acceso ni quita nada de su sitio: lo fijado se busca entre las
  entradas que esa persona ya ve, así que una pantalla que deja de tener se va sola.
*/

/** La dirección que identifica una pantalla, o null si no se puede abrir. */
const claveDe = (p) => (p?.to && !p.href && !p.comingSoon ? p.to : null);

/** Las pantallas que se pueden abrir de una entrada del menú. */
export function pantallasDe(entrada) {
  return entrada.paginas.filter(claveDe);
}

/** Lo fijado, en su orden, con la pantalla y la entrada de la que sale. */
export function resolverFijadas(fijadas, entradas) {
  const todas = new Map();
  for (const entrada of entradas) {
    for (const pagina of pantallasDe(entrada)) {
      if (!todas.has(pagina.to)) todas.set(pagina.to, { pagina, entrada });
    }
  }
  return (fijadas || []).map((to) => todas.get(to)).filter(Boolean);
}

/** Quien de Facturación solo tiene la suya (tutores redactores, colaboradores) lee «Mi factura». */
export function nombreDeLaEntrada({ item, paginas }) {
  return paginas.length === 1 && paginas[0].to === '/mi-factura' ? paginas[0].label : item.label;
}

/** «Dashboard» hay dos (Hoy y Dinero): fuera de su bloque se dice cuál es. */
export function nombreFijada({ pagina, entrada }) {
  if (entrada.item.sinPestanas || pantallasDe(entrada).length === 1) return nombreDeLaEntrada(entrada);
  return pagina.label === 'Dashboard' ? (pagina.pestana || entrada.item.label) : pagina.label;
}

/** Lo que esta persona tiene fijado, y cómo cambiarlo. Lo último que se fija va lo primero. */
export function useMenuFijado() {
  const { user, view, refreshUser } = useAuth();
  const guardadas = view?.menu_fijado;
  const [fijadas, setFijadas] = useState(() => guardadas || []);
  const ultimas = useRef(fijadas);
  const enCamino = useRef(0);
  const cola = useRef(Promise.resolve());

  // Mientras hay un guardado en camino manda lo de pantalla, no lo que llegue de antes.
  useEffect(() => {
    if (enCamino.current > 0) return;
    ultimas.current = guardadas || [];
    setFijadas(ultimas.current);
  }, [guardadas]);

  const alternar = useCallback((to) => {
    if (!user?.id) return;
    const antes = ultimas.current;
    const ahora = antes.includes(to) ? antes.filter((x) => x !== to) : [to, ...antes];
    ultimas.current = ahora;
    setFijadas(ahora);
    enCamino.current += 1;
    // En cola: cada guardado manda la lista entera y el último tiene que llegar el último.
    cola.current = cola.current.then(async () => {
      let bien = true;
      try {
        await client.patch(`/users/${user.id}/views`, { menu_fijado: ahora });
      } catch {
        bien = false;
      }
      enCamino.current -= 1;
      if (enCamino.current > 0) return;
      if (!bien) {
        ultimas.current = guardadas || [];
        setFijadas(ultimas.current);
        toast({ title: 'No se pudo guardar', description: 'El menú se queda como estaba.', variant: 'destructive' });
        return;
      }
      await refreshUser?.();
    });
  }, [user?.id, guardadas, refreshUser]);

  return { fijadas, alternar };
}

const BOTON = 'flex h-6 w-6 items-center justify-center rounded-md text-tenue transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** La chincheta: al pasar por encima; si está fijada, siempre a la vista. */
export function BotonFijar({ nombre, fijada, onClick }) {
  const texto = fijada ? `Quitar «${nombre}» de arriba` : `Fijar «${nombre}» arriba`;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={texto}
      title={texto}
      className={cn(BOTON, 'opacity-0 focus-visible:opacity-100 group-hover/fila:opacity-100 [@media(hover:none)]:opacity-100')}
    >
      <PushPin size={14} weight={fijada ? 'fill' : 'regular'} aria-hidden="true" />
    </button>
  );
}

const ABIERTAS_KEY = 'crm-menu-pantallas-v1';
const leerAbiertas = () => {
  try { return JSON.parse(localStorage.getItem(ABIERTAS_KEY)) || {}; } catch { return {}; }
};

/**
 * Una fila del menú del PC con lo suyo a la derecha: la flecha si guarda varias
 * pantallas (se abren debajo, cada una con su chincheta) o la chincheta si es una sola.
 */
export function FilaDelMenu({ entrada, pathname, fijadas, alternar, abiertaDeSerie = false, onNavigate, children }) {
  const clave = `${entrada.seccion.label}›${entrada.item.label}`;
  const [abierta, setAbierta] = useState(() => leerAbiertas()[clave] ?? abiertaDeSerie);
  const nombre = nombreDeLaEntrada(entrada);
  const pantallas = pantallasDe(entrada);
  if (pantallas.length === 0) return children;

  const variasPantallas = pantallas.length > 1 && !entrada.item.sinPestanas;
  const desplegar = () => {
    setAbierta(!abierta);
    try { localStorage.setItem(ABIERTAS_KEY, JSON.stringify({ ...leerAbiertas(), [clave]: !abierta })); } catch { /* sin memoria, se abre igual */ }
  };

  return (
    <div>
      <div className="group/fila relative [&>a]:pr-9">
        {children}
        <span className="absolute right-1.5 top-1">
          {variasPantallas ? (
            <button
              type="button"
              onClick={desplegar}
              aria-expanded={abierta}
              aria-label={`Pantallas de ${nombre}`}
              title={abierta ? 'Recoger' : `Ver las ${pantallas.length} pantallas`}
              className={BOTON}
            >
              <CaretDown size={14} aria-hidden="true" className={cn('transition-transform duration-150', !abierta && '-rotate-90')} />
            </button>
          ) : (
            <BotonFijar nombre={nombre} fijada={fijadas.includes(pantallas[0].to)} onClick={() => alternar(pantallas[0].to)} />
          )}
        </span>
      </div>
      {variasPantallas && abierta && (
        <ul className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2.5">
          {pantallas.map((p) => {
            const aqui = pathname === (p.irA || p.to) || pathname === p.to;
            const suNombre = p.label === 'Dashboard' ? (p.pestana || p.label) : p.label;
            return (
              <li key={p.to} className="group/fila relative">
                <Link
                  to={p.irA || p.to}
                  onClick={onNavigate}
                  aria-current={aqui ? 'page' : undefined}
                  className={cn(
                    'flex h-8 items-center rounded-md pl-2 pr-9 text-sm transition-colors hover:bg-lienzo/70 hover:text-foreground',
                    aqui ? 'font-medium text-foreground' : 'text-muted-foreground',
                  )}
                >
                  <span className="truncate">{suNombre}</span>
                </Link>
                <span className="absolute right-1.5 top-1">
                  <BotonFijar nombre={suNombre} fijada={fijadas.includes(p.to)} onClick={() => alternar(p.to)} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
