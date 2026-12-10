import { useEffect, useState } from 'react';
import { ArrowsClockwise, X } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import { toast } from '@/shared/hooks/useToast';
import { useEscapeKey } from '@/shared/hooks/useDialogA11y';
import { formatCurrency } from '@/shared/lib/format';
import { conversionsApi, type Conversion } from '../api/conversions.api';

/*
  «UNIR UN COBRO A OTRA VENTA» (CRM#1433/CRM-ISEIE#1024): para cuando se apuntó
  el cobro en la venta equivocada del mismo alumno. Lista las demás ventas del
  mismo lead y, al elegir una, mueve el cobro allí con el mismo tope del
  pendiente que un cobro nuevo (lo valida el servidor).
*/

interface PagoAMover {
  id: number;
  importe: number | string;
}

interface Props {
  open: boolean;
  pago: PagoAMover | null;
  leadId: number;
  /** La venta de origen: no se ofrece como destino. */
  origenId: number;
  onClose: () => void;
  onMovido: () => void;
}

export default function MoverCobroDialog({ open, pago, leadId, origenId, onClose, onMovido }: Props) {
  useEscapeKey(onClose, open);
  const [ventas, setVentas] = useState<Conversion[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [destinoId, setDestinoId] = useState<number | null>(null);
  const [moviendo, setMoviendo] = useState(false);

  useEffect(() => {
    if (!open) return;
    setVentas(null);
    setDestinoId(null);
    setCargando(true);
    conversionsApi.byLead(leadId)
      .then((r) => setVentas((r?.success ? r.data : []).filter((v) => v.id !== origenId)))
      .catch(() => setVentas([]))
      .finally(() => setCargando(false));
  }, [open, leadId, origenId]);

  if (!open || !pago) return null;

  async function mover() {
    if (!destinoId) return;
    setMoviendo(true);
    try {
      await conversionsApi.movePayment(pago!.id, destinoId);
      toast({ title: 'Cobro movido', description: formatCurrency(pago!.importe) });
      onMovido();
    } catch (err: any) {
      toast({ title: 'No se pudo mover el cobro', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally {
      setMoviendo(false);
    }
  }

  return (
    <Portal>
      <div role="dialog" aria-modal="true" aria-labelledby="mover-cobro-titulo"
        className="fixed inset-0 !m-0 z-[90] flex items-center justify-center p-4">
        <div className="fixed inset-0 !m-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
        <div className="relative bg-card rounded-lg border border-border w-full max-w-md p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-md bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
              <ArrowsClockwise size={18} weight="bold" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 id="mover-cobro-titulo" className="font-semibold text-base">Unir este cobro a otra venta</h3>
              <p className="text-sm text-muted-foreground mt-0.5">{formatCurrency(pago.importe)}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 rounded hover:bg-muted text-muted-foreground">
              <X size={18} />
            </button>
          </div>

          {cargando ? (
            <p className="text-sm text-muted-foreground">Buscando otras ventas del mismo alumno…</p>
          ) : !ventas || ventas.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Este alumno no tiene otra venta. Si el cobro es de otro alumno, ve a su ficha y apúntalo allí a mano
              (devolviendo este primero).
            </p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {ventas.map((v) => {
                const pendiente = Number(v.importe_total) - Number(v.importe_pagado);
                return (
                  <label key={v.id}
                    className={`flex items-start gap-2.5 rounded-md border p-2.5 text-sm cursor-pointer ${destinoId === v.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'}`}>
                    <input type="radio" name="venta-destino" className="mt-1" checked={destinoId === v.id}
                      onChange={() => setDestinoId(v.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium truncate">{v.producto_contratado || `Venta #${v.id}`}</span>
                      <span className="block text-xs text-muted-foreground tabular-nums">
                        Total {formatCurrency(v.importe_total)} · Pendiente {formatCurrency(pendiente)}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-9 px-4 rounded-md border border-border text-sm font-semibold hover:bg-muted">
              Cancelar
            </button>
            <button type="button" onClick={mover} disabled={!destinoId || moviendo}
              className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
              {moviendo ? 'Moviendo…' : 'Mover el cobro'}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}