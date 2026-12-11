import { useId, useMemo, useRef, useState } from 'react';
import { X, Scales } from '@phosphor-icons/react';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import { toast } from '@/shared/hooks/useToast';
import { invoicesApi, type Invoice } from '../api/invoices.api';

function fmt(n: unknown) {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(Number(n || 0));
}

type Tratamiento = 'exenta' | 'incluido' | 'sumado';

export function tratamientoDeFactura(f: Pick<Invoice, 'iva_pct' | 'iva_incluido'>): Tratamiento {
  if (Number(f.iva_pct || 0) === 0) return 'exenta';
  return f.iva_incluido ? 'incluido' : 'sumado';
}

const errorDe = (e: unknown, def: string) => {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message || def;
};

export default function IgualarIvaDialog({ conversionId, facturas, tratamientoVenta, pctVenta, onClose, onIgualado }: {
  conversionId: number;
  facturas: Invoice[];
  tratamientoVenta: Tratamiento;
  pctVenta: number;
  onClose: () => void;
  onIgualado: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const tituloId = useId();
  const [tratamiento, setTratamiento] = useState<Tratamiento>(tratamientoVenta);
  const [pct, setPct] = useState<number>(tratamientoVenta === 'exenta' ? 21 : (pctVenta || 21));
  const [guardando, setGuardando] = useState(false);
  useModalAccesible(ref, { onClose, bloqueado: guardando });

  const vivas = useMemo(
    () => facturas.filter((f) => !f.anulada_at && f.estado !== 'cancelada' && (f.tipo ?? 'normal') === 'normal'),
    [facturas]);

  const nuevoPct = tratamiento === 'exenta' ? 0 : pct;
  const nuevoIncluido = tratamiento === 'incluido';

  function previa(f: Invoice) {
    if (f.payment_id) {
      const total = Number(f.total || 0);
      const base = nuevoPct > 0 ? Number((total / (1 + nuevoPct / 100)).toFixed(2)) : total;
      return { base, ivaImporte: Number((total - base).toFixed(2)), total, incluido: true };
    }
    const base = Number(f.base_imponible || 0);
    const ivaImporte = nuevoPct > 0 ? Number((base * nuevoPct / 100).toFixed(2)) : 0;
    return { base, ivaImporte, total: Number((base + ivaImporte).toFixed(2)), incluido: nuevoIncluido };
  }

  function yaEnviada(f: Invoice) {
    return !!f.sent_at || f.estado === 'enviada';
  }

  async function confirmar() {
    setGuardando(true);
    try {
      const r = await invoicesApi.igualarIva(conversionId, { ivaPct: nuevoPct, ivaIncluido: nuevoIncluido });
      if (r.success) {
        const n = r.data.actualizadas.length;
        toast({ title: n ? `${n} factura${n === 1 ? '' : 's'} igualada${n === 1 ? '' : 's'}` : 'No había ninguna factura por igualar' });
        onIgualado();
        onClose();
      } else {
        toast({ title: 'No se pudo igualar el IVA', description: (r as { error?: string }).error || '', variant: 'destructive' });
      }
    } catch (e) {
      toast({ title: 'No se pudo igualar el IVA', description: errorDe(e, 'El servidor no ha respondido.'), variant: 'destructive' });
    } finally {
      setGuardando(false);
    }
  }

  const ETIQUETA: Record<Tratamiento, string> = { exenta: 'Exenta', incluido: 'Con IVA incluido', sumado: 'Con IVA sumado aparte' };

  return (
    <div className="fixed inset-0 !m-0 z-[80] flex items-end sm:items-center justify-center sm:p-4">
      <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={() => !guardando && onClose()} />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={tituloId}
        className="relative bg-card sm:rounded-lg border border-border w-full max-w-2xl max-h-[92vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-border">
          <div className="min-w-0 flex items-start gap-3">
            <div className="w-9 h-9 rounded-md bg-warning-soft text-warning-soft-foreground flex items-center justify-center flex-shrink-0">
              <Scales size={18} weight="regular" />
            </div>
            <div className="min-w-0">
              <h2 id={tituloId} className="text-base font-semibold">Igualar el IVA de las facturas</h2>
              <p className="text-xs text-muted-foreground">Solo se cambian las que aún no se enviaron al cliente.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={guardando} aria-label="Cerrar"
            className="p-1 rounded-md hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary/40">
            <X size={16} weight="bold" />
          </button>
        </div>

        <div className="overflow-y-auto px-4 py-3 space-y-4">
          <div className="space-y-2">
            <p className="text-sm font-medium">Tratamiento destino</p>
            <div className="flex flex-wrap gap-2">
              {(['exenta', 'incluido', 'sumado'] as Tratamiento[]).map((t) => (
                <button key={t} type="button" onClick={() => setTratamiento(t)} disabled={guardando}
                  className={`h-8 px-3 rounded-md border text-sm font-medium ${
                    tratamiento === t ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-muted'}`}>
                  {ETIQUETA[t]}
                </button>
              ))}
            </div>
            {tratamiento !== 'exenta' && (
              <label className="flex items-center gap-2 text-sm">
                % de IVA
                <input type="number" min={0} max={100} step="0.01" value={pct} disabled={guardando}
                  onChange={(e) => setPct(Number(e.target.value) || 0)}
                  className="w-20 h-8 rounded-md border border-border bg-card px-2 text-sm" />
              </label>
            )}
          </div>

          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground border-b border-border">
                <th className="py-1.5 font-semibold">Factura</th>
                <th className="py-1.5 font-semibold">Hoy</th>
                <th className="py-1.5 font-semibold">Pasará a</th>
                <th className="py-1.5 font-semibold text-right">Total nuevo</th>
              </tr>
            </thead>
            <tbody>
              {vivas.map((f) => {
                const bloqueada = yaEnviada(f);
                const { total, incluido } = previa(f);
                const destino: Tratamiento = nuevoPct === 0 ? 'exenta' : (incluido ? 'incluido' : 'sumado');
                return (
                  <tr key={f.id} className={`border-b border-border/60 ${bloqueada ? 'opacity-50' : ''}`}>
                    <td className="py-1.5 font-mono text-xs">{f.codigo || `#${f.id}`}</td>
                    <td className="py-1.5">{ETIQUETA[tratamientoDeFactura(f)]}</td>
                    <td className="py-1.5">
                      {bloqueada ? 'Ya se envió: no se toca' : ETIQUETA[destino]}
                      {!bloqueada && f.payment_id && destino !== tratamiento && (
                        <span className="block text-[11px] text-muted-foreground">Tiene un cobro: se queda con IVA incluido para no mover el total.</span>
                      )}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{bloqueada ? fmt(f.total) : fmt(total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {vivas.length === 0 && (
            <p className="text-sm text-muted-foreground">Esta venta no tiene facturas que comparar.</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border">
          <button type="button" onClick={onClose} disabled={guardando}
            className="h-8 px-3 rounded-md border border-border text-sm font-medium hover:bg-muted">
            Cancelar
          </button>
          <button type="button" onClick={confirmar} disabled={guardando || vivas.every(yaEnviada)}
            className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary/40">
            {guardando ? 'Igualando…' : 'Igualar IVA'}
          </button>
        </div>
      </div>
    </div>
  );
}
