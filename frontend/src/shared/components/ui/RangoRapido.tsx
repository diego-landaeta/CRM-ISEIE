import { useMemo } from 'react';
import { tonoElegido } from '@/shared/components/ui/Segmentado';

/**
 * Los atajos de fecha: hoy, ayer, esta semana, este mes, mes pasado.
 *
 * Diego lo ha pedido TRES veces en cuatro dias --la cola de facturacion el 11,
 * Facturacion el 14, y otra vez el 14 sin decir la pantalla--. Que se repita
 * asi no significa que haya tres tareas: significa que falta en todas partes.
 * Por eso esto es UN componente y no un bloque de botones copiado en cada
 * pantalla; si se hace por sitio, acabaran siendo cinco atajos con cinco
 * comportamientos distintos.
 *
 * NO TOCA EL BACKEND. Rellena los mismos `desde`/`hasta` que la pantalla ya
 * tenia, asi que cualquier listado que ya filtre por rango lo acepta sin
 * cambiar una linea de servidor.
 *
 * Las fechas se calculan en la ZONA DEL NAVEGADOR y se mandan como
 * `YYYY-MM-DD`. Nada de `toISOString()`, que pasa por UTC: a las 23:00 en
 * España «hoy» saldria como el dia siguiente, y el usuario veria una lista
 * vacia sin entender por que.
 */

export type Rango = { from: string; to: string };

/** `YYYY-MM-DD` de una fecha local, sin pasar por UTC. */
function iso(d: Date): string {
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

/**
 * El rango de un atajo, sin pintar nada. Lo usa quien necesita abrir con un
 * periodo puesto —Ingresos abre en «este mes»— sin copiarse la cuenta.
 */
export function rangoDe(clave: string): Rango {
  return calcular(clave);
}

function calcular(clave: string): Rango {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);

  if (clave === 'hoy') return { from: iso(hoy), to: iso(hoy) };

  if (clave === 'ayer') {
    const a = new Date(hoy); a.setDate(a.getDate() - 1);
    return { from: iso(a), to: iso(a) };
  }

  // El lunes de esta semana. La semana empieza en LUNES: en España nadie
  // cuenta de domingo a sabado, y getDay() devuelve 0 para el domingo, de ahi
  // el ajuste.
  const lunes = new Date(hoy);
  lunes.setDate(lunes.getDate() - (lunes.getDay() === 0 ? 6 : lunes.getDay() - 1));

  if (clave === 'semana') return { from: iso(lunes), to: iso(hoy) };

  if (clave === 'semana_pasada') {
    // Diego: «semana pasada, que es LA SEMANA PASADA, no los 7 dias desde hoy».
    // Es una semana CERRADA, de lunes a domingo, igual que «mes pasado» es un
    // mes cerrado. Contar siete dias hacia atras mezclaria media semana de
    // esta con media de la otra, y entonces el numero no es comparable con
    // nada: ni con esta semana, ni con la misma semana del mes que viene.
    const lunesPasado = new Date(lunes); lunesPasado.setDate(lunesPasado.getDate() - 7);
    const domingoPasado = new Date(lunes); domingoPasado.setDate(domingoPasado.getDate() - 1);
    return { from: iso(lunesPasado), to: iso(domingoPasado) };
  }

  // Del 1 de enero a hoy. Solo sale donde se pide con `esteAno` (`SelectorPeriodo`).
  if (clave === 'ano') return { from: iso(new Date(hoy.getFullYear(), 0, 1)), to: iso(hoy) };

  if (clave === 'mes') {
    return { from: iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), to: iso(hoy) };
  }

  // Mes pasado: del 1 al ULTIMO dia, no hasta hoy. «El mes pasado» es un mes
  // cerrado; si terminara hoy, en dia 3 enseñaria tres dias y parecerian pocos.
  const primeroDelPasado = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  const ultimoDelPasado = new Date(hoy.getFullYear(), hoy.getMonth(), 0);
  return { from: iso(primeroDelPasado), to: iso(ultimoDelPasado) };
}

export const ATAJOS: { clave: string; texto: string }[] = [
  { clave: 'hoy', texto: 'Hoy' },
  { clave: 'ayer', texto: 'Ayer' },
  { clave: 'semana', texto: 'Esta semana' },
  { clave: 'semana_pasada', texto: 'Semana pasada' },
  { clave: 'mes', texto: 'Este mes' },
  { clave: 'pasado', texto: 'Mes pasado' },
];

export const ESTE_ANO = { clave: 'ano', texto: 'Este año' };

export default function RangoRapido({
  valor,
  alElegir,
  className = '',
  desdeSiempre = false,
}: {
  valor: Rango;
  alElegir: (r: Rango) => void;
  className?: string;
  /**
   * Un primer atajo «Desde siempre»: sin fecha de inicio ni de fin. Solo donde
   * lo que se mira llega poco a poco y el mes en curso sale casi vacío —el
   * panel de Feedback, #242: «predefinida la opción de desde siempre»—.
   */
  desdeSiempre?: boolean;
}) {
  // Cual esta puesto. Se compara con lo que habria calculado cada atajo, asi
  // que tambien se enciende si las fechas se escribieron a mano y coinciden
  // --que es lo correcto: lo que importa es el rango, no como se puso--.
  const activo = useMemo(() => {
    if (!valor?.from || !valor?.to) return null;
    const hit = ATAJOS.find((a) => {
      const r = calcular(a.clave);
      return r.from === valor.from && r.to === valor.to;
    });
    return hit ? hit.clave : null;
  }, [valor?.from, valor?.to]);

  const sinFechas = !valor?.from && !valor?.to;
  // Lo elegido, en gris marcado y no en el azul de la acción principal (pasada 2).
  // Un solo grupo con un borde: seis botones con su caja en cada pantalla eran ruido.
  const clase = (puesto: boolean) => `h-full flex-none whitespace-nowrap px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${tonoElegido(puesto)}`;

  return (
    <div className={`sin-barra inline-flex h-8 max-w-full max-sm:max-w-[calc(100vw-2rem)] flex-none divide-x divide-border overflow-x-auto rounded-[7px] border border-border bg-card ${className}`} role="group" aria-label="Atajos de fecha">
      {desdeSiempre && (
        <button type="button" aria-pressed={sinFechas} onClick={() => alElegir({ from: '', to: '' })}
          title="Todo, sin fecha de inicio ni de fin" className={clase(sinFechas)}>
          Desde siempre
        </button>
      )}
      {ATAJOS.map((a) => {
        const puesto = activo === a.clave;
        // Se dice el periodo exacto que coge. Viene del de Ingresos, y es buena
        // idea: «Semana pasada» no significa lo mismo para todo el mundo, y con
        // dinero delante conviene que no haya que adivinarlo.
        const r = calcular(a.clave);
        return (
          <button
            key={a.clave}
            type="button"
            aria-pressed={puesto}
            onClick={() => alElegir(puesto ? { from: '', to: '' } : calcular(a.clave))}
            title={puesto ? 'Quitar este filtro' : `${r.from} → ${r.to}`}
            className={clase(puesto)}
          >
            {a.texto}
          </button>
        );
      })}
    </div>
  );
}
