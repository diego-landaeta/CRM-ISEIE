import { useEffect, useState } from 'react';
import { invoicesApi } from '../api/invoices.api';
import type { Invoice } from '../api/invoices.api';
import { toast } from '@/shared/hooks/useToast';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { Button } from '@/shared/components/ui/button';
import { inputClass } from '@/shared/lib/ui';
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
    <Dialogo open onClose={onClose} bloqueado={working}
      titulo={`Cambiar fecha — Factura Nº ${invoice.codigo || ''}`}
      ayuda="Solo la fecha de emisión y/o de pago. No pide el DNI ni toca importes ni conceptos."
      accion={{
        texto: working && !ofertaVigente ? 'Guardando…' : 'Guardar fecha',
        onClick: () => guardar(false),
        disabled: working || (!fechaEmision && !fechaPago) || bloqueada || !!ofertaVigente,
      }}>
      <Field label="Fecha de emisión" htmlFor="cambiar-fecha-emision">
        <input id="cambiar-fecha-emision" type="date" data-autofocus value={fechaEmision} onChange={(e) => { setFechaEmision(e.target.value); setError(null); }}
          className={inputClass} />
        {!chocaConAnterior && (
          <div className="mt-1.5">
            <AvisoFechaEnOrden margen={margen} fecha={fechaEmision} original={d10(invoice.fecha_emision)} onUsarFecha={setFechaEmision} />
          </div>
        )}
        {chocaConAnterior && !ofertaVigente && margen?.desde && (
          <p role="status" className="mt-1.5 rounded-md border border-warning/40 bg-warning-soft p-2 text-xs text-warning-soft-foreground">
            La {margen.desde.codigo}, anterior en la serie, es del {ddmmaaaa(margen.desde.fecha)}. Pulsa «Guardar fecha»:
            te diremos qué facturas anteriores habría que mover a esta fecha para que la serie siga en orden.
          </p>
        )}
      </Field>
      <Field label="Fecha de pago" htmlFor="cambiar-fecha-pago">
        <input id="cambiar-fecha-pago" type="date" value={fechaPago} onChange={(e) => setFechaPago(e.target.value)} className={inputClass} />
      </Field>

      {ofertaVigente && (
        <div role="alert" className="space-y-2 rounded-md border border-warning/40 bg-warning-soft p-3 text-sm text-warning-soft-foreground">
          <p>
            Para ponerle el <strong className="font-medium">{ddmmaaaa(fechaEmision)}</strong>, {listaDeCodigos(ofertaVigente.lista)}{' '}
            {ofertaVigente.lista.length === 1 ? 'tiene' : 'tienen'} que ir también a esa fecha
            ({ofertaVigente.lista.map((a) => `${a.codigo}: ${ddmmaaaa(a.fecha)}`).join(' · ')}).
            En una serie fiscal el número y la fecha van en orden.
          </p>
          {ajenas.length > 0 ? (
            <p className="font-medium">
              No puedes cambiar {listaDeCodigos(ajenas)}: no {ajenas.length === 1 ? 'es' : 'son'} de tu cartera o de tus campus
              {ajenas.some((a) => a.gestora) ? ` (la lleva ${ajenas.map((a) => a.gestora).filter(Boolean).join(', ')})` : ''}.
              Pide a quien la lleva o a un administrador del campus que le cambie la fecha; después, cambia la tuya.
            </p>
          ) : (
            <Button type="button" onClick={() => guardar(true)} disabled={working} className="h-auto min-h-8 w-full whitespace-normal py-1.5">
              {working ? 'Cambiando…' : `Cambiar también ${listaDeCodigos(ofertaVigente.lista)} a esa fecha`}
            </Button>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Dialogo>
  );
}
