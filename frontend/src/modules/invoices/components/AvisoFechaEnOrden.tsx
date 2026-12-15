import { Info, WarningCircle } from '@phosphor-icons/react';

/*
  El aviso de la fecha de emisión (Diego, 01/12/2026: «debe tener un disclaimer para
  que sepa que no deja editarla»). Una administrativa intentó dos veces cambiar la fecha de una
  factura y el CRM se lo negó sin decir por qué: en una serie fiscal la fecha va en el
  orden del número (CRM#764), y la siguiente ya tenía una fecha anterior.

  Ahora se dice ANTES de guardar: entre qué fechas puede ir esa factura (la de la
  anterior y la de la siguiente de su serie, que manda el servidor en `margen_fecha`)
  y, si la elegida no cabe, por qué y qué hacer.
*/

export type VecinaFecha = { codigo: string; fecha: string } | null;
export type MargenFecha = { desde: VecinaFecha; hasta: VecinaFecha } | null | undefined;
/** Un número que falta en la serie y entre qué fechas cabe (null = sin vecina). */
export type HuecoSerie = { numero: number; codigo: string; desde: string | null; hasta: string | null };

/**
 * El hueco de la serie donde SÍ cabe `fecha` (el más alto), o null. Para cambiar
 * número y fecha de una vez (Diego, 09/12/2026: «tuve que cambiar primero a la
 * 348 y luego la fecha a la del 8, dos operaciones cuando se puede hacer en una»).
 */
export function huecoQueCabe(huecos: HuecoSerie[] | undefined, fecha: string, sinEste?: number | null): HuecoSerie | null {
  if (!huecos?.length || !fecha) return null;
  return huecos.find((h) => h.numero !== sinEste && (!h.desde || h.desde <= fecha) && (!h.hasta || fecha <= h.hasta)) || null;
}

const ddmmaaaa = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

const diasEnMes = (anio: number, mes: number) => new Date(anio, mes, 0).getDate();

