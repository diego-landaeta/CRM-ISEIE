import { useCallback, useEffect, useState } from 'react';
import { ArrowsClockwise, MagnifyingGlass, X } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import { toast } from '@/shared/hooks/useToast';
import { useEscapeKey } from '@/shared/hooks/useDialogA11y';
import { formatCurrency } from '@/shared/lib/format';
import { conversionsApi, type Conversion, type VentaDestino } from '../api/conversions.api';

/*
  «UNIR UN COBRO A OTRA VENTA» (CRM#1433/CRM-ISEIE#1024): para cuando se apuntó
  el cobro en la venta equivocada. Dos pestañas: las demás ventas del MISMO
  alumno (lo de siempre) o buscar la venta de CUALQUIER alumno del mismo
  campus (CRM-ISEIE#1143, construida desde cero: no se encontró su rama).
  El comentario es obligatorio (revisión de Diego/molinangel, 14/12): es
  dinero, no se mueve sin rastro. El tope del pendiente lo valida el servidor.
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

type Destino = { id: number; etiqueta: string; detalle: string };

function deVenta(v: Conversion): Destino {
  const pendiente = Number(v.importe_total) - Number(v.importe_pagado);
  return {
    id: v.id,
    etiqueta: v.producto_contratado || `Venta #${v.id}`,
    detalle: `Total ${formatCurrency(v.importe_total)} · Pendiente ${formatCurrency(pendiente)}`,
  };
}

function deBusqueda(v: VentaDestino): Destino {
  return {
    id: v.id,
    etiqueta: `${v.lead_nombre || 'Alumno'} — ${v.producto_contratado || `Venta #${v.id}`}`,
    detalle: `${v.lead_email || 'sin email'} · Pendiente ${formatCurrency(v.importe_pendiente)}`,
  };
}

export default function MoverCobroDialog({ open, pago, leadId, origenId, onClose, onMovido }: Props) {
  useEscapeKey(onClose, open);
  const [modo, setModo] = useState<'mismo' | 'cualquiera'>('mismo');
  const [ventas, setVentas] = useState<Destino[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [resultados, setResultados] = useState<Destino[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [destinoId, setDestinoId] = useState<number | null>(null);
  const [comentario, setComentario] = useState('');
  const [moviendo, setMoviendo] = useState(false);

  useEffect(() => {
    if (!open) return;
    setModo('mismo');
    setVentas(null);
    setBusqueda('');
    setResultados([]);
    setDestinoId(null);
    setComentario('');
    setCargando(true);
    conversionsApi.byLead(leadId)
      .then((r) => setVentas((r?.success ? r.data : []).filter((v) => v.id !== origenId).map(deVenta)))
      .catch(() => setVentas([]))
      .finally(() => setCargando(false));
  }, [open, leadId, origenId]);

  const buscar = useCallback((q: string) => {
    if (!pago || q.trim().length < 2) { setResultados([]); return; }
    setBuscando(true);
    conversionsApi.buscarDestino(pago.id, q.trim())
      .then((r) => setResultados((r?.success ? r.data : []).map(deBusqueda)))
      .catch(() => setResultados([]))
      .finally(() => setBuscando(false));
  }, [pago]);

  useEffect(() => {
    if (modo !== 'cualquiera') return;
    const t = setTimeout(() => buscar(busqueda), 400);
    return () => clearTimeout(t);
  }, [modo, busqueda, buscar]);

  if (!open || !pago) return null;

  const listaActual = modo === 'mismo' ? ventas : resultados;
  const comentarioValido = comentario.trim().length >= 3;

  async function mover() {
    if (!destinoId || !comentarioValido) return;
    setMoviendo(true);
    try {
      await conversionsApi.movePayment(pago!.id, destinoId, comentario.trim());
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
        <div className="relative bg-card rounded-lg border border-border w-full max-w-md p-5 space-y-4 max-h-[90vh] overflow-y-auto">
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

          <div className="flex rounded-md border border-border overflow-hidden text-sm font-semibold">
            <button type="button" onClick={() => { setModo('mismo'); setDestinoId(null); }}
              className={`flex-1 h-8 ${modo === 'mismo' ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-muted'}`}>
              Del mismo alumno
            </button>
            <button type="button" onClick={() => { setModo('cualquiera'); setDestinoId(null); }}
              className={`flex-1 h-8 ${modo === 'cualquiera' ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-muted'}`}>
              Buscar otro alumno
            </button>
          </div>

          {modo === 'cualquiera' && (
            <div className="relative">
              <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre o email del alumno…"
                className="w-full h-10 pl-9 pr-3 rounded-md border border-border bg-muted/40 text-sm"
                autoFocus
              />
            </div>
          )}

          {modo === 'mismo' && cargando ? (
            <p className="text-sm text-muted-foreground">Buscando otras ventas del mismo alumno…</p>
          ) : modo === 'cualquiera' && buscando ? (
            <p className="text-sm text-muted-foreground">Buscando…</p>
          ) : modo === 'cualquiera' && busqueda.trim().length < 2 ? (
            <p className="text-sm text-muted-foreground">Escribe al menos 2 letras del nombre o el email.</p>
          ) : !listaActual || listaActual.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {modo === 'mismo'
                ? 'Este alumno no tiene otra venta. Si el cobro es de otro alumno, usa «Buscar otro alumno».'
                : 'No se encontró ninguna venta con ese nombre o email en este campus.'}
            </p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {listaActual.map((d) => (
                <label key={d.id}
                  className={`flex items-start gap-2.5 rounded-md border p-2.5 text-sm cursor-pointer ${destinoId === d.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'}`}>
                  <input type="radio" name="venta-destino" className="mt-1" checked={destinoId === d.id}
                    onChange={() => setDestinoId(d.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium truncate">{d.etiqueta}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">{d.detalle}</span>
                  </span>
                </label>
              ))}
            </div>
          )}

          {destinoId && (
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">
                Por qué se mueve (obligatorio, queda en auditoría)
              </label>
              <textarea
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                rows={2}
                placeholder="Ej: se apuntó el cobro en la venta anterior del mismo alumno por error."
                className="w-full px-3 py-2 rounded-md border border-border bg-card text-sm resize-none"
                minLength={3}
                required
              />
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-9 px-4 rounded-md border border-border text-sm font-semibold hover:bg-muted">
              Cancelar
            </button>
            <button type="button" onClick={mover} disabled={!destinoId || !comentarioValido || moviendo}
              className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
              {moviendo ? 'Moviendo…' : 'Mover el cobro'}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}