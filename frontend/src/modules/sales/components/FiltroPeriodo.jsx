import { useMemo } from 'react';
import EntreFechas from '@/shared/components/ui/EntreFechas';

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

/**
 * El periodo en UN desplegable, como en Ingresos y Facturas (rediseño #1030): los seis
 * botones con las dos fechas al lado partían en dos la fila de filtros a 1280 px.
 * Con «Elegir fechas» salen las dos casillas, partiendo del periodo que ya había.
 */
export default function FiltroPeriodo({ valor, onChange, desde, hasta, onFechas }) {
  const conFechas = Boolean(desde || hasta);
  function elegir(clave) {
    if (clave === 'fechas') {
      const r = rangoDe(valor);
      onFechas(r.from, r.to);
      return;
    }
    onFechas('', '');
    onChange(clave);
  }
  return (
    <div className="flex flex-none items-center gap-2">
      <select
        aria-label="Periodo" value={conFechas ? 'fechas' : valor} onChange={(e) => elegir(e.target.value)}
        className="h-8 min-w-0 rounded-md max-sm:rounded-full border border-border bg-card px-2 text-sm"
      >
        {OPCIONES.map((o) => <option key={o.k} value={o.k}>{o.label}</option>)}
        <option value="fechas">Elegir fechas</option>
      </select>
      {conFechas && (
        <EntreFechas desde={desde} hasta={hasta}
          onDesde={(d) => onFechas(d, hasta)}
          onHasta={(d) => onFechas(desde, d)} />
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
