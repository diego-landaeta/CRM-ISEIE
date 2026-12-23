import { BookOpenText, Warning } from '@phosphor-icons/react';
import Casilla from '@/shared/components/ui/Casilla';
import type { ProgramaOficial, Solicitud } from '../api/certifex.api';

/**
 * #954, gemela de CRM#1340 (Soporte ISEIE #3): se emitió un diploma sin haber validado antes el temario,
 * y hubo que revertirlo y emitirlo otra vez, con otro número. Desde aquí:
 *
 *  · Una solicitud tiene el temario VALIDADO cuando alguien lo ha mirado en «Editar»: ha
 *    elegido la formación vendida o ha escrito el programa a mano, y con eso sale programa.
 *    El que el CRM encuentra solo (la formación «Automática») no cuenta: puede ser otra.
 *  · Sin validar, en Pendientes el botón no dice «Aprobar y emitir» sino «Revisar el
 *    temario», y lleva a «Editar». En lote, se quedan fuera y se dice cuántas.
 *  · Al emitir, el diálogo enseña lo que se imprimirá (la formación y sus módulos) y no deja
 *    pulsar «Emitir» sin marcar «He revisado el temario».
 */
export const temarioValidado = (c: Pick<Solicitud, 'programaCrm'>) =>
  !!(c.programaCrm?.programa && (c.programaCrm.editado || c.programaCrm.elegida));

export const REVISAR_EL_TEMARIO = 'Revisar el temario';
export const TITULO_REVISAR_TEMARIO = 'Nadie ha revisado todavía el temario que se imprimirá. Ábrelo, comprueba la formación y sus módulos, y guarda.';
export const HE_REVISADO = 'He revisado el temario';

/** «3 sin el temario revisado se quedan fuera». */
export const textoSinTemario = (n: number) =>
  `${n} sin el temario revisado ${n === 1 ? 'se queda' : 'se quedan'} fuera: «${REVISAR_EL_TEMARIO}» en su fila`;

// «1.500 h»: en español `toLocaleString` no agrupa los números de cuatro cifras.
const miles = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const resumen = (p: ProgramaOficial | null) => (p ? [
  p.horas ? `${miles(p.horas)} h` : null,
  p.modulos.length ? `${p.modulos.length} ${p.modulos.length === 1 ? 'módulo' : 'módulos'}` : null,
].filter(Boolean).join(' · ') : '');

type Grupo = {
  clave: string;
  formacion: string;
  aMano: boolean;
  programa: ProgramaOficial | null;
  deMoodle: boolean;
  quienes: string[];
};

/** Las que imprimen lo mismo (misma formación y mismo programa), juntas: en un lote se mira una vez. */
function agrupar(filas: Solicitud[], nombre: (id: number) => string, esDeMoodle: (c: Solicitud) => boolean): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const c of filas) {
    const p = c.programaCrm ?? null;
    const formacion = p?.formacion?.nombre || c.curso.nombre;
    const programa = p?.programa ?? null;
    const clave = JSON.stringify([formacion, !!p?.editado, programa]);
    const g = grupos.get(clave) ?? { clave, formacion, aMano: !!p?.editado, programa, deMoodle: esDeMoodle(c), quienes: [] };
    g.quienes.push(nombre(c.matriculaId));
    grupos.set(clave, g);
  }
  return [...grupos.values()];
}

/**
 * Lo que se imprimirá en el diploma, a la vista y antes de emitir: el nombre de la
 * formación, las horas y los módulos, uno por línea. Con varias, agrupadas por temario.
 */
export function TemarioQueSeImprime({ filas, nombre, esDeMoodle }: {
  filas: Solicitud[];
  nombre: (id: number) => string;
  esDeMoodle: (c: Solicitud) => boolean;
}) {
  if (!filas.length) return null;
  const grupos = agrupar(filas, nombre, esDeMoodle);
  const varias = filas.length > 1;
  return (
    <div className="mt-3 rounded-md border border-border bg-muted/30 px-3 py-2 text-foreground" data-temario-a-imprimir="">
      <p className="flex items-center gap-1.5 font-semibold">
        <BookOpenText size={16} className="flex-none text-muted-foreground" aria-hidden="true" />
        {grupos.length === 1 ? 'El temario que se imprimirá' : `Los temarios que se imprimirán (${grupos.length})`}
      </p>
      <div className="mt-1.5 max-h-56 space-y-3 overflow-y-auto pr-1">
        {grupos.map((g) => (
          <section key={g.clave} aria-label={`Temario: ${g.formacion}`}>
            <p className="text-sm font-medium text-foreground">
              {g.formacion}
              {resumen(g.programa) && <span className="font-normal text-muted-foreground"> · {resumen(g.programa)}</span>}
            </p>
            {g.aMano && <p className="text-xs text-muted-foreground">Programa escrito a mano en «Editar».</p>}
            {varias && (
              <p className="text-xs text-muted-foreground">
                {g.quienes.length === 1 ? 'Para' : `Para ${g.quienes.length}`}: {g.quienes.slice(0, 4).join(', ')}{g.quienes.length > 4 ? ` y ${g.quienes.length - 4} más` : ''}
              </p>
            )}
            {g.programa && g.programa.modulos.length > 0 ? (
              <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs text-muted-foreground">
                {g.programa.modulos.map((m, i) => (
                  <li key={i}><span className="text-foreground">{m.titulo}</span>{m.horas != null && <span className="tabular-nums"> · {m.horas} h</span>}</li>
                ))}
              </ol>
            ) : (
              <p className={`mt-1 flex items-start gap-1 text-xs ${g.deMoodle ? 'text-muted-foreground' : 'font-medium text-destructive'}`}>
                {!g.deMoodle && <Warning size={13} className="mt-px flex-none" aria-hidden="true" />}
                {!g.programa
                  ? 'Sin programa del CRM: se imprimirá lo del curso de Moodle.'
                  : g.deMoodle ? 'Sin módulos en el CRM: saldrán los del curso de Moodle.' : 'Sin módulos: el diploma saldría sin temario.'}
              </p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

/** «He revisado el temario»: sin marcarla, no se emite. */
export function CasillaTemarioRevisado({ marcada, alCambiar }: { marcada: boolean; alCambiar: (v: boolean) => void }) {
  return (
    <Casilla
      className="mt-3 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-foreground"
      marcada={marcada}
      onCambiar={alCambiar}
      etiqueta={HE_REVISADO}
      descripcion="El nombre de la formación y los módulos de arriba son los que saldrán en el diploma."
    />
  );
}
