import { useState } from 'react';
import { ATAJOS, ESTE_ANO, rangoDe, type Rango } from './RangoRapido';

const CAMPO = 'h-8 min-w-0 rounded-md max-sm:rounded-full border border-border bg-card px-2 text-[13px]';

/**
 * El periodo en UN desplegable: los mismos atajos que `RangoRapido` y, con
 * «Elegir fechas», las dos casillas. Para las filas de filtros donde las fechas
 * y seis botones sueltos ocupaban más que el resto de la fila.
 */
export default function SelectorPeriodo({ valor, alElegir, id, esteAno = false, obligatorio = false }: {
  valor: Rango;
  alElegir: (r: Rango) => void;
  /** Prefijo de los `id` de las casillas: `<id>-desde` y `<id>-hasta`. */
  id: string;
  /** Añade «Este año», del 1 de enero a hoy. */
  esteAno?: boolean;
  /** Sin «Cualquier fecha»: la pantalla necesita un periodo. */
  obligatorio?: boolean;
}) {
  const [aMano, setAMano] = useState(false);
  const hayFechas = Boolean(valor.from || valor.to);
  const atajos = esteAno ? [...ATAJOS, ESTE_ANO] : ATAJOS;
  const atajo = atajos.find((a) => {
    const r = rangoDe(a.clave);
    return r.from === valor.from && r.to === valor.to;
  });
  const elegido = aMano || (hayFechas && !atajo) || (obligatorio && !hayFechas) ? 'fechas' : (atajo?.clave ?? '');

  function cambiar(clave: string) {
    setAMano(clave === 'fechas');
    // «Elegir fechas» parte del periodo que ya había: se retoca, no se empieza de cero.
    if (clave !== 'fechas') alElegir(clave ? rangoDe(clave) : { from: '', to: '' });
  }

  return (
    <>
      <select aria-label="Periodo" value={elegido} onChange={(e) => cambiar(e.target.value)} className={CAMPO}>
        {!obligatorio && <option value="">Cualquier fecha</option>}
        {atajos.map((a) => <option key={a.clave} value={a.clave}>{a.texto}</option>)}
        <option value="fechas">Elegir fechas</option>
      </select>
      {elegido === 'fechas' && (
        <div className="flex min-w-0 items-center gap-2 text-[13px]">
          <label htmlFor={`${id}-desde`} className="sr-only">Desde</label>
          <input id={`${id}-desde`} type="date" value={valor.from} max={valor.to || undefined}
            onChange={(e) => alElegir({ ...valor, from: e.target.value })} className={CAMPO} />
          <span aria-hidden="true" className="text-muted-foreground">a</span>
          <label htmlFor={`${id}-hasta`} className="sr-only">Hasta</label>
          <input id={`${id}-hasta`} type="date" value={valor.to} min={valor.from || undefined}
            onChange={(e) => alElegir({ ...valor, to: e.target.value })} className={CAMPO} />
        </div>
      )}
    </>
  );
}
