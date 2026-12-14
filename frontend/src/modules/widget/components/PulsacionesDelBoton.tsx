import { useEffect, useState } from 'react';
import { CursorClick } from '@phosphor-icons/react';
import Chip from '@/shared/components/ui/Chip';
import { Seccion } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { widgetApi, type ResumenPulsaciones, type AmbitoPulsaciones } from '../api/widget.api';

/**
 * Cuántos pulsan el botón y cuántos pasan a la conversación (Diego, 29/10).
 *
 * Por gestora: las pulsaciones que el botón le mandó, las altas que ella dio
 * con origen WhatsApp y cuántas de esas altas tienen una pulsación suya de las
 * 24 h anteriores. El cruce es por gestora y hora —el botón no sabe quién
 * pulsa—, así que «con pulsación» dice que pudo venir del botón, no que vino.
 */
const PERIODOS = [
  { clave: 'hoy', etiqueta: 'Hoy', dias: 0 },
  { clave: '7', etiqueta: '7 días', dias: 6 },
  { clave: '30', etiqueta: '30 días', dias: 29 },
] as const;

const diaIso = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)} %` : '—');

export default function PulsacionesDelBoton({ ambito, titulo }: { ambito: AmbitoPulsaciones; titulo?: string }) {
  const [periodo, setPeriodo] = useState<(typeof PERIODOS)[number]['clave']>('7');
  const [datos, setDatos] = useState<ResumenPulsaciones | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    const dias = PERIODOS.find((p) => p.clave === periodo)?.dias ?? 6;
    const to = diaIso(new Date());
    const from = diaIso(new Date(Date.now() - dias * 864e5));
    let vivo = true;
    setCargando(true);
    widgetApi.pulsaciones(ambito, from, to)
      .then((r) => { if (vivo && r.success) setDatos(r.data || null); })
      .catch(() => { if (vivo) setDatos(null); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [ambito.projectId, ambito.issuerId, periodo]);

  const filas = datos?.porGestora || [];
  const total = filas.reduce((t, f) => ({
    pulsaciones: t.pulsaciones + f.pulsaciones,
    altas: t.altas + f.altas,
    con_pulsacion: t.con_pulsacion + f.con_pulsacion,
  }), { pulsaciones: 0, altas: 0, con_pulsacion: 0 });

  return (
    <Seccion
      titulo={<span className="flex items-center gap-2"><CursorClick size={16} /> Pulsaciones del botón{titulo ? ` · ${titulo}` : ''}</span>}
      detalle="Cuántos pulsan y cuántos pasan a la conversación: las altas por WhatsApp de cada gestora y cuántas tienen una pulsación suya de las 24 h anteriores."
      sinRelleno
    >
      <div className="flex flex-wrap gap-1.5 border-y border-border/60 px-4 py-2.5 lg:px-6">
        {PERIODOS.map((p) => (
          <Chip key={p.clave} activo={periodo === p.clave} onClick={() => setPeriodo(p.clave)}>
            {p.etiqueta}
          </Chip>
        ))}
      </div>

      {cargando ? (
        <p className="px-4 py-3 text-[12.5px] text-muted-foreground lg:px-6">Cargando…</p>
      ) : !filas.length ? (
        <p className="px-4 py-3 text-[12.5px] text-muted-foreground lg:px-6">
          Sin pulsaciones ni altas por WhatsApp en este periodo. Si la web tiene el código de antes, no avisa de las pulsaciones: vuelve a pegar el código de abajo.
        </p>
      ) : (
        <>
          <Tabla>
            <thead>
              <tr>
                <Th>Gestora</Th>
                <Th numero>Pulsaciones</Th>
                <Th numero>Altas por WhatsApp</Th>
                <Th numero>Con pulsación</Th>
                <Th numero title="Altas con pulsación, sobre las pulsaciones">Pasan a conversación</Th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <Fila key={f.id}>
                  <Td>{f.nombre}</Td>
                  <Td numero>{f.pulsaciones}</Td>
                  <Td numero>{f.altas}</Td>
                  <Td numero>{f.con_pulsacion}</Td>
                  <Td numero>{pct(f.con_pulsacion, f.pulsaciones)}</Td>
                </Fila>
              ))}
              <Fila className="font-semibold">
                <Td>Total</Td>
                <Td numero>{total.pulsaciones}</Td>
                <Td numero>{total.altas}</Td>
                <Td numero>{total.con_pulsacion}</Td>
                <Td numero>{pct(total.con_pulsacion, total.pulsaciones)}</Td>
              </Fila>
            </tbody>
          </Tabla>
          {!!datos?.paginas.length && (
            <div className="px-4 py-3 lg:px-6">
              <p className="mb-1 text-[12.5px] font-medium text-muted-foreground">Páginas desde las que más se pulsa</p>
              <ul className="space-y-0.5 text-[13px]">
                {datos.paginas.map((p) => (
                  <li key={p.pagina} className="flex justify-between gap-3">
                    <span className="truncate" title={p.pagina}>{p.pagina || '(sin página)'}</span>
                    <span className="tabular-nums text-muted-foreground shrink-0">{p.pulsaciones} · {p.con_alta} con alta</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Seccion>
  );
}
