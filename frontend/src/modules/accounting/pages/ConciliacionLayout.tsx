import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { LockKey } from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import usePermission from '@/shared/hooks/usePermission';
import { rutaPermitida } from '@/shared/components/layout/Sidebar';
import EmptyState from '@/shared/components/ui/EmptyState';
import { soloLoSuyo } from '@/shared/lib/roles';
import { cn } from '@/shared/lib/utils';
import { PESTANAS_CONCILIACION } from '../lib/pestanasConciliacion';

/*
  Finanzas › Conciliación (CRM#905): lo que está cobrado y facturado pero sin
  enlazar. Cada pestaña es una pantalla (Facturas y cobros; los cargos de
  Stripe, CRM#906). Las pestañas van dentro de la pantalla, no en una segunda
  barra: Finanzas ya tiene la suya arriba y dos barras seguidas confunden (#79).
*/

/**
 * «Facturas y cobros» es de administración: el servidor se la niega a quien solo ve lo suyo
 * (`alcanceComercial`), aunque tenga «Anular y abonar», que desde el 19/11 también es de las gestoras.
 */
const esLaDeFacturas = (ruta: string) => ruta.replace(/\/$/, '').endsWith('/conciliacion/facturas');
export function sinFacturasYCobros(user: unknown) { return soloLoSuyo(user as Parameters<typeof soloLoSuyo>[0]); }

/** Las que puede abrir quien mira. Sin el mapa de permisos aún, todas. */
function usePestanas() {
  const { can } = usePermission();
  const { permissions, user } = useAuth() as { permissions?: Record<string, boolean> | null; user?: unknown };
  const suyas = PESTANAS_CONCILIACION.filter((p) => !(esLaDeFacturas(p.to) && sinFacturasYCobros(user)));
  return permissions ? suyas.filter((p) => rutaPermitida(p.to, can)) : suyas;
}

/** `/accounting/conciliacion` a secas: la primera pestaña que puede abrir. */
export function ConciliacionInicio() {
  const pestanas = usePestanas();
  return <Navigate to={(pestanas[0] || PESTANAS_CONCILIACION[0]).to} replace />;
}

export default function ConciliacionLayout() {
  const pestanas = usePestanas();
  const { user } = useAuth() as { user?: unknown };
  const { pathname } = useLocation();
  if (esLaDeFacturas(pathname) && sinFacturasYCobros(user)) {
    return (
      <EmptyState icon={LockKey} title="No tienes acceso a esta pantalla"
        description="La conciliación de facturas y cobros es de administración." />
    );
  }
  return (
    <div>
      {pestanas.length > 1 && (
        <nav aria-label="Conciliación" className="-mx-4 -mt-4 flex gap-0.5 overflow-x-auto overflow-y-hidden border-b border-border bg-card px-1.5 text-sm font-medium sin-barra lg:-mx-6 lg:-mt-5 lg:px-3.5">
          {pestanas.map((p) => (
            <NavLink key={p.to} to={p.to}
              className={({ isActive }) => cn(
                '-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                isActive ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}>
              {p.label}
            </NavLink>
          ))}
        </nav>
      )}
      {/* Cada pestaña es una `Pantalla`, que sube lo que mide el relleno: se le devuelve
          aquí, o tapaba la parte baja de las pestañas. */}
      <div className={pestanas.length > 1 ? 'pt-4 lg:pt-5' : undefined}><Outlet /></div>
    </div>
  );
}
