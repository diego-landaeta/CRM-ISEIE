import { useEffect, useState } from 'react';
import { CalendarBlank, WarningCircle } from '@phosphor-icons/react';
import { invoicesApi } from '../api/invoices.api';
import type { Invoice } from '../api/invoices.api';
import { toast } from '@/shared/hooks/useToast';
import AvisoFechaEnOrden, { motivoFueraDeOrden, sugerenciaDeFecha, type MargenFecha } from './AvisoFechaEnOrden';

const d10 = (v?: string | null) => (v ? String(v).slice(0, 10) : '');
const ddmmaaaa = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

/** Una factura anterior de la serie que habría que mover con esta (409 del servidor). */
export type Arrastrada = { id: number; codigo: string; fecha: string; gestora?: string | null; tuya: boolean };

type ErrorApi = { status?: number; message?: string; data?: { error?: string; code?: string; data?: { lado?: string; arrastraria?: Arrastrada[] } } };

/** «la 2026/0345», «la 2026/0345 y la 2026/0344», «la 2026/0345, la 0344 y la 0343». */
export function listaDeCodigos(lista: Array<{ codigo: string }>): string {
  const c = lista.map((a) => `la ${a.codigo}`);
  return c.length <= 1 ? (c[0] || '') : `${c.slice(0, -1).join(', ')} y ${c[c.length - 1]}`;
}

