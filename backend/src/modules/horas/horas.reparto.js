import { diaDeMadrid } from '../../shared/utils/diaDeMadrid.js';

const MAX_DIA_MS = 26 * 3600 * 1000; // el día más largo (cambio de hora) con margen

/**
 * Reparte un tramo entre los días de Madrid que toca: [{ dia, segundos }].
 * El corte se busca por bisección, así vale igual con el cambio de hora.
 */
export function repartirPorDias(inicio, fin) {
  const partes = [];
  let desde = new Date(inicio).getTime();
  const hasta = new Date(fin).getTime();
  while (desde < hasta) {
    const dia = diaDeMadrid(new Date(desde));
    let corte = Math.min(hasta, desde + MAX_DIA_MS);
    if (diaDeMadrid(new Date(corte - 1)) !== dia) {
      let dentro = desde;
      while (corte - dentro > 1) {
        const medio = Math.floor((dentro + corte) / 2);
        if (diaDeMadrid(new Date(medio)) === dia) dentro = medio;
        else corte = medio;
      }
    }
    partes.push({ dia, segundos: Math.round((corte - desde) / 1000) });
    desde = corte;
  }
  return partes;
}

/** Segundos de esos tramos que caen en ese día de Madrid. */
export function segundosDelDia(tramos, dia) {
  return tramos.reduce((total, t) => total + repartirPorDias(t.inicio, t.fin)
    .filter((p) => p.dia === dia)
    .reduce((s, p) => s + p.segundos, 0), 0);
}
