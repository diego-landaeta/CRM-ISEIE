import { useEffect, useState } from 'react';
import { tonoElegido } from '@/shared/components/ui/Segmentado';
import { verEmbudo, type Embudo, type FilaEmbudo } from '../api/linksPago.api';

import { formatCurrency } from '@/shared/lib/format';
import EntreFechas from '@/shared/components/ui/EntreFechas';
/*
  EL EMBUDO DE LOS LINKS (CRM#987; Diego, 21/11/2026).

  Arriba en «Links de pago»: por gestora y por campus, para el periodo elegido,
  los links creados, abiertos y pagados, con su % y lo cobrado, y en las cuotas
  del cobro automático las cobradas solas, las fallidas y las pendientes. Cada uno
  ve solo lo suyo: lo recorta el servidor con el ámbito de siempre.
*/

type Periodo = 'mes' | 'anterior' | '30' | 'otro';

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());

export function fechasDe(p: Periodo, hoyIso = hoy()): { desde: string; hasta: string } | null {
  const [a, m] = hoyIso.split('-').map(Number);
  if (p === 'mes') return { desde: `${hoyIso.slice(0, 7)}-01`, hasta: hoyIso };
  if (p === 'anterior') {
    const ini = new Date(Date.UTC(a, m - 2, 1));
    const fin = new Date(Date.UTC(a, m - 1, 0));
    return { desde: ini.toISOString().slice(0, 10), hasta: fin.toISOString().slice(0, 10) };
  }
  if (p === '30') {
    const d = new Date(`${hoyIso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 29);
    return { desde: d.toISOString().slice(0, 10), hasta: hoyIso };
  }
  return null;
}

const errorDe = (e: unknown) => {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message || 'error de red';
};
const euros = (n: number) => formatCurrency(Number(n || 0));
const pct = (n: number | null) => (n == null ? '—' : `${String(n).replace('.', ',')} %`);

function Fila({ f, total = false }: { f: FilaEmbudo & { nombre?: string }; total?: boolean }) {
  const td = `px-2 py-1.5 text-right tabular-nums ${total ? 'font-semibold' : ''}`;
  return (
    <tr className={total ? 'border-t-2 border-border' : 'border-t border-border'}>
      <th scope="row" className={`px-2 py-1.5 text-left font-medium ${total ? 'font-semibold' : ''}`}>{total ? 'Total' : f.nombre}</th>
      <td className={td}>{f.creados}</td>
      <td className={td}>{f.abiertos} <span className="text-muted-foreground text-xs">({pct(f.pct_abiertos)})</span></td>
      <td className={td}>{f.pagados} <span className="text-muted-foreground text-xs">({pct(f.pct_pagados)})</span></td>
      <td className={td}>{euros(f.cobrado)}</td>
      <td className={td}>{f.cuotas_cobradas}</td>
      <td className={`${td} ${f.cuotas_fallidas ? 'text-destructive' : ''}`}>{f.cuotas_fallidas}</td>
      <td className={td}>{f.cuotas_pendientes}</td>
    </tr>
  );
}

export default function EmbudoLinks({ ambito }: { ambito?: { projectId?: number; issuerId?: number } }) {
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [otro, setOtro] = useState(() => fechasDe('mes') as { desde: string; hasta: string });
  const [vista, setVista] = useState<'gestora' | 'campus'>('gestora');
  const [datos, setDatos] = useState<Embudo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fechas = periodo === 'otro' ? otro : fechasDe(periodo);
  const desde = fechas?.desde; const hasta = fechas?.hasta;
  const ambitoClave = JSON.stringify(ambito || {});

  useEffect(() => {
    if (!desde || !hasta || desde > hasta) return undefined;
    let vigente = true;
    setError(null);
    verEmbudo({ desde, hasta, ambito: JSON.parse(ambitoClave) })
      // Solo un resumen de verdad (con su total): otra cosa es que el servidor no lo tiene.
      .then((r) => { if (vigente) setDatos(r?.data?.total ? r.data : null); })
      .catch((e) => { if (vigente) { setDatos(null); setError(`No se ha podido cargar el resumen: ${errorDe(e)}`); } });
    return () => { vigente = false; };
  }, [desde, hasta, ambitoClave]);

  const filas = (vista === 'gestora' ? datos?.por_gestora : datos?.por_campus) || [];
  const grupo = 'inline-flex flex-none overflow-hidden rounded-[7px] border border-border';
  const boton = (activo: boolean) => `h-8 whitespace-nowrap px-2.5 text-sm transition-colors [&+&]:border-l [&+&]:border-border ${tonoElegido(activo)}`;

  return (
    <section className="space-y-3 border-b border-border bg-card px-4 py-4 lg:px-6" aria-labelledby="embudo-titulo" data-recorrido="links-embudo">
      <h2 id="embudo-titulo" className="text-sm font-semibold">Resumen: creados, abiertos y pagados</h2>
      <div className="fila-desliza flex flex-wrap items-center gap-2">
        <div className={grupo} role="group" aria-label="Periodo">
          {([['mes', 'Este mes'], ['anterior', 'Mes pasado'], ['30', 'Últimos 30 días'], ['otro', 'Otras fechas']] as const).map(([v, t]) => (
            <button key={v} type="button" aria-pressed={periodo === v} onClick={() => setPeriodo(v)} className={boton(periodo === v)}>{t}</button>
          ))}
        </div>
        <div className={grupo} role="group" aria-label="Agrupar por">
          <button type="button" aria-pressed={vista === 'gestora'} onClick={() => setVista('gestora')} className={boton(vista === 'gestora')}>Por gestora</button>
          <button type="button" aria-pressed={vista === 'campus'} onClick={() => setVista('campus')} className={boton(vista === 'campus')}>Por campus</button>
        </div>
      </div>
      {periodo === 'otro' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <EntreFechas desde={otro.desde} hasta={otro.hasta} acotar
            onDesde={(d) => setOtro((o) => ({ ...o, desde: d }))}
            onHasta={(d) => setOtro((o) => ({ ...o, hasta: d }))}
            idDesde="embudo-desde" idHasta="embudo-hasta" />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {datos && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col" className="px-2 py-1 text-left font-semibold">{vista === 'gestora' ? 'Gestora' : 'Campus'}</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold">Creados</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold">Abiertos</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold">Pagados</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold">Cobrado</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold" title="Cuotas del cobro automático que vencen en el periodo">Cuotas cobradas</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold">Fallidas</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold">Pendientes</th>
              </tr>
            </thead>
            <tbody>
              {filas.length === 0 && (
                <tr><td colSpan={8} className="px-2 py-3 text-center text-muted-foreground"><span className="block max-sm:sticky max-sm:left-4 max-sm:w-[calc(100vw-2rem)]">No hay links ni cuotas en este periodo.</span></td></tr>
              )}
              {filas.map((f) => <Fila key={vista === 'gestora' ? `g${f.user_id ?? 'sin'}` : `c${f.project_id}`} f={f} />)}
              {filas.length > 1 && <Fila f={datos.total} total />}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-muted-foreground">
            Abiertos y pagados, sobre los links creados en el periodo. Cobrado: lo que entró por esos links, en euros. Cuotas: las del cobro
            automático que vencen en el periodo.
          </p>
        </div>
      )}
    </section>
  );
}
