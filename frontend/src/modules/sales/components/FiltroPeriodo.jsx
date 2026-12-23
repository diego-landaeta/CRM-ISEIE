import { useMemo } from 'react';
import { CalendarBlank } from '@phosphor-icons/react';

// El periodo de la pantalla de Ventas, elegido una sola vez.
//
// Antes cada tarjeta traia el suyo: «Cursos vendidos» en Hoy, «Programas mas
// vendidos» en historico, el equipo clavado al mes y la seccion de abajo con
// otro selector. Con cuatro periodos a la vez los numeros de la misma pantalla
// no se pueden comparar entre si.

const OPCIONES = [
  { k: 'hoy', label: 'Hoy' },
  { k: 'semana', label: 'Semana' },
  { k: 'mes', label: 'Mes' },
  { k: '90d', label: '90 días' },
  { k: 'ytd', label: 'Año en curso' },
  { k: 'all', label: 'Todo 2026' },
];

/** Los periodos que se entienden: lo demás que llegue por la dirección se ignora (#1194). */
export const CLAVES_PERIODO = OPCIONES.map((o) => o.k);

const iso = (d) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};

export function rangoDe(clave) {
  const hoy = new Date();
  if (clave === 'hoy') return { from: iso(hoy), to: iso(hoy) };
  if (clave === 'semana') {
    const l = new Date(hoy);
    l.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7)); // lunes
    return { from: iso(l), to: iso(hoy) };
  }
  if (clave === 'mes') return { from: iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), to: iso(hoy) };
  if (clave === '90d') return { from: iso(new Date(hoy.getTime() - 90 * 86400000)), to: iso(hoy) };
  if (clave === 'ytd') return { from: `${hoy.getFullYear()}-01-01`, to: iso(hoy) };
  return { from: '2026-01-01', to: iso(hoy) };
}

// Las metas son mensuales. Si el rango cae dentro de un mes, ese; si no, el
// mes en curso, que es lo unico que tiene sentido para una meta.
export function mesDe(from, to) {
  if (from && to && from.slice(0, 7) === to.slice(0, 7)) return from.slice(0, 7);
  // Si el rango cruza varios meses no hay «un» mes: el equipo pasa a histórico
  // en vez de enseñar el mes en curso, que no tiene nada que ver con lo que se
  // está mirando arriba.
  return 'all';
}

export default function FiltroPeriodo({ valor, onChange, desde, hasta, onFechas }) {
  const activo = !desde && !hasta;
  // Pasada 2: el mismo control que Por cobrar: un grupo de pastillas con lo elegido
  // en gris marcado (no en azul lleno) y las dos fechas de 28 de alto al lado.
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Periodo" className="inline-flex h-7 max-w-full overflow-x-auto rounded-md border border-border [scrollbar-width:none]">
        {OPCIONES.map((o, i) => {
          const puesto = activo && valor === o.k;
          return (
            <button
              key={o.k}
              type="button"
              aria-pressed={puesto}
              onClick={() => { onFechas('', ''); onChange(o.k); }}
              className={`shrink-0 whitespace-nowrap px-2.5 text-[13px] transition-colors ${i ? 'border-l border-border ' : ''}${
                puesto ? 'bg-muted font-medium text-foreground' : 'bg-card text-secundario hover:bg-muted'
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      <span className="inline-flex items-center gap-1 px-1 text-xs text-tenue">
        <CalendarBlank size={16} aria-hidden="true" /> o entre fechas
      </span>
      <input
        type="date" value={desde} onChange={(e) => onFechas(e.target.value, hasta)} aria-label="Desde"
        className="h-7 rounded-md border border-border bg-card px-2 text-[13px] text-secundario"
      />
      <input
        type="date" value={hasta} onChange={(e) => onFechas(desde, e.target.value)} aria-label="Hasta"
        className="h-7 rounded-md border border-border bg-card px-2 text-[13px] text-secundario"
      />
      {(desde || hasta) && (
        <button
          type="button" onClick={() => onFechas('', '')}
          className="h-7 rounded-md px-2 text-[13px] text-primary hover:underline"
        >
          Quitar
        </button>
      )}
    </div>
  );
}

// El rango que sale de todo lo anterior: las fechas a mano mandan sobre el boton.
export function useRango(clave, desde, hasta) {
  return useMemo(
    () => (desde && hasta ? { from: desde, to: hasta } : rangoDe(clave)),
    [clave, desde, hasta],
  );
}

// El periodo ya no se guarda aquí: vive en la dirección de Ventas, con los
// demás filtros (#1194). Ver `SalesPage`.