/*
  «CAMBIAR FECHA» (09/12/2026). Cambia SOLO la fecha de emisión y/o de pago: no
  pide el DNI ni ningún otro dato (antes estaba escondido en «Editar», que exige
  el NIF, y este diálogo no lo abría nadie). Lo ve quien tiene «Cambiar fechas».

  Si la fecha de emisión choca con la factura ANTERIOR de la serie (que salió con
  la fecha del día y no la del cobro), el servidor dice cuáles habría que mover y
  aquí se ofrece «Cambiar también la 2026/0345 a esa fecha»: se hace en el
  servidor, primero la anterior y en una sola transacción. Si alguna no es de
  quien la cambia, se dice cuál y quién la lleva. Con la SIGUIENTE no hay
  arrastre: el orden de la serie no se salta.
*/
export default function EditarFechasDialog({ invoice, onClose, onSaved }: { invoice: Invoice; onClose: () => void; onSaved: () => void }) {
  const [fechaEmision, setFechaEmision] = useState(d10(invoice.fecha_emision));
  const [fechaPago, setFechaPago] = useState(d10(invoice.fecha_pago));
  const [working, setWorking] = useState(false);
  // Entre qué fechas puede ir (la lista no lo trae: se pide la factura).
  const [margen, setMargen] = useState<MargenFecha>(null);
  // Las anteriores que habría que mover con ella, para la fecha `para`.
  const [arrastre, setArrastre] = useState<{ para: string; lista: Arrastrada[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    invoicesApi.getOne(invoice.id).then((r) => { if (r.success && r.data) setMargen(r.data.margen_fecha ?? null); }).catch(() => {});
  }, [invoice.id]);

  const cambiada = fechaEmision !== d10(invoice.fecha_emision);
  const motivo = cambiada ? motivoFueraDeOrden(margen, fechaEmision) : null;
  const sugerencia = motivo ? sugerenciaDeFecha(margen, fechaEmision) : null;
  // Por detrás de la anterior se puede arreglar moviéndola; por delante de la siguiente, no.
  // Pero si fue una errata de mes con una única fecha que sí cabe (CRM#1168), se
  // ofrece corregirla en vez de la oferta de arrastre: es un arreglo más simple.
  const chocaConAnterior = !!(motivo && !sugerencia && margen?.desde && fechaEmision < margen.desde.fecha);
  const bloqueada = !!motivo && !chocaConAnterior;
  const ofertaVigente = arrastre && arrastre.para === fechaEmision ? arrastre : null;
  const ajenas = ofertaVigente?.lista.filter((a) => !a.tuya) || [];

  async function guardar(arrastrarAnteriores = false) {
    if (!fechaEmision && !fechaPago) return;
    if (bloqueada) return;
    setWorking(true);
    setError(null);
    try {
      const body: { fechaEmision?: string; fechaPago?: string; arrastrarAnteriores?: boolean } = {};
      if (fechaEmision && cambiada) body.fechaEmision = fechaEmision;
      if (fechaPago && fechaPago !== d10(invoice.fecha_pago)) body.fechaPago = fechaPago;
      if (!body.fechaEmision && !body.fechaPago) { onClose(); return; }
      if (arrastrarAnteriores && body.fechaEmision) body.arrastrarAnteriores = true;
      const res = await invoicesApi.updateFechas(invoice.id, body);
      if (res.success) {
        const movidas = res.data?.arrastradas || [];
        toast({
          title: 'Fecha cambiada',
          description: movidas.length ? `También ${listaDeCodigos(movidas)}, a la misma fecha.` : undefined,
        });
        onSaved();
      } else {
        setError((res as { error?: string }).error || 'No se pudo guardar');
      }
    } catch (e: unknown) {
      const err = e as ErrorApi;
      const lista = err?.data?.data?.arrastraria;
      if (err?.data?.code === 'FECHA_FUERA_DE_ORDEN' && err.data.data?.lado === 'anterior' && lista?.length) {
        setArrastre({ para: fechaEmision, lista });
      } else {
        setError(err?.data?.error || err?.message || 'No se pudo guardar');
      }
    } finally { setWorking(false); }
  }

  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="cambiar-fecha-titulo"
        className="bg-card rounded-lg shadow-xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-border">
          <h3 id="cambiar-fecha-titulo" className="font-semibold text-base">Cambiar fecha — Factura Nº {invoice.codigo || ''}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Solo la fecha de emisión y/o de pago. No pide el DNI ni toca importes ni conceptos.</p>
        </div>
        <div className="p-4 space-y-3 text-sm">
          <div>
            <label htmlFor="cambiar-fecha-emision" className="text-[11px] text-muted-foreground">Fecha de emisión</label>
            <input id="cambiar-fecha-emision" type="date" value={fechaEmision} onChange={(e) => { setFechaEmision(e.target.value); setError(null); }}
              className="w-full h-9 px-2 rounded border border-border bg-background text-sm" />
            {!chocaConAnterior && (
              <div className="mt-1.5"><AvisoFechaEnOrden margen={margen} fecha={fechaEmision} original={d10(invoice.fecha_emision)} onUsarFecha={setFechaEmision} /></div>
            )}
            {chocaConAnterior && !ofertaVigente && margen?.desde && (
              <p role="status" className="mt-1.5 rounded-md border border-warning/40 bg-warning-soft p-2 text-xs text-warning-soft-foreground">
                La {margen.desde.codigo}, anterior en la serie, es del {ddmmaaaa(margen.desde.fecha)}. Pulsa «Guardar fecha»:
                te diremos qué facturas anteriores habría que mover a esta fecha para que la serie siga en orden.
              </p>
            )}
          </div>
          <div>
            <label htmlFor="cambiar-fecha-pago" className="text-[11px] text-muted-foreground">Fecha de pago</label>
            <input id="cambiar-fecha-pago" type="date" value={fechaPago} onChange={(e) => setFechaPago(e.target.value)}
              className="w-full h-9 px-2 rounded border border-border bg-background text-sm" />
          </div>

          {ofertaVigente && (
            <div role="alert" className="rounded-md border border-warning/40 bg-warning-soft p-3 text-xs text-warning-soft-foreground space-y-2">
              <p>
                Para ponerle el <strong>{ddmmaaaa(fechaEmision)}</strong>, {listaDeCodigos(ofertaVigente.lista)}{' '}
                {ofertaVigente.lista.length === 1 ? 'tiene' : 'tienen'} que ir también a esa fecha
                ({ofertaVigente.lista.map((a) => `${a.codigo}: ${ddmmaaaa(a.fecha)}`).join(' · ')}).
                En una serie fiscal el número y la fecha van en orden.
              </p>
              {ajenas.length > 0 ? (
                <p className="font-semibold">
                  No puedes cambiar {listaDeCodigos(ajenas)}: no {ajenas.length === 1 ? 'es' : 'son'} de tu cartera o de tus campus
                  {ajenas.some((a) => a.gestora) ? ` (la lleva ${ajenas.map((a) => a.gestora).filter(Boolean).join(', ')})` : ''}.
                  Pide a quien la lleva o a un administrador del campus que le cambie la fecha; después, cambia la tuya.
                </p>
              ) : (
                <button type="button" onClick={() => guardar(true)} disabled={working}
                  className="w-full h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
                  {working ? 'Cambiando…' : `Cambiar también ${listaDeCodigos(ofertaVigente.lista)} a esa fecha`}
                </button>
              )}
            </div>
          )}

          {error && (
            <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
              <WarningCircle size={16} weight="fill" className="shrink-0 mt-0.5" />
              <p>{error}</p>
            </div>
          )}
        </div>
        <div className="p-3 border-t border-border flex justify-end gap-2 bg-muted/20">
          <button onClick={onClose} className="h-9 px-3 rounded-md border border-border bg-card text-sm">Cancelar</button>
          <button onClick={() => guardar(false)} disabled={working || (!fechaEmision && !fechaPago) || bloqueada || !!ofertaVigente}
            className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50 inline-flex items-center gap-1.5">
            <CalendarBlank size={14} weight="bold" /> {working && !ofertaVigente ? 'Guardando…' : 'Guardar fecha'}
          </button>
        </div>
      </div>
    </div>
  );
}
