import { X } from '@phosphor-icons/react';
import { formatDateNumeric } from '@/shared/lib/format';
import type { Invoice } from '../api/invoices.api';

export type FacturaPendienteAnular = Pick<Invoice, 'id' | 'codigo' | 'total' | 'fecha_emision' | 'cliente_nombre'> & { abonado: number | string };

const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(n || 0));
const fmtDate = (s: string | null) => s ? formatDateNumeric(s) : '—';

/**
 * «Facturas por revisar» (CRM-ISEIE#1025): facturas con un abono por el
 * total pero sin marcar anuladas — el hueco histórico de antes de que
 * existiera el auto-marcado al rectificar. No incluye proformas (lo filtra
 * el backend). El motivo de la marca es fijo, así que no hay diálogo: un
 * solo clic llama a `onMarcar` y quien la use hace la llamada real y el
 * refresco.
 */
export default function FacturasPorRevisar({ items, onMarcar }: {
  items: FacturaPendienteAnular[];
  onMarcar: (id: number, codigo: string | null) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="bg-amber-50/60 dark:bg-amber-950/10 border border-amber-200 dark:border-amber-900/40 rounded-lg overflow-hidden">
      <div className="px-4 py-2.5 border-b border-amber-200 dark:border-amber-900/40 flex items-center gap-2">
        <X size={15} weight="bold" className="text-amber-600" />
        <span className="font-semibold text-sm">Facturas por revisar</span>
        <span className="text-[11px] text-muted-foreground">· {items.length} factura{items.length !== 1 ? 's' : ''} con un abono por el total, sin marcar anulada{items.length !== 1 ? 's' : ''}</span>
      </div>
      <p className="px-4 py-2 text-[11px] leading-snug text-muted-foreground border-b border-amber-200 dark:border-amber-900/40">
        El abono ya cubre el total de la factura, pero quedó sin marcar «Anulada». Revísala y, si procede, márcala a mano.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="bg-amber-100/40 dark:bg-amber-950/20 border-b border-amber-200 dark:border-amber-900/40">
            <tr>
              <th className="px-3 py-2 text-left text-xs text-muted-foreground">Fecha</th>
              <th className="px-3 py-2 text-left text-xs text-muted-foreground">Factura</th>
              <th className="px-3 py-2 text-left text-xs text-muted-foreground">Cliente</th>
              <th className="px-3 py-2 text-right text-xs text-muted-foreground">Total</th>
              <th className="px-3 py-2 text-right text-xs text-muted-foreground">Abonado</th>
              <th className="px-3 py-2 text-right text-xs text-muted-foreground">Acción</th>
            </tr>
          </thead>
          <tbody>
            {items.map((f) => (
              <tr key={f.id} className="border-b border-amber-100 dark:border-amber-900/20 last:border-0">
                <td className="px-3 py-2">{fmtDate(f.fecha_emision)}</td>
                <td className="px-3 py-2 font-medium">{f.codigo || `#${f.id}`}</td>
                <td className="px-3 py-2">{f.cliente_nombre}</td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmt(Number(f.total))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmt(Number(f.abonado))}</td>
                <td className="px-3 py-2 text-right">
                  <button onClick={() => onMarcar(f.id, f.codigo)}
                    title="Marcar esta factura como Anulada: ya tiene un abono por el total"
                    className="h-7 px-2 rounded border border-destructive/40 text-[11px] text-destructive hover:bg-destructive-soft inline-flex items-center gap-1">
                    <X size={11} weight="bold" /> Marcar como Anulada
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}