/** Hoy en AAAA-MM-DD, en la hora del navegador. */
const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Si `fecha` no cabe por una errata de mes (o de año) — mismo día, mes equivocado —
 * la única fecha con ese día que sí cabe en el margen, o null si no hay ninguna o
 * hay varias (CRM#1554: alguien tecleó 13/02/2026 queriendo poner 13/12/2026).
 *
 * Sin factura siguiente en la serie (se está tocando la última, lo más normal) el
 * margen no tiene techo: se busca hasta HOY. Si no, solo se miraba el mes de la
 * anterior y la errata del mes en curso no se veía (probado en /testeo el 15/12:
 * 13/02 en la última de la serie, con la anterior del 24/11, no sugería el 13/12).
 * Solo para sugerir: guardar una fecha posterior a hoy sigue siendo cosa del margen.
 */
export function sugerenciaDeFecha(margen: MargenFecha, fecha: string, hoy: string = hoyLocal()): string | null {
  if (!margen || !fecha) return null;
  const { desde, hasta } = margen;
  if (!desde && !hasta) return null;
  const dia = Number(fecha.slice(8, 10));
  if (!dia) return null;
  const [anioIni, mesIni] = (desde || hasta)!.fecha.slice(0, 7).split('-').map(Number);
  const techo = hasta ? hasta.fecha : (hoy > desde!.fecha ? hoy : desde!.fecha);
  const [anioFin, mesFin] = techo.slice(0, 7).split('-').map(Number);
  const candidatas = new Set<string>();
  let anio = anioIni;
  let mes = mesIni;
  while (anio < anioFin || (anio === anioFin && mes <= mesFin)) {
    if (dia <= diasEnMes(anio, mes)) {
      const candidata = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      if (candidata !== fecha && (!desde || candidata >= desde.fecha) && candidata <= techo) {
        candidatas.add(candidata);
      }
    }
    mes += 1;
    if (mes > 12) { mes = 1; anio += 1; }
  }
  return candidatas.size === 1 ? [...candidatas][0] : null;
}
/** Por qué no se puede guardar `fecha` (AAAA-MM-DD), o null si cabe. */
export function motivoFueraDeOrden(margen: MargenFecha, fecha: string): string | null {
  if (!margen || !fecha) return null;
  if (margen.desde && fecha < margen.desde.fecha) {
    return `No puede llevar el ${ddmmaaaa(fecha)}: la ${margen.desde.codigo}, anterior en la serie, es del ${ddmmaaaa(margen.desde.fecha)}.`;
  }
  if (margen.hasta && fecha > margen.hasta.fecha) {
    return `No puede llevar el ${ddmmaaaa(fecha)}: la ${margen.hasta.codigo}, posterior en la serie, es del ${ddmmaaaa(margen.hasta.fecha)}.`;
  }
  return null;
}

/** El texto del margen: «entre el … y el …», «solo el …», «desde el …» o «hasta el …». */
export function textoDelMargen(margen: MargenFecha): string | null {
  if (!margen || (!margen.desde && !margen.hasta)) return null;
  const { desde, hasta } = margen;
  if (desde && hasta && desde.fecha === hasta.fecha) {
    return `Solo puede llevar el ${ddmmaaaa(desde.fecha)}: la ${desde.codigo} y la ${hasta.codigo}, la anterior y la siguiente de la serie, son de ese día.`;
  }
  if (desde && hasta) {
    return `Tiene que ir entre el ${ddmmaaaa(desde.fecha)} (la ${desde.codigo}, la anterior) y el ${ddmmaaaa(hasta.fecha)} (la ${hasta.codigo}, la siguiente).`;
  }
  if (desde) return `No puede ir antes del ${ddmmaaaa(desde.fecha)} (la ${desde.codigo}, la anterior de la serie).`;
  return `No puede ir después del ${ddmmaaaa(hasta!.fecha)} (la ${hasta!.codigo}, la siguiente de la serie).`;
}

/**
 * Debajo de la fecha de emisión. `original`: la fecha que ya tiene; si no se ha tocado,
 * no se avisa en rojo (la que ya lleva no se discute aquí).
 */
export default function AvisoFechaEnOrden({ margen, fecha, original, huecos, numeroActual, onUsarHueco, onUsarFecha }: {
  margen: MargenFecha; fecha: string; original: string;
  huecos?: HuecoSerie[]; numeroActual?: number | null; onUsarHueco?: (numero: number) => void;
  onUsarFecha?: (fecha: string) => void;
}) {
  const texto = textoDelMargen(margen);
  if (!texto) return null;
  const motivo = fecha !== original ? motivoFueraDeOrden(margen, fecha) : null;
  const sugerencia = motivo && onUsarFecha ? sugerenciaDeFecha(margen, fecha) : null;
  const hueco = motivo && !sugerencia && onUsarHueco ? huecoQueCabe(huecos, fecha, numeroActual) : null;
  if (motivo && sugerencia) {
    return (
      <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
        <WarningCircle size={16} weight="fill" className="shrink-0 mt-0.5" />
        <div className="space-y-1.5">
          <p className="font-semibold">Esta fecha no se puede guardar</p>
          <p>{motivo} En una serie fiscal el número y la fecha van en orden.</p>
          <p>¿Querías poner el {ddmmaaaa(sugerencia)}?</p>
          <button type="button" data-testid="usar-sugerencia" onClick={() => onUsarFecha!(sugerencia)}
            className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90">
            Usar esa fecha
          </button>
        </div>
      </div>
    );
  }
  if (motivo && hueco) {
    return (
      <div role="alert" className="flex gap-2 rounded-md border border-warning/40 bg-warning-soft p-2 text-xs text-warning-soft-foreground">
        <WarningCircle size={16} weight="fill" className="shrink-0 mt-0.5" />
        <div className="space-y-1.5">
          <p className="font-semibold">Con este número no cabe el {ddmmaaaa(fecha)}, pero en el hueco {hueco.codigo} sí</p>
          <p>{motivo} La {hueco.codigo} está libre y esa fecha cabe en ella: pásala a ese número y guarda una sola vez.</p>
          <button type="button" data-testid="usar-hueco" onClick={() => onUsarHueco!(hueco.numero)}
            className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90">
            Usar la {hueco.codigo} con fecha {ddmmaaaa(fecha)}
          </button>
        </div>
      </div>
    );
  }
  if (motivo) {
    return (
      <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
        <WarningCircle size={16} weight="fill" className="shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Esta fecha no se puede guardar</p>
          <p>{motivo} En una serie fiscal el número y la fecha van en orden.</p>
          <p className="mt-1">{texto} Si la fecha real es otra, hay que anular la factura (sale su abono) y emitir una nueva.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-2 rounded-md border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
      <Info size={16} className="shrink-0 mt-0.5" />
      <p><span className="font-medium text-foreground">Fecha de emisión:</span> {texto} En una serie fiscal el número y la fecha van en orden.</p>
    </div>
  );
}
